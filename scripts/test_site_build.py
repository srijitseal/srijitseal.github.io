"""Tests for the site generator. Run with:

  python3 -m unittest discover -s scripts -p 'test_site_build.py'
"""
import datetime as dt
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from sitegen import content, render, text  # noqa: E402
import add_entry  # noqa: E402
import fetch_cell_images  # noqa: E402


class TextHelpers(unittest.TestCase):
    def test_inline_markdown_escapes_html(self):
        html = str(text.inline_md("A <b> [paper](https://example.org/a?b=1&c=2) **now**"))
        self.assertIn("&lt;b&gt;", html)
        self.assertIn('href="https://example.org/a?b=1&amp;c=2"', html)
        self.assertIn("<strong>now</strong>", html)

    def test_month_year(self):
        self.assertEqual(text.parse_month_year("November 2026"), (2026, 11))
        self.assertEqual(text.parse_month_year("Sep 2025"), (2025, 9))
        self.assertEqual(text.parse_month_year("2026"), (2026, 12))
        self.assertIsNone(text.parse_month_year("soon"))

    def test_year_in_venue(self):
        self.assertEqual(text.year_in("ICML 2024 Workshop on ML for Life and Material Sciences"), 2024)


class Content(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.site = content.load_site(ROOT, dt.date(2026, 11, 26))

    def test_every_publication_has_a_year_and_a_link(self):
        for pub in self.site["publications"]:
            self.assertTrue(pub["year"], pub["id"])
            # Only a manuscript that is still under review may be without a link.
            self.assertTrue(pub["url"] or "under peer review" in pub["venue"].lower(), pub["id"])

    def test_featured_ids_exist(self):
        self.assertEqual(len(self.site["featured"]), len(self.site["config"]["featured_publications"]))

    def test_timeline_and_game(self):
        with tempfile.TemporaryDirectory() as folder:
            builder = render.Builder(ROOT, Path(folder), dt.date(2026, 11, 26))
            years = builder.timeline()
            self.assertEqual([y["year"] for y in years], sorted(y["year"] for y in years))
            self.assertLessEqual(years[-1]["year"], 2026)
            self.assertEqual(sum(len(y["steps"]) for y in years), len(self.site["path"]))
            game = builder.game_data(lambda name: name)
            self.assertTrue(game["control"] and game["treated"])
            self.assertTrue(all(f["corners"] for f in game["control"] + game["treated"]))

    def test_map_of_compounds_has_one_record_per_compound(self):
        # Five bytes for each of the 115,795 compounds that have a structure.
        self.assertEqual((ROOT / "static" / "data" / "jump-umap.bin").stat().st_size, 115795 * 5)

    def test_every_talk_in_a_city_is_on_the_map(self):
        words = [w for place in self.site["places"] for w in place["match"]]
        for talk in self.site["talks"]:
            where = talk["location"] or ""
            if where in ("UK", "") or any(w in where for w in ("Virtual", "Online")):
                continue
            self.assertTrue(any(w in where for w in words), f"add {where!r} to _data/places.yml")

    def test_a_talk_with_only_a_year_sorts_by_sort_month(self):
        talks = {t["id"]: t for t in self.site["talks"]}
        self.assertEqual((talks["openadmet-2026-webinar"]["year"], talks["openadmet-2026-webinar"]["month"]), (2026, 4))

    def test_talk_status_follows_the_end_date(self):
        before = content.build_talks(ROOT / "_data", dt.date(2020, 1, 1))
        after = content.build_talks(ROOT / "_data", dt.date(2099, 1, 1))
        self.assertTrue(any(t["status"] == "upcoming" for t in before))
        self.assertTrue(all(t["status"] == "completed" for t in after))

    def test_linkedin_lists_only_posts_above_fifty_reactions(self):
        posts = self.site["linkedin"]["posts"]
        self.assertTrue(all(p["reactions"] > 50 for p in posts))
        self.assertEqual([p["reactions"] for p in posts], sorted((p["reactions"] for p in posts), reverse=True))


class CellImages(unittest.TestCase):
    def test_object_keys_follow_the_gallery_layout(self):
        config = fetch_cell_images.load_config()
        field = config["fields"][0]
        key = fetch_cell_images.object_key(config["dataset"], field, 5)
        self.assertTrue(key.startswith("cpg0000-jump-pilot/source_4/images/"))
        self.assertTrue(key.endswith(f"r{field['row']:02d}c{field['col']:02d}f{field['site']:02d}p01-ch5sk1fk1fl1.tiff"))

    def test_manifest_matches_the_config(self):
        manifest_path = ROOT / "_data" / "cell_images.json"
        if not manifest_path.exists():
            self.skipTest("cell images have not been rendered")
        config = fetch_cell_images.load_config()
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual([f["id"] for f in manifest["fields"]], [f["id"] for f in config["fields"]])
        for built, wanted in zip(manifest["fields"], config["fields"]):
            for channel, md5 in wanted["md5"].items():
                self.assertEqual(built["sources"][channel]["md5"], md5)


class Scripts(unittest.TestCase):
    def test_add_news_goes_to_the_top_and_keeps_the_rest(self):
        with tempfile.TemporaryDirectory() as folder:
            news = Path(folder) / "news.yml"
            news.write_text('# note\n- date: "Oct 2026"\n  description: "Old"\n', encoding="utf-8")
            original, add_entry.NEWS = add_entry.NEWS, news
            try:
                add_entry.main(["news", "--date", "Dec 2026", "--text", 'A "quoted" line: with a colon'])
            finally:
                add_entry.NEWS = original
            import yaml
            items = yaml.safe_load(news.read_text(encoding="utf-8"))
            self.assertEqual(items[0], {"date": "Dec 2026", "description": 'A "quoted" line: with a colon'})
            self.assertEqual(items[1]["description"], "Old")
            self.assertTrue(news.read_text(encoding="utf-8").startswith("# note\n"))

    def test_add_entry_rejects_a_bad_date(self):
        with self.assertRaises(SystemExit):
            add_entry.check_month_year("next spring")


if __name__ == "__main__":
    unittest.main()
