#!/usr/bin/env python3
"""Check the built site in _site/. Run after build.py.

The checks are the rules the site has to keep:
  every local link, image and script points at a file that exists
  every page has a title, a description and one h1
  the old addresses still exist
  the meeting button goes to https://srijitseal.com/calendly
  the LinkedIn page lists only posts with more than 50 reactions, in order
  every cell image on a page is listed in the manifest with its source
"""
from __future__ import annotations

import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
SITE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "_site"
MEETING = "https://srijitseal.com/calendly"
OLD_ADDRESSES = [
    "index.html", "AIDDCourse.html", "tools.html", "cheminformaticsmeeting.html", "digital_cv.html",
    "media-kit/index.html", "linkedin/index.html", "redirect.html", "404.html", "CNAME",
    "calendly.html", "meet.html", "mitotox.html", "CV.html", "failures.html", "agenticCV.html",
    "images/portrait.jpg", "feed.xml", "sitemap.xml",
]
HOME_ANCHORS = ["work", "highlights", "publications", "talks", "tutorials", "news"]


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.references, self.ids, self.h1, self.title, self.description = [], set(), 0, "", None
        self.meeting_links, self.text, self._in_title, self._skip = [], [], False, 0
        self._link, self._link_text = None, []
        self.brand, self._brand, self.duplicates = "", False, []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("script", "style"):
            self._skip += 1
        if a.get("id"):
            if a["id"] in self.ids:
                self.duplicates.append(a["id"])
            self.ids.add(a["id"])
        if tag == "a" and a.get("class") == "brand":
            self._brand = True
        if tag == "h1":
            self.h1 += 1
        if tag == "title":
            self._in_title = True
        if tag == "meta" and a.get("name") == "description":
            self.description = a.get("content", "")
        for key in ("href", "src"):
            if a.get(key):
                self.references.append(a[key])
        if a.get("srcset"):
            self.references += [part.strip().split(" ")[0] for part in a["srcset"].split(",") if part.strip()]
        if tag == "a":
            self._link, self._link_text = a.get("href", ""), []

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self._skip -= 1
        if tag == "title":
            self._in_title = False
        if tag == "a" and self._link is not None:
            if "book a meeting" in " ".join("".join(self._link_text).lower().split()):
                self.meeting_links.append(self._link)
            self._link = None

    def handle_data(self, data):
        if self._brand:
            self.brand, self._brand = data.strip(), False
        if self._in_title:
            self.title += data
        if not self._skip:
            self.text.append(data)
            if self._link is not None:
                self._link_text.append(data)


def local_target(reference: str, page: Path):
    parts = urlsplit(reference)
    if parts.scheme or parts.netloc or reference.startswith(("#", "mailto:", "tel:", "data:")):
        return None
    path = unquote(parts.path)
    if not path:
        return None
    base = SITE if path.startswith("/") else page.parent
    return (base / path.lstrip("/")).resolve()


def exists_on_pages(path: Path) -> bool:
    """GitHub Pages also serves /name from name.html and /folder/ from folder/index.html."""
    return path.is_file() or (path.is_dir() and (path / "index.html").is_file()) or path.with_name(path.name + ".html").is_file()


def main() -> int:
    errors = []
    if not SITE.is_dir():
        print(f"{SITE} does not exist. Run build.py first.")
        return 1
    pages = {}
    for path in sorted(SITE.rglob("*.html")):
        page = Page()
        page.feed(path.read_text(encoding="utf-8"))
        pages[path.relative_to(SITE).as_posix()] = page
        for reference in page.references:
            target = local_target(reference, path)
            if target is not None and not exists_on_pages(target):
                errors.append(f"{path.relative_to(SITE)}: missing {reference}")

    redirects = {"redirect.html"} | {name for name in pages if "/" not in name and len(pages[name].text) < 12 and name not in ("index.html",)}
    for name, page in pages.items():
        raw = (SITE / name).read_text(encoding="utf-8")
        if "{{" in raw or "{%" in raw:
            errors.append(f"{name}: template code was left in the page")
        if name in redirects or 'http-equiv="refresh"' in raw:
            continue
        if not page.title.strip():
            errors.append(f"{name}: no title")
        if not page.description:
            errors.append(f"{name}: no description")
        if page.duplicates:
            errors.append(f"{name}: ids used twice: {page.duplicates}")
        if page.h1 != 1:
            errors.append(f"{name}: {page.h1} h1 headings, expected 1")

    for name in OLD_ADDRESSES:
        if not (SITE / name).exists():
            errors.append(f"old address is missing: {name}")

    home = pages.get("index.html")
    if home:
        home_text = " ".join(home.text)
        for anchor in HOME_ANCHORS:
            if anchor not in home.ids:
                errors.append(f"home page: the #{anchor} anchor is missing")
        if "MCBIOS" in home_text or "mcbios-2026" in home_text:
            errors.append("MCBIOS is still present")
        if not home.meeting_links or any(link != MEETING for link in home.meeting_links):
            errors.append(f"home page: meeting links are {home.meeting_links}, expected only {MEETING}")

        if home.brand != "Home":
            errors.append(f"home page: the first menu item is {home.brand!r}, expected 'Home'")
        search = json.loads((SITE / "search.json").read_text(encoding="utf-8"))
        for item in search:
            target = local_target(item["u"], SITE / "index.html")
            if target is not None and not exists_on_pages(target):
                errors.append(f"search: {item['t']!r} leads to the missing {item['u']}")
        for reference in home.references:
            if reference.startswith("#") and len(reference) > 1 and reference[1:] not in home.ids:
                errors.append(f"home page: {reference} leads nowhere")

    linkedin = pages.get("linkedin/index.html")
    if linkedin:
        text = " ".join(linkedin.text)
        if "not academic citations" not in text:
            errors.append('linkedin: the words "not academic citations" are missing')
        if re.search(r"\d[\d,.]*\s+impressions", text, flags=re.I):
            errors.append("linkedin: impression counts must not be shown")
        counts = [int(n) for n in re.findall(r'data-reactions="(\d+)"', (SITE / "linkedin/index.html").read_text(encoding="utf-8"))]
        if not counts:
            errors.append("linkedin: no posts are listed")
        if any(count <= 50 for count in counts):
            errors.append("linkedin: a post with 50 reactions or fewer is listed")
        if counts != sorted(counts, reverse=True):
            errors.append("linkedin: posts are not sorted by reactions")

    manifest_path = ROOT / "_data" / "cell_images.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        known = {image for field in manifest["fields"] for image in field["images"].values()}
        for field in manifest["fields"]:
            for channel, source in field["sources"].items():
                if not source.get("key") or not re.fullmatch(r"[0-9a-f]{32}", source.get("md5", "")):
                    errors.append(f"cell image {field['id']}/{channel} has no source object or checksum")
        used = set()
        for name in pages:
            used |= set(re.findall(r"static/cells/[\w./-]+?\.(?:webp|jpg)", (SITE / name).read_text(encoding="utf-8")))
        for image in sorted(used - known):
            errors.append(f"cell image {image} is used on a page but is not in the manifest")

    if errors:
        print(f"{len(errors)} problems:")
        for error in errors:
            print("  " + error)
        return 1
    print(f"Checked {len(pages)} pages. No problems found.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
