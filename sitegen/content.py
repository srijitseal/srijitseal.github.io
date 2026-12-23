"""Load the data files and work out everything the templates need.

All content lives in `_config.yml`, `_data/` and `pages/`. Nothing here
talks to the network. The numbers that change over time (citations, stars)
are written into `_data/` by the scripts in `scripts/`, which GitHub Actions
runs on a schedule.
"""

from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path
from typing import Any

import yaml

from . import text

TAG_LABELS = {
    "cell-painting": "Cell Painting",
    "cheminformatics": "Cheminformatics",
    "drug-discovery": "Drug Discovery",
    "toxicology": "Toxicology",
    "ai-ml": "AI/ML",
    "reviews": "Reviews",
    "tools": "Tools",
}
# Order of the topic filter buttons on the publications page.
TAG_ORDER = ["cell-painting", "cheminformatics", "drug-discovery", "toxicology", "ai-ml", "reviews", "tools"]

# Which link label is the "main" link of a publication, in order of preference.
PRIMARY_LINKS = ["Paper", "Journal", "arXiv", "bioRxiv", "PDF", "Project"]


def load_yaml(path: Path) -> Any:
    if not path.exists():
        return None
    with path.open(encoding="utf-8") as handle:
        return yaml.safe_load(handle)


def load_json(path: Path) -> Any:
    if not path.exists():
        return None
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def author_name(author: dict) -> str:
    parts = [author.get("first_name"), author.get("middle_name"), author.get("last_name")]
    return " ".join(str(p).strip() for p in parts if p and str(p).strip())


def _publication_links(pub: dict) -> list[dict]:
    """Same links, same order and same labels as the previous site."""
    links: list[dict] = []

    def add(label: str, url: str | None) -> None:
        if url:
            links.append({"label": label, "url": str(url).strip()})

    add("Project", pub.get("project_page"))
    add("Paper", pub.get("OAlink"))
    add("PDF", pub.get("pdf_link"))
    add("Journal", pub.get("Journal_notOA_link"))
    if pub.get("github"):
        add("Code", f"https://github.com/{pub['github']}")
    if pub.get("biorxiv"):
        if not pub.get("pdf_link"):
            add("PDF", f"https://www.biorxiv.org/content/{pub['biorxiv']}.pdf")
        add("bioRxiv", f"https://www.biorxiv.org/content/{pub['biorxiv']}")
    if pub.get("arxiv"):
        add("PDF", f"https://arxiv.org/pdf/{pub['arxiv']}.pdf")
        add("arXiv", f"https://arxiv.org/abs/{pub['arxiv']}")
    return links


def build_publications(data_dir: Path, featured_ids: list[str]) -> list[dict]:
    raw = load_yaml(data_dir / "publications.yml") or []
    authors = load_yaml(data_dir / "authors.yml") or {}
    metrics = load_yaml(data_dir / "publication_metrics.yml") or {}
    publications: list[dict] = []
    for order, pub in enumerate(raw):
        people = []
        for key in pub.get("authors", []):
            person = authors.get(key)
            if person is None:
                raise SystemExit(f"publications.yml: {pub['id']} lists unknown author '{key}'. "
                                 f"Add it to _data/authors.yml.")
            people.append({
                "name": author_name(person),
                "website": (person.get("website") or "").strip(),
                "is_me": bool(person.get("is_me")),
            })
        links = _publication_links(pub)
        primary = next((l["url"] for label in PRIMARY_LINKS for l in links if l["label"] == label), "")
        metric = metrics.get(pub["id"]) or {}
        tags = pub.get("tags") or []
        first = people[0]["name"] if people else ""
        citation = (
            "; ".join(p["name"] for p in people) + ".\n" + pub["title"]
            + ("" if pub["title"].rstrip()[-1:] in ".?!" else ".") + "\n" + str(pub["venue"]) + ".\n" + primary
        )
        publications.append({
            "id": pub["id"],
            "order": order,
            "title": str(pub["title"]).strip(),
            "venue": str(pub["venue"]).strip(),
            "year": text.year_in(pub.get("venue")),
            "tags": tags,
            "tag_labels": [TAG_LABELS.get(t, t) for t in tags],
            "authors": people,
            "first_author": first,
            "by_me": bool(people and people[0]["is_me"]),
            "links": links,
            "url": primary,
            "image": pub.get("image"),
            "image_alt": pub.get("image_alt") or pub["title"],
            "image_credit": pub.get("image_credit") or "",
            "image_source": pub.get("image_source") or "",
            "awards": pub.get("awards") or [],
            "description": pub.get("description") or "",
            # A manuscript with no public address yet has no citations of its own to show.
            "metrics": metric if primary and metric.get("display") not in (None, "") else None,
            "citation": citation,
            "featured": pub["id"] in featured_ids,
            "search": " ".join([pub["title"], str(pub["venue"]), pub["id"]] + [p["name"] for p in people]).lower(),
        })
    ids = [p["id"] for p in publications]
    if len(set(ids)) != len(ids):
        raise SystemExit("publications.yml: publication ids must be unique.")
    publications.sort(key=lambda p: (-(p["year"] or 0), p["order"]))
    return publications


def _talk_kind(talk: dict) -> str:
    """Conference, workshop or webinar, by the same rule as the previous site."""
    title = str(talk.get("title") or "").lower()
    venue = str(talk.get("venue") or "").lower()
    location = str(talk.get("location") or "").lower()
    if "webinar" in venue or "webinar" in title or "online" in location:
        return "webinar"
    if any(word in venue or word in title for word in ("workshop", "course")) or "summer immersion" in venue:
        return "workshop"
    return "conference"


def build_talks(data_dir: Path, today: dt.date) -> list[dict]:
    raw = load_yaml(data_dir / "upcoming_talks.yml") or []
    talks: list[dict] = []
    for order, talk in enumerate(raw):
        parsed = text.parse_month_year(talk.get("date"))
        if not parsed:
            raise SystemExit(f"upcoming_talks.yml: {talk.get('id')} needs a date such as 'November 2026'.")
        year, month = parsed
        month = int(talk.get("sort_month") or month)
        end = text.parse_iso(talk.get("end_date")) or text.month_end(year, month)
        explicit = str(talk.get("status") or "").strip().lower()
        status = "completed" if explicit == "completed" or end < today else "upcoming"
        session = ""
        session_day = text.parse_iso(talk.get("session_date"))
        if session_day and talk.get("session_time"):
            session = f"{text.short_date(session_day)}, {talk['session_time']}"
            if talk.get("session_end_time"):
                session += f" to {talk['session_end_time']}"
            if talk.get("session_timezone"):
                session += f" {talk['session_timezone']}"
            if talk.get("track"):
                session += f", {talk['track']}"
        talks.append({
            "id": talk.get("id"),
            "order": order,
            "title": str(talk.get("title") or "").strip(),
            "venue": str(talk.get("venue") or "").strip(),
            "date": str(talk.get("date")).strip(),
            "year": year,
            "month": month,
            "end_date": end.isoformat(),
            "has_end_date": bool(talk.get("end_date")),
            "status": status,
            "explicit_status": "completed" if explicit == "completed" else "",
            "kind": _talk_kind(talk),
            "url": talk.get("venue_url") or talk.get("website") or "",
            "session": session,
            "session_date": session_day.isoformat() if session_day else "",
            "affiliation": talk.get("speaker_affiliation") or "",
            "location": str(talk.get("location") or "").strip(),
        })
    talks.sort(key=lambda t: (-t["year"], -t["month"], t["order"]))
    return talks


def build_news(data_dir: Path) -> list[dict]:
    raw = load_yaml(data_dir / "news.yml") or []
    items = []
    for order, item in enumerate(raw):
        parsed = text.parse_month_year(item.get("date")) or (0, 0)
        items.append({
            "date": str(item.get("date")).strip(),
            "year": parsed[0],
            "month": parsed[1],
            "order": order,
            "html": text.inline_md(item.get("description")),
            "text": text.plain(item.get("description")),
        })
    items.sort(key=lambda n: (-n["year"], -n["month"], n["order"]))
    return items


def build_linkedin(data_dir: Path) -> dict | None:
    archive = load_json(data_dir / "linkedin.json")
    if not archive:
        return None
    # Only original posts with more than 50 verified reactions are listed.
    # Every verified post still counts towards the indices in the data file.
    listed = [p for p in archive.get("posts", []) if p.get("reactions") is not None and p["reactions"] > 50]
    listed.sort(key=lambda p: (-p["reactions"], p.get("published_at") or ""))
    for post in listed:
        post["year"] = str(post.get("published_at") or "")[:4]
        published = text.parse_iso(post.get("published_at"))
        post["published_label"] = f"{published.day} {text.MONTH_SHORT[published.month - 1]} {published.year}" if published else ""
    snapshot = text.parse_iso(archive.get("snapshot_date"))
    return {
        "profile_url": archive.get("profile_url"),
        "snapshot_date": archive.get("snapshot_date"),
        "snapshot_label": f"{snapshot.day} {text.MONTH_SHORT[snapshot.month - 1]} {snapshot.year}" if snapshot else "",
        "indices": archive.get("post_indices", {}),
        "posts": listed,
        "topics": sorted({p.get("topic") for p in listed if p.get("topic")}),
    }


def build_stats(publications: list[dict], talks: list[dict], data_dir: Path, today: dt.date) -> dict:
    live = load_yaml(data_dir / "live_stats.yml") or {}
    pubs_by_year: dict[int, int] = {}
    for pub in publications:
        if pub["year"]:
            pubs_by_year[pub["year"]] = pubs_by_year.get(pub["year"], 0) + 1
    talks_by_year: dict[int, int] = {}
    for talk in talks:
        talks_by_year[talk["year"]] = talks_by_year.get(talk["year"], 0) + 1
    updated = text.parse_iso(live.get("updated_at"))
    return {
        "live": live,
        "publications": len(publications),
        "citations_display": (live.get("citations") or {}).get("display") or "",
        "citations_source": (live.get("citations") or {}).get("source") or "",
        "citations_url": (live.get("citations") or {}).get("source_url") or "",
        "citations_recorded": (live.get("citations") or {}).get("updated_at") or "",
        "stars_display": (live.get("github_stars") or {}).get("display") or "",
        "updated": updated,
        "updated_label": live.get("updated_label") or text.short_date(updated),
        "updated_long": text.long_date(updated),
        "pubs_by_year": dict(sorted(pubs_by_year.items())),
        "talks_by_year": dict(sorted(talks_by_year.items())),
    }


def load_site(root: Path, today: dt.date | None = None) -> dict:
    today = today or dt.date.today()
    config = load_yaml(root / "_config.yml") or {}
    data_dir = root / "_data"
    featured_ids = config.get("featured_publications") or []
    publications = build_publications(data_dir, featured_ids)
    talks = build_talks(data_dir, today)
    by_id = {p["id"]: p for p in publications}
    missing = [fid for fid in featured_ids if fid not in by_id]
    if missing:
        raise SystemExit(f"_config.yml: featured_publications has unknown ids: {', '.join(missing)}")

    stats = build_stats(publications, talks, data_dir, today)
    tags_in_use = [t for t in TAG_ORDER if any(t in p["tags"] for p in publications)]
    site = {
        "config": config,
        "name": config.get("name", "Srijit Seal"),
        "url": str(config.get("url", "")).rstrip("/"),
        "email": config.get("email", ""),
        "tagline": config.get("tagline", ""),
        "bio": text.paragraphs(config.get("description")),
        "bio_plain": text.plain(config.get("description")),
        "today": today,
        "year": today.year,
        "publications": publications,
        "publications_by_id": by_id,
        "featured": [by_id[fid] for fid in featured_ids],
        "pub_years": sorted({p["year"] for p in publications if p["year"]}, reverse=True),
        "tags": [{"id": t, "label": TAG_LABELS[t], "count": sum(t in p["tags"] for p in publications)}
                 for t in tags_in_use],
        "tag_labels": TAG_LABELS,
        "talks": talks,
        "talk_years": sorted({t["year"] for t in talks}, reverse=True),
        "news": build_news(data_dir),
        "path": load_yaml(data_dir / "path.yml") or [],
        "places": load_yaml(data_dir / "places.yml") or [],
        "land": json.loads((data_dir / "land.json").read_text(encoding="utf-8")),
        "press": load_yaml(data_dir / "press.yml") or [],
        "talks_more": load_yaml(data_dir / "talks_more.yml") or {},
        "service": load_yaml(data_dir / "service.yml") or {},
        "teaching": load_yaml(data_dir / "teaching.yml") or [],
        "tools": load_yaml(data_dir / "tools.yml") or {},
        "profile": load_yaml(data_dir / "profile.yml") or {},
        "redirects": load_yaml(data_dir / "redirects.yml") or {},
        "linkedin": build_linkedin(data_dir),
        "education": load_yaml(data_dir / "education.yml") or [],
        "employment": load_yaml(data_dir / "employment.yml") or [],
        "stats": stats,
    }
    return site


FRONT_MATTER = re.compile(r"\A---\s*\n(.*?)\n---\s*\n?(.*)\Z", re.S)


def load_pages(root: Path) -> list[dict]:
    """Markdown pages in `pages/`, each with a small YAML header."""
    pages = []
    for path in sorted((root / "pages").glob("*.md")):
        raw = path.read_text(encoding="utf-8")
        match = FRONT_MATTER.match(raw)
        if not match:
            raise SystemExit(f"{path.name}: the page must start with a '---' header block.")
        meta = yaml.safe_load(match.group(1)) or {}
        meta.setdefault("permalink", path.stem + ".html")
        meta.setdefault("title", path.stem)
        meta["source"] = path.name
        meta["body"] = match.group(2)
        pages.append(meta)
    return pages
