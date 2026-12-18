"""Stream a Wikidata JSON dump (.json.bz2 / .json.gz / .json / .jsonl) into SQLite.

Uses a fast byte-level pre-filter (`b'"P625"' in raw_line`) before JSON parsing
so non-geolocated entities (98%+ of Wikidata) are skipped at native C speed.
"""

from __future__ import annotations

import argparse
import bz2
import gzip
import io
import json
import os
import re
import sqlite3
import sys
import time
from pathlib import Path
from typing import BinaryIO, Iterator

try:
    import indexed_bzip2  # type: ignore
except ImportError:
    indexed_bzip2 = None

from .config import P31_CATEGORY_MAP, RUIN_OR_ARCHAEOLOGICAL_QIDS

ALLOWED_P31 = set(P31_CATEGORY_MAP.keys()) | RUIN_OR_ARCHAEOLOGICAL_QIDS

SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS entities (
    qid TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    enwiki_title TEXT NOT NULL DEFAULT '',
    sitelinks INTEGER NOT NULL DEFAULT 0,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    country_qid TEXT NOT NULL DEFAULT '',
    inception_year INTEGER,
    demolished_year INTEGER,
    is_ruin INTEGER NOT NULL DEFAULT 0,
    p31_qids TEXT NOT NULL DEFAULT '',
    p1435_qids TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS pageviews (
    enwiki_title TEXT PRIMARY KEY,
    views INTEGER NOT NULL DEFAULT 0
);

-- Known landmark types that have an English Wikipedia article but no coordinates on Wikidata (for
-- example Alton Towers). fill_coordinates.py looks the coordinates up and moves them into entities.
CREATE TABLE IF NOT EXISTS missing_coords (
    qid TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    enwiki_title TEXT NOT NULL,
    sitelinks INTEGER NOT NULL DEFAULT 0,
    country_qid TEXT NOT NULL DEFAULT '',
    inception_year INTEGER,
    demolished_year INTEGER,
    is_ruin INTEGER NOT NULL DEFAULT 0,
    p31_qids TEXT NOT NULL DEFAULT '',
    p1435_qids TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ingest_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entities_country ON entities(country_qid);
CREATE INDEX IF NOT EXISTS idx_entities_sitelinks ON entities(sitelinks DESC);
CREATE INDEX IF NOT EXISTS idx_entities_enwiki ON entities(enwiki_title);
"""

YEAR_RE = re.compile(r"^([+-]?\d{1,5})-")


def open_dump(path: Path) -> BinaryIO:
    suffix = path.suffix.lower()
    if suffix == ".bz2":
        if indexed_bzip2 is not None:
            threads = max(1, min(16, (os.cpu_count() or 4)))
            return io.BufferedReader(indexed_bzip2.open(str(path), parallelization=threads), buffer_size=4 * 1024 * 1024)
        return bz2.open(path, "rb")
    if suffix == ".gz":
        return gzip.open(path, "rb")
    return path.open("rb")


def extract_claim_qids(claims: dict, prop: str) -> list[str]:
    out: list[str] = []
    for stmt in claims.get(prop, ()):
        mainsnak = stmt.get("mainsnak") or {}
        if mainsnak.get("snaktype") != "value":
            continue
        val = (mainsnak.get("datavalue") or {}).get("value")
        if isinstance(val, dict) and "id" in val:
            out.append(val["id"])
    return out


def extract_coord(claims: dict) -> tuple[float, float] | None:
    for stmt in claims.get("P625", ()):
        mainsnak = stmt.get("mainsnak") or {}
        if mainsnak.get("snaktype") != "value":
            continue
        val = (mainsnak.get("datavalue") or {}).get("value")
        if isinstance(val, dict) and "latitude" in val and "longitude" in val:
            lat = float(val["latitude"])
            lng = float(val["longitude"])
            if -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0:
                return round(lat, 6), round(lng, 6)
    return None


def extract_earliest_year(claims: dict, prop: str) -> int | None:
    years: list[int] = []
    for stmt in claims.get(prop, ()):
        mainsnak = stmt.get("mainsnak") or {}
        if mainsnak.get("snaktype") != "value":
            continue
        val = (mainsnak.get("datavalue") or {}).get("value")
        if isinstance(val, dict) and isinstance(val.get("time"), str):
            m = YEAR_RE.match(val["time"])
            if m:
                yr = int(m.group(1))
                if -5000 <= yr <= 2035:
                    years.append(yr)
    return min(years) if years else None


def parse_entity_line(
    raw_line: bytes,
    min_sitelinks: int = 2,
    require_enwiki: bool = True,
    filter_known_p31: bool = False,
    keep_missing_coords: bool = False,
) -> tuple | None:
    """Return an `entities` row. With `keep_missing_coords`, known landmark types without coordinates are
    returned too, with None for latitude and longitude."""
    # Fast byte-level pre-filter: skip non-items and entities lacking coordinates (P625)
    if keep_missing_coords:
        if b'"P625"' not in raw_line and not (b'"enwiki"' in raw_line and b'"P17"' in raw_line):
            return None
    elif b'"P625"' not in raw_line:
        return None
    if b'"type":"item"' not in raw_line and b'"type": "item"' not in raw_line:
        return None

    line = raw_line.strip()
    if not line or line in (b"[", b"]"):
        return None
    if line.endswith(b","):
        line = line[:-1]

    try:
        obj = json.loads(line)
    except json.JSONDecodeError:
        return None

    if obj.get("type") != "item":
        return None

    qid = obj.get("id")
    if not qid:
        return None

    sitelinks_dict = obj.get("sitelinks") or {}
    sitelink_count = len(sitelinks_dict)
    if sitelink_count < min_sitelinks:
        return None

    enwiki = sitelinks_dict.get("enwiki")
    enwiki_title = enwiki.get("title", "") if isinstance(enwiki, dict) else ""
    if require_enwiki and not enwiki_title:
        return None

    claims = obj.get("claims") or {}
    coord = extract_coord(claims)
    p31_list = extract_claim_qids(claims, "P31")
    if coord is None:
        if not (keep_missing_coords and enwiki_title and set(p31_list) & ALLOWED_P31):
            return None
        coord = (None, None)

    p1435_list = extract_claim_qids(claims, "P1435")

    if filter_known_p31 and not (set(p31_list) & ALLOWED_P31) and not p1435_list:
        return None

    p17_list = extract_claim_qids(claims, "P17")
    country_qid = p17_list[0] if p17_list else ""

    labels = obj.get("labels") or {}
    en_label = (labels.get("en") or {}).get("value") or enwiki_title or qid
    descs = obj.get("descriptions") or {}
    en_desc = (descs.get("en") or {}).get("value") or ""

    inception = extract_earliest_year(claims, "P571")
    demolished = extract_earliest_year(claims, "P576")
    is_ruin = 1 if (set(p31_list) & RUIN_OR_ARCHAEOLOGICAL_QIDS or "ruin" in en_desc.lower()) else 0

    return (
        qid,
        en_label,
        en_desc,
        enwiki_title,
        sitelink_count,
        coord[0],
        coord[1],
        country_qid,
        inception,
        demolished,
        is_ruin,
        ",".join(dict.fromkeys(p31_list)),
        ",".join(dict.fromkeys(p1435_list)),
    )


def init_db(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.executescript(SCHEMA_SQL)
    return conn


def save_missing_coords(conn: sqlite3.Connection, rows: list[tuple]) -> None:
    conn.executemany("INSERT OR REPLACE INTO missing_coords VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)
    conn.commit()


def set_ingest_status(conn: sqlite3.Connection, status: str) -> None:
    """Record whether `entities` covers the whole dump ("complete") or only part of it."""
    conn.execute("INSERT OR REPLACE INTO ingest_meta (key, value) VALUES ('status', ?)", (status,))
    conn.commit()


def get_ingest_status(conn: sqlite3.Connection) -> str:
    """Return "complete", "running" (also what a killed run leaves behind), "limited" or "unknown"."""
    try:
        row = conn.execute("SELECT value FROM ingest_meta WHERE key = 'status'").fetchone()
    except sqlite3.OperationalError:  # database predates ingest_meta
        return "unknown"
    return row[0] if row else "unknown"


def iter_dump_rows(
    dump_path: Path,
    min_sitelinks: int = 2,
    require_enwiki: bool = True,
    filter_known_p31: bool = False,
    limit: int | None = None,
    keep_missing_coords: bool = False,
) -> Iterator[tuple]:
    scanned = 0
    matched = 0
    t0 = time.monotonic()
    with open_dump(dump_path) as fh:
        for raw_line in fh:
            scanned += 1
            row = parse_entity_line(
                raw_line,
                min_sitelinks=min_sitelinks,
                require_enwiki=require_enwiki,
                filter_known_p31=filter_known_p31,
                keep_missing_coords=keep_missing_coords,
            )
            if row is not None:
                matched += 1
                yield row
                if limit is not None and matched >= limit:
                    break
            if scanned % 250_000 == 0:
                elapsed = max(0.1, time.monotonic() - t0)
                print(
                    f"[ingest] scanned={scanned:,} matched={matched:,} "
                    f"rate={scanned / elapsed:,.0f} lines/s",
                    file=sys.stderr,
                    flush=True,
                )


def ingest_dump(
    dump_path: Path,
    db_path: Path,
    min_sitelinks: int = 2,
    require_enwiki: bool = True,
    filter_known_p31: bool = False,
    limit: int | None = None,
    batch_size: int = 2000,
    keep_missing_coords: bool = False,
) -> int:
    conn = init_db(db_path)
    insert_sql = """
        INSERT OR REPLACE INTO entities (
            qid, label, description, enwiki_title, sitelinks,
            lat, lng, country_qid, inception_year, demolished_year,
            is_ruin, p31_qids, p1435_qids
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """
    batch: list[tuple] = []
    missing: list[tuple] = []
    total = 0
    try:
        # Stays "running" if the process dies, so curate/export can refuse a half-read dump.
        set_ingest_status(conn, "running")
        for row in iter_dump_rows(
            dump_path,
            min_sitelinks=min_sitelinks,
            require_enwiki=require_enwiki,
            filter_known_p31=filter_known_p31,
            limit=limit,
            keep_missing_coords=keep_missing_coords,
        ):
            if row[5] is None:
                missing.append(row[:5] + row[7:])
                continue
            batch.append(row)
            if len(batch) >= batch_size:
                conn.executemany(insert_sql, batch)
                conn.commit()
                total += len(batch)
                batch.clear()
        if batch:
            conn.executemany(insert_sql, batch)
            conn.commit()
            total += len(batch)
        save_missing_coords(conn, missing)
        set_ingest_status(conn, "complete" if limit is None else "limited")
    finally:
        conn.close()
    return total


def main() -> None:
    parser = argparse.ArgumentParser(description="Stream a Wikidata JSON dump into SQLite.")
    parser.add_argument("--dump", type=Path, required=True, help="Path to latest-all.json.bz2 (or .gz / .json)")
    parser.add_argument("--db", type=Path, required=True, help="Output SQLite database path")
    parser.add_argument("--min-sitelinks", type=int, default=2, help="Minimum Wikipedia sitelinks (default: 2)")
    parser.add_argument("--allow-non-enwiki", action="store_true", help="Keep items without an English Wikipedia article")
    parser.add_argument(
        "--filter-known-p31",
        action="store_true",
        help="Only store items matching configured P31 landmark classes or having P1435 heritage",
    )
    parser.add_argument(
        "--keep-missing-coords",
        action="store_true",
        help="Also record landmarks without coordinates, for fill_coordinates.py (slower)",
    )
    parser.add_argument("--limit", type=int, default=None, help="Stop after N matched entities (for dev testing)")
    args = parser.parse_args()

    t0 = time.monotonic()
    count = ingest_dump(
        dump_path=args.dump,
        db_path=args.db,
        min_sitelinks=args.min_sitelinks,
        require_enwiki=not args.allow_non_enwiki,
        filter_known_p31=args.filter_known_p31,
        limit=args.limit,
        keep_missing_coords=args.keep_missing_coords,
    )
    print(f"Ingested {count:,} geo-located entities into {args.db} in {time.monotonic() - t0:.1f}s")


if __name__ == "__main__":
    main()
