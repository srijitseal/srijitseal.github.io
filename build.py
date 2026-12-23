#!/usr/bin/env python3
# /// script
# requires-python = ">=3.9"
# dependencies = ["jinja2>=3.0", "pyyaml>=6.0", "markdown>=3.4", "pillow>=9.0"]
# ///
"""Build the site into _site/.

  python3 build.py            build once
  python3 build.py --serve    build, then serve _site/ at http://localhost:8000
  uv run build.py             the same, with uv installing the dependencies

All content is in _config.yml, _data/ and pages/. See README.md.
"""
from __future__ import annotations

import argparse
import datetime as dt
import functools
import http.server
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

from sitegen.render import Builder  # noqa: E402


class PagesHandler(http.server.SimpleHTTPRequestHandler):
    """Serve the folder the way GitHub Pages does: /tools also finds tools.html."""

    def send_head(self):
        path = Path(self.translate_path(self.path))
        if not path.exists() and path.with_name(path.name + ".html").is_file():
            self.path = self.path.split("?")[0].split("#")[0] + ".html"
        return super().send_head()

    def log_message(self, *args):
        pass


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Build the site into _site/.")
    parser.add_argument("--out", type=Path, default=ROOT / "_site", help="output folder")
    parser.add_argument("--date", help="build as if today were this date (YYYY-MM-DD), for tests")
    parser.add_argument("--serve", action="store_true", help="serve the built site on localhost")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--no-analytics", action="store_true", help="leave out Google Analytics, for previews")
    parser.add_argument("--file-links", action="store_true",
                        help="write links with file names, so the pages work when opened from disk")
    args = parser.parse_args(argv)

    today = dt.date.fromisoformat(args.date) if args.date else None
    started = time.time()
    builder = Builder(ROOT, args.out, today, file_links=args.file_links)
    if args.no_analytics:
        builder.site["config"]["google_analytics"] = ""
    builder.build()
    print(f"Built {len(builder.written)} files in {args.out} ({time.time() - started:.1f} s)")
    if not builder.env.globals["cells"]:
        print("No cell images found. Run: python3 scripts/fetch_cell_images.py")

    if args.serve:
        with http.server.ThreadingHTTPServer(("127.0.0.1", args.port), functools.partial(PagesHandler, directory=str(args.out))) as server:
            print(f"Serving http://localhost:{args.port} (Ctrl+C to stop)")
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
