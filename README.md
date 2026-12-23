# srijitseal.com

This folder holds my personal website. A Python script reads the content from data files and writes a static site into `_site/`. GitHub Actions builds the site and publishes it to GitHub Pages on every push.

The site no longer uses Jekyll. The data files in `_data/` and the settings in `_config.yml` keep the same names and fields as before, so the existing scripts and their tests still work.

## Put the site online

1. This branch replaces the Jekyll files with the generator. Nothing on srijitseal.com changes until it is merged.
2. In the repository on GitHub, open Settings, then Pages, and set Source to "GitHub Actions". This is needed once.
3. Merge this branch into `main`. The "Build and deploy" workflow builds the site, runs the tests and the checks, and publishes it. The `CNAME` file keeps the address srijitseal.com.

## Change the content

All content is in plain files. Edit a file, push, and the site rebuilds.

| To change | Edit |
| --- | --- |
| Biography, name, email, tagline, featured papers | `_config.yml` |
| Location, credentials, links, media kit text | `_data/profile.yml` |
| Publications and authors | `_data/publications.yml`, `_data/authors.yml` |
| Talks | `_data/upcoming_talks.yml` |
| Posters and the India talk series | `_data/talks_more.yml` |
| Places on the map of talks | `_data/places.yml` |
| Steps on the timeline of the CV page | `_data/path.yml` |
| News and press coverage | `_data/news.yml`, `_data/press.yml` |
| Tools | `_data/tools.yml` |
| Short links such as `/calendly` | `_data/redirects.yml` |
| Course and meetings | `pages/AIDDCourse.md`, `pages/cheminformaticsmeeting.md` |
| Education and experience | `_data/education.yml`, `_data/employment.yml` |
| Grants, awards, editorial work, boards | `_data/service.yml` |
| Students and teaching | `_data/teaching.yml` |
| LinkedIn archive | `_data/linkedin.json`, through `scripts/import_linkedin_posts.py` |

The front page has the introduction, the highlights, the publications and the talks. Tools, Course, Meetings, LinkedIn, News, CV and Media kit are pages of their own, at the same addresses as on the previous site. The LinkedIn page keeps its Google Scholar style, which is in `static/css/linkedin.css`.

The interactive highlights are in `static/js/play.js`, in plain JavaScript. They read the same data as the rest of the site, so a new paper or talk appears in them by itself. A talk in a new city needs a line in `_data/places.yml`. The rotating map of compounds is `static/data/jump-umap.bin`, made by `scripts/jump_umap.py`. The site search uses `search.json`, which `build.py` writes.

The site uses three small React components: the globe of cell images and the page headings (React Bits) and the menu highlight (Motion Primitives). Their source is in `ui/` and the built file, `static/js/ui.js`, is committed, so the site builds without Node. After a change in `ui/`, run `npm install` and `npm run build`. The page also works without this script.

The course and the meetings are Markdown files in `pages/`. Each "## " heading becomes a part of the page. The parts named under `open` in the header are shown in full and the others fold away.

A news item or a talk can also be added without editing a file. Open the Actions tab on GitHub, choose "Add an entry", press "Run workflow" and fill in the form. The workflow adds the entry, commits it and publishes the site.

## What updates by itself

The "Refresh data" workflow runs every Monday at 08:18 UTC. It reads the citation counts from OpenAlex and the star counts from GitHub, writes them to `_data/live_stats.yml` and `_data/publication_metrics.yml`, commits the change, and publishes the site. The rule that a citation count never goes down is unchanged and is still covered by `scripts/test_update_live_stats.py`.

Talks move from upcoming to completed on their end date. The weekly build sets this, and the page also checks the date in the browser, so the label is right between builds.

## Preview on your computer

```
python3 -m pip install -r requirements.txt
python3 build.py --serve
```

Then open http://localhost:8000. With `uv`, the single command `uv run build.py --serve` installs what is needed and does the same. No Ruby is required.

Two more commands are useful before a push.

```
python3 -m unittest discover -s scripts -p 'test_*.py'
python3 scripts/check_site.py
```

The first runs the tests. The second checks the built site for broken links, missing old addresses and the content rules, such as the meeting button address and the LinkedIn listing rule.

## Cell images

Every cell picture on the site is a real image from the Cell Painting Gallery, dataset `cpg0000-jump-pilot` (CPJUMP1), which is released under CC0. Nothing is simulated. The page `/cells/` on the site lists the plate, well, site, source file and checksum of every image, and the papers the gallery asks to be cited.

The fields are listed in `_data/cell_fields.json`. The script `scripts/fetch_cell_images.py` downloads the original 16-bit files from the gallery, checks each one against its MD5 checksum, and writes the web images to `static/cells/` and a manifest to `_data/cell_images.json`. The web images and the manifest are committed, so a normal build needs no download.

To add or replace a field, add an entry to `_data/cell_fields.json` with its plate, measurement folder, well, row, column and site, then run

```
python3 -m pip install pillow numpy
python3 scripts/fetch_cell_images.py
```

and commit the new files in `static/cells/` and `_data/cell_images.json`. If the new files are not committed, the deploy workflow fetches and renders them during the build.

## Addresses kept from the old site

`/`, `/AIDDCourse`, `/tools`, `/cheminformaticsmeeting`, `/digital_cv`, `/media-kit/`, `/linkedin/`, `/redirect.html`, the short links `/calendly`, `/meet`, `/mitotox`, `/CV`, `/failures` and `/agenticCV`, and everything under `/images/`, `/logos/`, `/pdf_publications/` and `/slides/`. The anchors `#work`, `#talks`, `#tutorials`, `#publications` and `#news` still work, and so do links such as `/?paper=PKSmart`.

## Folder layout

| Path | Purpose |
| --- | --- |
| `build.py` | Builds the site into `_site/` |
| `sitegen/` | The generator: loading the data, rendering |
| `templates/` | Page templates (Jinja2) |
| `static/` | Styles, scripts, fonts, cell images, the social card |
| `ui/` | Source of the React components on the home page |
| `_data/`, `_config.yml`, `pages/` | Content |
| `scripts/` | Data updates, image fetching, checks and tests |
| `.github/workflows/` | Build and deploy, weekly refresh, add an entry |
| `images/`, `logos/`, `pdf_publications/`, `slides/` | Files copied to the site unchanged |

The font is Archivo, under the SIL Open Font License. The licence text is in `static/fonts/`.
