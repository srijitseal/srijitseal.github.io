#!/usr/bin/env python3
"""Add a news item or a talk to the data files.

  python3 scripts/add_entry.py news --date "Dec 2026" --text "Our paper [title](https://...) is out."
  python3 scripts/add_entry.py talk --title "..." --venue "..." --date "March 2027" \
      --location "Boston, MA, US" --url "https://..." [--end-date 2027-03-14]

The new entry goes at the top of the file, and the rest of the file is left
as it is, comments included. The "Add an entry" workflow on GitHub runs this
script with the values typed into its form.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NEWS = ROOT / "_data" / "news.yml"
TALKS = ROOT / "_data" / "upcoming_talks.yml"
MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]


def quoted(value: str) -> str:
    """A YAML double-quoted string. JSON strings are valid YAML."""
    return json.dumps(" ".join(str(value).split()), ensure_ascii=False)


def check_month_year(value: str) -> str:
    match = re.fullmatch(r"\s*([A-Za-z]{3,9})\.?\s+(\d{4})\s*", value or "")
    if not match or not any(month.startswith(match.group(1).lower()[:3]) for month in MONTHS):
        raise SystemExit(f'The date must look like "March 2027" or "Mar 2027", not "{value}".')
    return f"{match.group(1)} {match.group(2)}"


def check_iso(value: str, name: str) -> str:
    if value and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise SystemExit(f"{name} must look like 2027-03-14.")
    return value


def slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:60]


def prepend(path: Path, block: str) -> None:
    """Put the block before the first list item, after any leading comments."""
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    match = re.search(r"^- ", text, flags=re.M)
    position = match.start() if match else len(text)
    path.write_text(text[:position] + block + "\n" + text[position:], encoding="utf-8")


def add_news(args) -> str:
    date = check_month_year(args.date)
    if not args.text.strip():
        raise SystemExit("The news text is empty.")
    prepend(NEWS, f"- date: {quoted(date)}\n  description: {quoted(args.text)}\n")
    return f"Added a news item for {date}."


def add_talk(args) -> str:
    date = check_month_year(args.date)
    if not args.title.strip() or not args.venue.strip():
        raise SystemExit("A talk needs a title and a venue.")
    existing = TALKS.read_text(encoding="utf-8") if TALKS.exists() else ""
    identifier = slug(f"{args.venue} {date} {args.title}")
    if re.search(rf"^- id: {re.escape(identifier)}\s*$", existing, flags=re.M):
        raise SystemExit("This talk is already in the list.")
    lines = [f"- id: {identifier}", f"  title: {quoted(args.title)}", f"  venue: {quoted(args.venue)}", f"  date: {quoted(date)}"]
    optional = [
        ("end_date", check_iso(args.end_date, "The end date")),
        ("session_date", check_iso(args.session_date, "The session date")),
        ("session_time", args.session_time),
        ("session_timezone", args.session_timezone),
        ("speaker_affiliation", args.affiliation),
        ("location", args.location),
        ("website", args.url),
    ]
    for key, value in optional:
        if value and value.strip():
            lines.append(f"  {key}: {quoted(value)}")
    prepend(TALKS, "\n".join(lines) + "\n")
    return f"Added the talk {identifier}."


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Add a news item or a talk.")
    kinds = parser.add_subparsers(dest="kind", required=True)
    news = kinds.add_parser("news")
    news.add_argument("--date", required=True, help='for example "Dec 2026"')
    news.add_argument("--text", required=True, help="one or two sentences, links as [label](address)")
    talk = kinds.add_parser("talk")
    talk.add_argument("--title", required=True)
    talk.add_argument("--venue", required=True)
    talk.add_argument("--date", required=True, help='for example "March 2027"')
    talk.add_argument("--location", default="")
    talk.add_argument("--url", default="")
    talk.add_argument("--end-date", default="")
    talk.add_argument("--session-date", default="")
    talk.add_argument("--session-time", default="")
    talk.add_argument("--session-timezone", default="")
    talk.add_argument("--affiliation", default="")
    args = parser.parse_args(argv)
    message = add_news(args) if args.kind == "news" else add_talk(args)
    try:  # make sure the file still reads as YAML when PyYAML is available
        import yaml
        yaml.safe_load((NEWS if args.kind == "news" else TALKS).read_text(encoding="utf-8"))
    except ImportError:
        pass
    print(message)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
