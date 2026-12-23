"""Turn the loaded content into the files of the site."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
import shutil
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

import markdown as markdown_lib
from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup
from PIL import Image

from . import content, text

# Folders copied to the built site unchanged.
COPY_DIRS = ["static", "images", "logos", "pdf_publications", "slides"]
# Files copied to the top of the built site when they exist.
COPY_FILES = ["CNAME", "robots.txt"]
THUMB_WIDTHS = (480, 960)
RASTER = {".png", ".jpg", ".jpeg", ".webp"}


class Builder:
    def __init__(self, root: Path, out: Path, today: dt.date | None = None, file_links: bool = False):
        self.root = root
        self.out = out
        # When true, links name the file itself ("tools.html", "talks/index.html"),
        # so the pages also work when opened from disk without a web server.
        self.file_links = file_links
        self.site = content.load_site(root, today)
        self.pages = content.load_pages(root)
        self.cells = content.load_json(root / "_data" / "cell_images.json")
        self.base = str(self.site["config"].get("baseurl") or "").rstrip("/")
        self._hashes: dict[str, str] = {}
        self.written: list[str] = []
        self.env = Environment(
            loader=FileSystemLoader(str(root / "templates")),
            autoescape=select_autoescape(["html", "xml"]),
            trim_blocks=True,
            lstrip_blocks=True,
        )
        self.env.filters["md"] = text.inline_md
        self.env.filters["thousands"] = text.thousands
        self.env.filters["attrs"] = lambda url: Markup(text.link_attrs(url))
        self.env.filters["tojson_script"] = self._json_for_script
        self.env.globals["site"] = self.site
        self.env.globals["cells"] = self._cell_context()
        self.env.globals["thumbs"] = {}

    # ---------------------------------------------------------------- helpers
    @staticmethod
    def _json_for_script(value) -> Markup:
        """JSON that is safe inside a <script type="application/json"> block."""
        raw = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        return Markup(raw.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026"))

    def _asset_hash(self, rel: str) -> str:
        if rel not in self._hashes:
            path = self.root / rel
            self._hashes[rel] = hashlib.sha1(path.read_bytes()).hexdigest()[:8] if path.is_file() else ""
        return self._hashes[rel]

    def _cell_context(self) -> dict | None:
        """The cell image manifest, with only what the pages need."""
        manifest = self.cells
        if not manifest or not manifest.get("fields"):
            return None
        fields = []
        for field in manifest["fields"]:
            if not all((self.root / path).exists() for path in field["images"].values()):
                continue
            fields.append(field)
        if not fields:
            return None
        hero_id = (self.site["profile"] or {}).get("hero_field")
        hero = next((f for f in fields if f["id"] == hero_id), fields[0])
        return {"dataset": manifest["dataset"], "channels": manifest["channels"], "render": manifest["render"],
                "fields": fields, "hero": hero}

    def url_helpers(self, permalink: str) -> dict:
        """Links relative to the page, so the site works under any address."""
        depth = permalink.count("/")
        root = "../" * depth
        if permalink in ("404.html",):
            root = self.base + "/"

        def href(target: str) -> str:
            if not target:
                return (root + "index.html") if self.file_links else (root or "./")
            if re.match(r"^(?:[a-z][a-z0-9+.-]*:|//|#)", target, re.I):
                return target
            path = target.lstrip("/")
            if self.file_links:
                if path.endswith("/"):
                    path += "index.html"
                elif "." not in path.rsplit("/", 1)[-1]:
                    path += ".html"
            return root + path

        def asset(target: str) -> str:
            rel = target.lstrip("/")
            digest = self._asset_hash(rel)
            return root + rel + (f"?v={digest}" if digest else "")

        if permalink.endswith("index.html"):
            clean = permalink[: -len("index.html")]
        elif permalink.endswith(".html"):
            clean = permalink[:-5]
        else:
            clean = permalink
        canonical = self.site["url"] + self.base + "/" + clean
        return {"root": root, "href": href, "asset": asset, "canonical": canonical, "permalink": permalink}

    def write(self, permalink: str, body: str) -> None:
        target = self.out / permalink
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(body, encoding="utf-8")
        self.written.append(permalink)

    def cell_data(self, asset) -> dict | None:
        """What the viewer script needs: channels, display settings and image addresses."""
        cells = self.env.globals["cells"]
        if not cells:
            return None
        return {
            "channels": [{"id": c["id"], "label": c["label"], "color": c["color"], "gain": c["gain"]} for c in cells["channels"]],
            "strength": cells["render"]["strength"],
            "shoulder": cells["render"]["shoulder"],
            "cellLine": cells["dataset"]["cell_line"],
            "fields": {
                f["id"]: {
                    "compound": f["compound"], "role": f["role"], "targets": f.get("targets", []),
                    "plate": f["plate"], "well": f["well"], "site": f["site"],
                    "images": {c["id"]: asset(f["images"][c["id"]]) for c in cells["channels"]},
                    "still": asset(f["images"]["composite"]),
                }
                for f in cells["fields"]
            },
        }

    def ui_data(self, helpers: dict) -> dict:
        """What the React components on the home page need (ui/main.tsx)."""
        cells = self.env.globals["cells"]
        fields = []
        for field in cells["fields"] if cells else []:
            if field["role"] == "Compound":
                targets = ", ".join(field.get("targets", [])[:3])
                note = f"{cells['dataset']['cell_line']} cells after {cells['dataset']['treatment_hours']} hours." + (f" Annotated target {targets}." if targets else "")
            else:
                note = f"{cells['dataset']['cell_line']} cells with the solvent only, as the control."
            fields.append({"id": field["id"], "compound": field["compound"], "text": note, "image": helpers["asset"](field["images"]["thumb"])})
        return {"name": self.site["name"], "fields": fields}

    def play_data(self, helpers: dict) -> dict:
        """What the interactive highlights need (static/js/play.js): papers, people, places."""
        site, cells = self.site, self.env.globals["cells"]
        people, papers = {}, []
        for pub in site["publications"]:
            keys = []
            for author in pub["authors"]:
                name = author["name"]
                # Groups such as "and co-authors" or a consortium are not a person.
                if author["is_me"] or name.startswith("and ") or "Consortium" in name:
                    continue
                keys.append(people.setdefault(name, len(people)))
            papers.append({"id": pub["id"], "title": pub["title"], "year": pub["year"], "tag": (pub["tags"] or [""])[0], "people": keys})
        events = [{"date": t["date"], "title": t["title"], "where": t["location"] or "", "upcoming": t["status"] == "upcoming", "key": (t["year"] or 0, t["month"] or 0)} for t in site["talks"]]
        for poster in site["talks_more"].get("posters", []):
            when = text.parse_month_year(poster["date"]) or (0, 0)
            events.append({"date": poster["date"], "title": "Poster: " + poster["title"], "where": poster.get("location") or "", "upcoming": False, "key": when})
        for series in site["talks_more"].get("series", []):
            for place in series["places"]:
                events.append({"date": series["dates"], "title": place, "where": place, "upcoming": False, "key": (int(series["dates"][:4]), 12)})
        events.sort(key=lambda e: e["key"])
        places = []
        for place in site["places"]:
            found = [e for e in events if any(word in e["where"] for word in place["match"])]
            if found:
                places.append({"name": place["name"], "at": place["at"], "key": found[0]["key"],
                               "talks": [{"date": e["date"], "title": e["title"], "upcoming": e["upcoming"]} for e in found]})
        places.sort(key=lambda p: p.pop("key"))
        paint = None
        if cells:
            field = cells["fields"][3]
            paint = [{"color": c["color"], "image": helpers["asset"](field["images"][c["id"]])} for c in cells["channels"]]
        return {"papers": papers, "people": list(people), "places": places, "land": site["land"], "paint": paint}

    def timeline(self) -> list[dict]:
        """The years on the CV page, each with its step and its papers, talks and awards."""
        site, this_year = self.site, self.site["today"].year
        years: dict[int, dict] = {}
        def slot(year: int) -> dict:
            return years.setdefault(year, {"year": year, "steps": [], "marks": {"paper": [], "talk": [], "award": []}})
        for step in site["path"]:
            slot(step["year"])["steps"].append(step)
        for pub in site["publications"]:
            if pub["year"] and pub["year"] <= this_year:
                slot(pub["year"])["marks"]["paper"].append(pub["title"])
        for talk in site["talks"]:
            if talk["year"] and talk["status"] != "upcoming":
                slot(talk["year"])["marks"]["talk"].append(f"{talk['title']}, {talk['venue']}")
        for prize in (site["service"].get("grants") or []) + (site["service"].get("awards") or []):
            # "2022, 2024" counts in both years. "2020 to 2023" counts in the first.
            for part in str(prize.get("year") or "").split(","):
                if part.strip():
                    slot(int(part.split()[0]))["marks"]["award"].append(prize["title"])
        return [years[y] for y in sorted(years) if y <= this_year]

    def game_data(self, asset) -> dict | None:
        """The pictures of the guessing game on the page about the cell images."""
        cells = self.env.globals["cells"]
        if not cells:
            return None
        def corners(field: dict) -> list[int]:
            """The quarters of a picture that hold enough cells to look at (0 to 3, by row)."""
            with Image.open(self.root / field["images"]["thumb"]) as image:
                grey = image.convert("L")
            w, h = grey.size
            filled = []
            for n in range(4):
                part = grey.crop((n % 2 * w // 2, n // 2 * h // 2, (n % 2 + 1) * w // 2, (n // 2 + 1) * h // 2))
                filled.append(sum(part.histogram()[30:]) / (part.width * part.height))
            return [n for n in range(4) if filled[n] >= 0.12] or [filled.index(max(filled))]

        picture = lambda f: {"corners": corners(f), "id": f["id"], "name": f["compound"], "targets": f.get("targets", [])[:4], "image": asset(f["images"]["composite"])}
        return {"control": [picture(f) for f in cells["fields"] if f["role"] != "Compound"],
                "treated": [picture(f) for f in cells["fields"] if f["role"] == "Compound"]}

    def search_index(self) -> list[dict]:
        """Entries for the site search. "u" is relative to the root of the site."""
        site, href = self.site, self.url_helpers("index.html")["href"]
        home = href("")
        items = [{"k": "Page", "t": t, "u": u} for t, u in [
            ("Home", home), ("Highlights", home + "#highlights"), ("Publications", home + "#publications"), ("Talks", home + "#talks"),
            ("Tools", href("tools")), ("Course", href("AIDDCourse")), ("Meetings", href("cheminformaticsmeeting")), ("LinkedIn Scholar", href("linkedin/")),
            ("News", href("news/")), ("CV", href("digital_cv")), ("Media kit", href("media-kit/")), ("Game: guess the treatment", href("cells/") + "#game"), ("Cell images", href("cells/")), ("Book a meeting", site["profile"]["meeting_url"]), ("Email me", "mailto:" + site["email"])]]
        items += [{"k": "Tool", "t": t["name"], "s": t["description"], "u": t["url"]} for t in site["tools"]["tools"]]
        items += [{"k": "Paper", "t": p["title"], "s": p["venue"], "u": home + "?paper=" + p["id"], "x": ", ".join(a["name"] for a in p["authors"])} for p in site["publications"]]
        items += [{"k": "Talk", "t": t["title"], "s": f"{t['venue']}, {t['date']}", "u": t["url"] or home + "#talks"} for t in site["talks"]]
        if site["linkedin"]:
            items += [{"k": "Post", "t": p["title"], "s": "LinkedIn", "u": p["url"]} for p in site["linkedin"]["posts"]]
        return items

    def render(self, template: str, permalink: str, **context) -> None:
        helpers = self.url_helpers(permalink)
        if template == "home.html":
            context["ui_data"] = self.ui_data(helpers)
            context["play_data"] = self.play_data(helpers)
        if template == "cv.html":
            context["timeline"] = self.timeline()
        if template == "cells.html":
            context["game"] = self.game_data(helpers["asset"])
        context.setdefault("cell_data", self.cell_data(helpers["asset"]))
        html = self.env.get_template(template).render(**helpers, **context)
        self.write(permalink, html)

    # ----------------------------------------------------------------- assets
    def copy_assets(self) -> None:
        for name in COPY_DIRS:
            source = self.root / name
            if source.is_dir():
                shutil.copytree(source, self.out / name, dirs_exist_ok=True)
        for name in COPY_FILES:
            source = self.root / name
            if source.is_file():
                shutil.copyfile(source, self.out / name)
        favicon = self.root / "images" / "favicon.ico"
        if favicon.is_file():
            shutil.copyfile(favicon, self.out / "favicon.ico")
        (self.out / ".nojekyll").write_text("", encoding="utf-8")

    def make_thumbnails(self) -> None:
        """Smaller copies of the publication figures."""
        thumbs: dict[str, dict] = {}
        target_dir = self.out / "static" / "thumbs"
        target_dir.mkdir(parents=True, exist_ok=True)
        names = {"images/" + pub["image"] for pub in self.site["publications"] if pub.get("image")}
        names |= {tool["logo"] for tool in (self.site["tools"] or {}).get("tools", []) if tool.get("logo")}
        if (self.site["profile"] or {}).get("portrait"):
            names.add(self.site["profile"]["portrait"])
        for name in sorted(names):
            source = self.root / name
            if not source.is_file() or source.suffix.lower() not in RASTER | {".gif"}:
                continue
            try:
                with Image.open(source) as image:
                    image.seek(0)
                    frame = image.convert("RGBA") if image.mode in ("P", "LA", "RGBA") else image.convert("RGB")
                    if frame.mode == "RGBA":
                        flat = Image.new("RGB", frame.size, (255, 255, 255))
                        flat.paste(frame, mask=frame.split()[3])
                        frame = flat
                    width, height = frame.size
                    sizes = []
                    for wanted in THUMB_WIDTHS:
                        if wanted >= width and sizes:
                            continue
                        w = min(wanted, width)
                        h = max(1, round(height * w / width))
                        out_name = f"{source.parent.name}-{source.stem}-{w}.webp"
                        frame.resize((w, h), Image.LANCZOS).save(target_dir / out_name, "WEBP", quality=82, method=5)
                        sizes.append({"path": f"static/thumbs/{out_name}", "width": w})
                    thumbs[name] = {"sizes": sizes, "width": width, "height": height}
            except Exception as error:  # a broken figure must not stop the build
                print(f"Could not make a smaller copy of {name}: {error}")
        self.env.globals["thumbs"] = thumbs

    # ------------------------------------------------------------------ pages
    def markdown_page(self, source: str, helpers: dict) -> Markup:
        html = markdown_lib.markdown(source, extensions=["extra", "sane_lists", "attr_list"])
        # Links and images that start with "/" are made relative to the page.
        def local(match: re.Match) -> str:
            attribute, path = match.group(1), match.group(2)
            return f'{attribute}="{helpers["href"](path) if attribute == "href" else helpers["root"] + path}"'

        html = re.sub(r'(href|src)="/(?!/)([^"]*)"', local, html)
        html = re.sub(r'<a href="(https?://[^"]+)"', r'<a href="\1" rel="noopener"', html)
        html = html.replace("<img ", '<img loading="lazy" decoding="async" ')
        return Markup(html)

    def page_sections(self, page: dict, helpers: dict) -> dict:
        """A page from pages/ as an introduction and its "## " sections.

        The sections named under "open" in the page header are shown in full on
        the page. The others fold away.
        """
        parts = re.split(r"^## +(.+)$", page["body"], flags=re.M)
        sections = [{"title": parts[i].strip(), "html": self.markdown_page(parts[i + 1], helpers),
                     "open": parts[i].strip() in (page.get("open") or [])} for i in range(1, len(parts), 2)]
        return {**page, "intro": self.markdown_page(parts[0], helpers), "sections": sections}

    def build_pages(self) -> None:
        site = self.site
        self.render("home.html", "index.html", page={"id": "home", "title": ""})
        self.render("tools.html", "tools.html", page={"id": "tools", "title": "Tools", "description": "Open tools from my research on toxicity, pharmacokinetics and Cell Painting."})
        self.render("news.html", "news/index.html", page={"id": "news", "title": "News", "description": "News and press coverage of my work."})
        self.render("cv.html", "digital_cv.html", page={"id": "cv", "title": "CV", "description": "Experience, education, grants, awards, service and mentoring."})
        self.render("media-kit.html", "media-kit/index.html", page={"id": "media-kit", "title": "Media kit", "description": site["profile"]["media_kit"]["summary"]})
        for source in self.pages:
            permalink = source["permalink"]
            doc = self.page_sections(source, self.url_helpers(permalink))
            self.render("page.html", permalink, doc=doc,
                        page={"id": source["anchor"], "title": source["short_title"], "lead": source["title"], "description": source["title"]})
        if site["linkedin"]:
            self.render("linkedin.html", "linkedin/index.html", page={"id": "linkedin", "title": "LinkedIn Scholar", "description": "Original LinkedIn posts by Srijit Seal, with publication dates and verified reaction counts."})
        self.write("search.json", json.dumps(self.search_index(), ensure_ascii=False, separators=(",", ":")))
        if self.env.globals["cells"]:
            self.render("cells.html", "cells/index.html",
                        page={"id": "cells", "title": "About the cell images", "description": "Where the Cell Painting images on this site come from and how they were prepared for display."})
        self.render("404.html", "404.html", page={"id": "404", "title": "Page not found", "noindex": True})
        self.render("redirect.html", "redirect.html", page={"id": "redirect", "title": "Redirecting", "noindex": True})
        for name, target in (site["redirects"] or {}).items():
            self.render("shortlink.html", f"{name}.html", target=target, name=name,
                        page={"id": "shortlink", "title": "Redirecting", "noindex": True})

    def build_feeds(self) -> None:
        site = self.site
        base = site["url"] + self.base
        skip = {"404.html", "redirect.html"} | {f"{name}.html" for name in (site["redirects"] or {})}
        urls = []
        for permalink in self.written:
            if permalink in skip or not permalink.endswith(".html"):
                continue
            clean = re.sub(r"index\.html$", "", permalink)
            clean = clean[:-5] if clean.endswith(".html") else clean
            urls.append(f"{base}/{clean}")
        today = site["today"].isoformat()
        body = "\n".join(f"  <url><loc>{xml_escape(u)}</loc><lastmod>{today}</lastmod></url>" for u in urls)
        self.write("sitemap.xml", f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{body}\n</urlset>\n')
        if not (self.root / "robots.txt").exists():
            self.write("robots.txt", f"User-agent: *\nAllow: /\nSitemap: {base}/sitemap.xml\n")
        entries = []
        for item in site["news"][:20]:
            if not item["year"]:
                continue
            stamp = f"{item['year']:04d}-{item['month']:02d}-01T00:00:00Z"
            entries.append(
                "  <entry>\n"
                f"    <title>{xml_escape(item['text'][:90])}</title>\n"
                f"    <id>{base}/news/#{item['year']}-{item['month']:02d}-{item['order']}</id>\n"
                f"    <link href=\"{base}/news/\"/>\n"
                f"    <updated>{stamp}</updated>\n"
                f"    <content type=\"html\">{xml_escape(str(item['html']))}</content>\n"
                "  </entry>")
        updated = f"{today}T00:00:00Z"
        self.write("feed.xml", (
            '<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">\n'
            f"  <title>{xml_escape(site['name'])}</title>\n  <id>{base}/</id>\n  <link href=\"{base}/\"/>\n"
            f"  <link rel=\"self\" href=\"{base}/feed.xml\"/>\n  <updated>{updated}</updated>\n"
            f"  <author><name>{xml_escape(site['name'])}</name></author>\n" + "\n".join(entries) + "\n</feed>\n"))

    def build(self) -> None:
        if self.out.exists():
            shutil.rmtree(self.out)
        self.out.mkdir(parents=True)
        self.copy_assets()
        self.make_thumbnails()
        self.build_pages()
        self.build_feeds()
