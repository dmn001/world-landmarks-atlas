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

### 2. Optional: Join Wikimedia Pageviews via Sitelinks
Download monthly or daily pageviews dumps from https://dumps.wikimedia.org/other/pageview_complete/ and join only matching titles:

```bash
python -m pipeline.join_pageviews \
  --db ./landmarks.sqlite \
  /path/to/pageviews-202601-user.bz2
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
