#!/usr/bin/env python3
"""Fetch Cell Painting fields from the Cell Painting Gallery and render web images.

The fields to fetch are listed in _data/cell_fields.json. Each field is one
site in one well of one plate. For each field the script reads the five
fluorescence channels (16-bit TIFF, one file per channel) and writes

  static/cells/<field id>/dna.webp, er.webp, rna.webp, agp.webp, mito.webp
      One greyscale image per channel. The page colours and combines these.
  static/cells/<field id>/composite.webp and composite-540.webp
      All five channels combined, used before the channel images load.
  _data/cell_images.json
      A manifest with the source object, checksum and display range of every
      image, so each picture on the site can be traced back to the gallery.

Usage
  python3 scripts/fetch_cell_images.py                 download what is missing, then render
  python3 scripts/fetch_cell_images.py --download-only  needs only the standard library
  python3 scripts/fetch_cell_images.py --render-only    needs Pillow and numpy
  python3 scripts/fetch_cell_images.py --list           print the source objects
  python3 scripts/fetch_cell_images.py --if-missing     do nothing when the web images exist

The raw TIFF files are kept in .cache/cellpainting-gallery/ (not committed).
The rendered images and the manifest are committed with the site.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "_data" / "cell_fields.json"
MANIFEST = ROOT / "_data" / "cell_images.json"
CACHE = ROOT / ".cache" / "cellpainting-gallery"
OUT = ROOT / "static" / "cells"
USER_AGENT = "srijitseal.com site build (https://srijitseal.com)"


def load_config(path: Path = CONFIG) -> dict:
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def object_key(dataset: dict, field: dict, file_channel: int) -> str:
    """Return the object key of one channel image in the gallery bucket."""
    name = dataset["file_pattern"].format(
        measurement=field["measurement"],
        row=field["row"],
        col=field["col"],
        site=field["site"],
        channel=file_channel,
    )
    return dataset["images_prefix"] + name


def source_objects(config: dict):
    """Yield (field, channel, key) for every image the config asks for."""
    for field in config["fields"]:
        for channel in config["channels"]:
            yield field, channel, object_key(config["dataset"], field, channel["file_channel"])


def md5_of(path: Path) -> str:
    digest = hashlib.md5()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def download(url: str, dest: Path, attempts: int = 4) -> None:
    """Download url to dest. The file appears only when the download is complete."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    partial = dest.with_name(dest.name + ".part")
    last_error = None
    for attempt in range(1, attempts + 1):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=120) as response, open(partial, "wb") as handle:
                while True:
                    block = response.read(1 << 16)
                    if not block:
                        break
                    handle.write(block)
            partial.replace(dest)
            return
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as error:
            last_error = error
            time.sleep(2 * attempt)
    raise RuntimeError(f"Could not download {url}: {last_error}")


def ensure_raw(config: dict, cache: Path = CACHE, quiet: bool = False) -> list:
    """Make sure every source TIFF is in the cache and matches its checksum."""
    problems = []
    bucket = config["dataset"]["bucket_url"].rstrip("/") + "/"
    for field, channel, key in source_objects(config):
        dest = cache / key
        expected = (field.get("md5") or {}).get(channel["id"])
        if dest.exists() and expected and md5_of(dest) != expected:
            if not quiet:
                print(f"  checksum differs, downloading again: {key}")
            dest.rename(dest.with_name(dest.name + ".bad"))
        if not dest.exists():
            if not quiet:
                print(f"  downloading {key}")
            try:
                download(bucket + key, dest)
            except RuntimeError as error:
                problems.append(str(error))
                continue
        if expected:
            found = md5_of(dest)
            if found != expected:
                problems.append(f"{key}: expected md5 {expected}, found {found}")
    return problems


def hex_to_rgb(value: str) -> tuple:
    value = value.lstrip("#")
    return tuple(int(value[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def background_level(pixels):
    """Return the most common background intensity and its spread.

    Most of a field is empty well bottom, so the histogram has a sharp peak
    at the background level. The spread is measured on the dark side of the
    peak, where there are no cells.
    """
    import numpy as np

    low, high = np.percentile(pixels, [0.1, 60.0])
    if high <= low:
        return float(low), 1.0
    counts, edges = np.histogram(pixels, bins=256, range=(float(low), float(high)))
    peak = int(np.argmax(counts))
    mode = float((edges[peak] + edges[peak + 1]) / 2.0)
    dark_side = pixels[pixels <= mode]
    spread = 1.4826 * float(np.median(np.abs(dark_side - mode))) if dark_side.size else 1.0
    return mode, max(spread, 1.0)


def display_range(pixels, channel: dict) -> tuple:
    """Black point just above the background, white point at a high percentile."""
    import numpy as np

    mode, spread = background_level(pixels)
    low = mode + float(channel["black_sigma"]) * spread
    high = float(np.percentile(pixels, float(channel["white_percentile"])))
    if high <= low:
        high = low + 1.0
    return low, high


def render(config: dict, cache: Path = CACHE, out: Path = OUT, manifest_path: Path = MANIFEST) -> dict:
    """Render the web images and write the manifest. Needs Pillow and numpy."""
    try:
        import numpy as np
        from PIL import Image
    except ImportError as error:  # pragma: no cover
        raise SystemExit(
            "The render step needs Pillow and numpy. Install them with\n"
            "  python3 -m pip install pillow numpy\n"
            f"({error})"
        )

    settings = config["render"]
    strength = float(settings["strength"])
    shoulder = float(settings["shoulder"])
    size = int(settings["size"])
    thumb = int(settings["thumb"])
    quality = int(settings["quality"])
    dataset = config["dataset"]
    channels = config["channels"]

    manifest_fields = []
    for field in config["fields"]:
        field_dir = out / field["id"]
        field_dir.mkdir(parents=True, exist_ok=True)
        total = None
        windows = {}
        sources = {}
        width = height = None
        for channel in channels:
            key = object_key(dataset, field, channel["file_channel"])
            raw = cache / key
            if not raw.exists():
                raise SystemExit(f"Missing source image {raw}. Run the script without --render-only first.")
            with Image.open(raw) as image:
                pixels = np.asarray(image).astype(np.float32)
            height, width = pixels.shape
            override = (field.get("display_range") or {}).get(channel["id"])
            low, high = (float(override[0]), float(override[1])) if override else display_range(pixels, channel)
            scaled = np.clip((pixels - low) / (high - low), 0.0, 1.0) ** float(channel["gamma"])
            windows[channel["id"]] = [int(round(low)), int(round(high))]
            sources[channel["id"]] = {"key": key, "md5": md5_of(raw)}

            grey = Image.fromarray((scaled * 255.0 + 0.5).astype(np.uint8), mode="L")
            if grey.size != (size, size):
                grey = grey.resize((size, size), Image.LANCZOS)
            grey.save(field_dir / f"{channel['id']}.webp", "WEBP", quality=quality, method=6)

            # Add the channel in its colour. The page does the same sum in the
            # browser, from the same 8-bit values, so both pictures agree.
            value = np.asarray(grey).astype(np.float32) / 255.0
            rgb = np.array(hex_to_rgb(channel["color"]), dtype=np.float32)
            layer = value[..., None] * rgb[None, None, :] * (strength * float(channel["gain"]))
            total = layer if total is None else total + layer

        # Compress the bright end smoothly and keep the hue: scale each pixel
        # by (1 - exp(-shoulder * m)) / m, where m is its largest component.
        largest = total.max(axis=2, keepdims=True)
        scale = np.where(largest > 1e-4, (1.0 - np.exp(-shoulder * largest)) / np.maximum(largest, 1e-4), 0.0)
        combined = Image.fromarray((np.clip(total * scale, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8), mode="RGB")
        combined.save(field_dir / "composite.webp", "WEBP", quality=quality, method=6)
        small = combined.resize((thumb, thumb), Image.LANCZOS)
        small.save(field_dir / f"composite-{thumb}.webp", "WEBP", quality=quality - 4, method=6)

        entry = {key: field[key] for key in ("id", "compound", "role", "broad_sample", "pubchem_cid", "targets", "plate", "well", "site") if key in field}
        entry["size"] = size
        entry["thumb"] = thumb
        entry["source_size"] = [width, height]
        entry["display_range"] = windows
        entry["sources"] = sources
        entry["images"] = {channel["id"]: f"static/cells/{field['id']}/{channel['id']}.webp" for channel in channels}
        entry["images"]["composite"] = f"static/cells/{field['id']}/composite.webp"
        entry["images"]["thumb"] = f"static/cells/{field['id']}/composite-{thumb}.webp"
        manifest_fields.append(entry)
        print(f"  rendered {field['id']}")

    manifest = {
        "dataset": {key: value for key, value in dataset.items() if key not in ("file_pattern",)},
        "channels": channels,
        "render": settings,
        "fields": manifest_fields,
    }
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    with open(manifest_path, "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, indent=2)
        handle.write("\n")
    return manifest


def rendered_is_complete(config: dict, out: Path = OUT, manifest_path: Path = MANIFEST) -> bool:
    """True when the manifest lists every field in the config and all its images exist."""
    if not manifest_path.exists():
        return False
    with open(manifest_path, encoding="utf-8") as handle:
        manifest = json.load(handle)
    built = {field["id"]: field for field in manifest.get("fields", [])}
    for field in config["fields"]:
        entry = built.get(field["id"])
        if entry is None:
            return False
        if any(not (ROOT / path).exists() for path in entry["images"].values()):
            return False
        for channel in config["channels"]:
            wanted = (field.get("md5") or {}).get(channel["id"])
            if wanted and entry["sources"].get(channel["id"], {}).get("md5") != wanted:
                return False
    return True


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--download-only", action="store_true", help="download the source images and stop")
    parser.add_argument("--render-only", action="store_true", help="render from the cache without downloading")
    parser.add_argument("--list", action="store_true", help="print the source objects and stop")
    parser.add_argument("--if-missing", action="store_true", help="do nothing when every web image already exists")
    parser.add_argument("--config", type=Path, default=CONFIG)
    parser.add_argument("--cache", type=Path, default=CACHE)
    args = parser.parse_args(argv)

    config = load_config(args.config)
    if args.list:
        bucket = config["dataset"]["bucket_url"].rstrip("/") + "/"
        try:
            for field, channel, key in source_objects(config):
                print(f"{field['id']}\t{channel['id']}\t{bucket}{key}")
        except BrokenPipeError:
            pass
        return 0

    if args.if_missing and rendered_is_complete(config):
        print("Every cell image is already in static/cells. Nothing to do.")
        return 0

    if not args.render_only:
        print("Checking source images")
        problems = ensure_raw(config, args.cache)
        if problems:
            print("Some source images could not be fetched or verified:", file=sys.stderr)
            for problem in problems:
                print("  " + problem, file=sys.stderr)
            return 1
    if not args.download_only:
        print("Rendering web images")
        render(config, args.cache)
        print(f"Wrote {MANIFEST.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
