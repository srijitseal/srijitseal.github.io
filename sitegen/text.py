"""Small text helpers: inline Markdown, dates and slugs."""

from __future__ import annotations

import datetime as dt
import html
import re

from markupsafe import Markup

MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9, "oct": 10,
    "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}
MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July",
               "August", "September", "October", "November", "December"]
MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

_LINK = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")
_BOLD = re.compile(r"\*\*(.+?)\*\*")
_ITALIC = re.compile(r"(?<![\*\w])\*(?!\s)(.+?)(?<!\s)\*(?![\*\w])")
_CODE = re.compile(r"`([^`]+)`")
_BREAK = re.compile(r"\s*<br\s*/?>\s*", re.I)


def is_external(url: str) -> bool:
    return url.startswith(("http://", "https://")) and "://srijitseal.com" not in url


def link_attrs(url: str) -> str:
    """Attributes for links that leave the site."""
    return ' rel="noopener"' if is_external(url) else ""


def inline_md(text: str | None) -> Markup:
    """Turn a line of light Markdown into safe HTML.

    Supports [links](https://...), **bold**, *italic* and `code`. Everything
    else is escaped, so data files cannot inject markup by accident.
    """
    if not text:
        return Markup("")
    out = html.escape(str(text).strip(), quote=False)

    def link(match: re.Match) -> str:
        # The text was escaped above, so undo that for the address before
        # escaping it once as an attribute value.
        label, url = match.group(1), html.unescape(match.group(2))
        return f'<a href="{html.escape(url, quote=True)}"{link_attrs(url)}>{label}</a>'

    out = _LINK.sub(link, out)
    out = _CODE.sub(r"<code>\1</code>", out)
    out = _BOLD.sub(r"<strong>\1</strong>", out)
    out = _ITALIC.sub(r"<em>\1</em>", out)
    return Markup(out)


def paragraphs(text: str | None) -> list[Markup]:
    """Split text on <br> tags or blank lines and format each part."""
    if not text:
        return []
    parts = [p for chunk in re.split(r"\n\s*\n", str(text)) for p in _BREAK.split(chunk)]
    return [inline_md(" ".join(p.split())) for p in parts if p.strip()]


def plain(text: str | None) -> str:
    """Strip Markdown and HTML, for meta descriptions and search text."""
    if not text:
        return ""
    out = _LINK.sub(r"\1", str(text))
    out = re.sub(r"<[^>]+>", " ", out)
    out = re.sub(r"[*`]", "", out)
    return " ".join(out.split())


def parse_month_year(value: str | None) -> tuple[int, int] | None:
    """'November 2026' or 'Nov 2026' -> (2026, 11).

    A year on its own, such as '2026', is read as December of that year, so
    that an event with no month given still sorts into the right year.
    """
    if not value:
        return None
    parts = str(value).replace(",", " ").split()
    if not parts:
        return None
    try:
        year = int(parts[-1])
    except ValueError:
        return None
    if len(parts) == 1:
        return (year, 12)
    month = MONTHS.get(parts[0].lower().rstrip("."))
    return (year, month) if month else None


def month_end(year: int, month: int) -> dt.date:
    first_next = dt.date(year + (month == 12), month % 12 + 1, 1)
    return first_next - dt.timedelta(days=1)


def parse_iso(value) -> dt.date | None:
    if isinstance(value, dt.datetime):
        return value.date()
    if isinstance(value, dt.date):
        return value
    if not value:
        return None
    try:
        return dt.date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def long_date(day: dt.date | None) -> str:
    return f"{MONTH_NAMES[day.month - 1]} {day.day}, {day.year}" if day else ""


def short_date(day: dt.date | None) -> str:
    return f"{MONTH_SHORT[day.month - 1]} {day.day}, {day.year}" if day else ""


def year_in(text: str | None) -> int | None:
    match = re.search(r"\b(19|20)\d{2}\b", str(text or ""))
    return int(match.group(0)) if match else None


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(text).lower()).strip("-")


def thousands(value) -> str:
    try:
        return f"{int(value):,}"
    except (TypeError, ValueError):
        return str(value)
