# Offline Wikidata & Pageviews Landmark Pipeline

A zero-API-rate-limit local pipeline for streaming a Wikidata JSON dump (`latest-all.json.bz2`), optionally joining Wikimedia pageviews dumps via `enwiki` sitelinks, and rapidly iterating on landmark selection, heritage boosts, ~150m spatial deduplication, and per-country Top 10/20 rankings.

## Why Offline?
- No Wikidata SPARQL 429 rate limits or timeouts.
- Uses a fast byte-level pre-filter (`b'"P625"'`) so 98%+ of non-geolocated Wikidata entities are skipped before JSON parsing.
- Stores all geo-located candidates in a compact local SQLite database (`landmarks.sqlite`) so re-tuning `P31` categories, `P1435` heritage boosts, dedup radius, or ranking weights takes **seconds**.

## Pipeline Stages

### 1. Stream Wikidata Dump → SQLite
Download `latest-all.json.bz2` from https://dumps.wikimedia.org/wikidatawiki/entities/ and ingest once:

```bash
python -m pipeline.ingest_wikidata \
  --dump /path/to/latest-all.json.bz2 \
  --db ./landmarks.sqlite \
  --min-sitelinks 2 \
  --filter-known-p31
```

*(Omit `--filter-known-p31` if you want to keep all geo-located items with English Wikipedia articles so you can freely expand `P31_CATEGORY_MAP` in `pipeline/config.py` without re-streaming the dump.)*

The ingest records its status in the `ingest_meta` table. Curation and export refuse a database whose ingest was killed, was run with `--limit`, or predates the status table, because landmarks would be silently missing from it. Re-run the ingest to the end, or pass `--allow-partial` for experiments.

### 2. Optional: Join Wikimedia Pageviews via Sitelinks
Download monthly or daily pageviews dumps from https://dumps.wikimedia.org/other/pageview_complete/ and join only matching titles:

```bash
python -m pipeline.join_pageviews \
  --db ./landmarks.sqlite \
  /path/to/pageviews-202601-user.bz2
```

### 2b. Optional: Recover Places Without Coordinates
Some landmarks have an English Wikipedia article but no coordinates on Wikidata. Ingest with `--keep-missing-coords` (slower) to record them, then take the coordinates from their articles and refresh the view counts:

```bash
python -m pipeline.fill_coordinates --db ./landmarks.sqlite
python -m pipeline.join_pageviews --db ./landmarks.sqlite --replace /path/to/pageviews-202601-user.bz2
```

### 3. Rapid Curation & Per-Country Top N Rankings
Iterate on `pipeline/config.py` (`P31_CATEGORY_MAP`, `HERITAGE_BOOSTS`, `RUIN_OR_ARCHAEOLOGICAL_QIDS`) and re-run in seconds:

```bash
# Visitable travel/discovery mode (excludes non-ruin demolished items via P576)
python -m pipeline.curate \
  --db ./landmarks.sqlite \
  --mode travel \
  --top-n 20 \
  --dedup-meters 150 \
  --out-json ./curated_travel.json

# Historical / educational atlas mode (keeps demolished landmarks for the Time Machine)
python -m pipeline.curate \
  --db ./landmarks.sqlite \
  --mode historical \
  --top-n 20 \
  --dedup-meters 150 \
  --out-json ./curated_historical.json
```

Pass `--out-parquet ./curated.parquet` if `pyarrow` is installed.

### 4. Export into `data/`
Preview with `--dry-run` first. `--report` writes the full list of added and removed places.

```bash
python -m pipeline.export_atlas \
  --db ./landmarks.sqlite \
  --top-world 100 --always-world 70 \
  --top-us 50 --always-us 50 \
  --top-uk 60 --always-uk 50 \
  --extras-min-score 30 \
  --report ./export_report.json
```

These are the settings behind the committed data. Each region is replaced by its top N, plus every landmark scoring at least the `--always-*` value, so the cap cannot cut famous places from crowded regions such as Italy or London.

`--extras-min-score` writes every other place with at least that score to `data/<atlas>/extras.json`. The app loads these in 5-degree squares once the map is zoomed in, and shows as many as fit. Below a score of 30 the places are mostly minor hills, small dams and local churches with a few dozen views a month.

Pass `--keep-existing` to leave current entries unchanged and only add missing ones. Both modes skip ordinary towns (see `SETTLEMENT_QIDS` in `pipeline/config.py`).

Each place also gets `themes`, the Historic / Attractions / Nature buttons it belongs to. `themes_for` in `curate.py` works them out from the type lists in `config.py` (`ATTRACTION_QIDS`, `HISTORIC_QIDS`, `NEVER_ATTRACTION_QIDS`), heritage listing and age. Places with no group, such as office towers and dams, only appear under All.

`naming.py` decides the names and descriptions. Places keep their Wikidata label, except the few in `RENAMES`. When Wikipedia uses another name, it goes in `aliases`, which the app searches but does not show on the map. Descriptions mention the country, state or county once.

After exporting the world atlas, run these scripts:

- `python scripts/build_antarctica.py --db ./landmarks.sqlite`. Antarctica is not a country, so the export leaves its places out.
- `python scripts/build_ocean_countries.py --db ./landmarks.sqlite`. Only needed if the Maldives, Mauritius or Seychelles are missing. Run `python scripts/build_borders.py --only-light` after it.
- `python scripts/build_gibraltar.py`. Takes the places in Gibraltar out of Spain, whose outline is the nearest one if Gibraltar has none. Run `python scripts/build_borders.py --only-light` after it.
- `python scripts/build_city_states.py`. Puts the places of Monaco and Vatican City under their own country instead of France and Italy, whose outlines swallow them. Run it after `apply_location_fixes.py` and after building the atlases of France and Italy.
- `python scripts/build_country_atlas.py all`. The countries in the Regions menu, except the US and UK, are made from the world atlas.
- `python scripts/build_small_outlines.py`. Draws 40 small countries and territories, from Vatican City to Luxembourg, from `data/small-outlines.geojson`, as Natural Earth has only a few dozen points for many of them, and fits their neighbours. Run `python scripts/build_borders.py --only-light` after it.
- `python scripts/apply_location_fixes.py`. Moves places that Wikidata has in the wrong spot, listed in `data/location-fixes.json`. The export already uses that list, so this is only needed after adding to it.
- `python scripts/apply_country_fixes.py`. Moves places that rough borders put under a neighbouring country, listed in `data/country-fixes.json`, as Fisht Olympic Stadium under Georgia. Run it after building the atlases of countries.
- `python scripts/build_disputed_areas.py`. Draws Crimea, the Golan Heights and the line through Jerusalem as the United Nations and most countries see them, from `data/disputed-areas.geojson`; Natural Earth draws who controls the land. Run it after `apply_country_fixes.py`, then `python scripts/build_borders.py --only-light`.
- `python scripts/build_sizes.py`. Adds the size of each country and region to the index files, which the scripts above write without it.
- `python scripts/build_capitals.py`. Capital cities for the quiz, from Natural Earth (`ne_10m_populated_places_simple`, public domain) with a few corrections. Its header says how to run it.
- `python scripts/build_countries.py --borders ne_10m_admin_0_countries_lakes.geojson`. Collects the facts for the cards of countries. Only needed for new countries, or once a year for the population.
- `python scripts/build_photos.py`. New places have no stored photo address yet; until then the app asks Wikipedia for each one.

If a famous place is missing, look up its `p31_qids` in the `entities` table: its type is probably not in `P31_CATEGORY_MAP`. Railway stations, rivers, islands and neighbourhoods are left out on purpose. Types that also cover institutions (a university is a "building complex") belong in `BROAD_TYPE_MATCHES` as well.

When adding a type to `P31_CATEGORY_MAP`, check the QID's label on Wikidata. A wrong QID raises no error; it just drops every landmark of that type.
