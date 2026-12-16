"""Stream Wikimedia pageviews dumps (.bz2 / .gz / .txt) and join to SQLite via enwiki sitelinks.

Supports both Wikimedia pageviews formats:
  1. Monthly/daily complete dumps:  `en.wikipedia <Title> <page_id> <access> <monthly_total> <hourly_counts>`
  2. Standard hourly dumps:         `en <Title> <views> <bytes>`

Only titles present in the SQLite `entities.enwiki_title` column are accumulated,
keeping memory usage tiny even on multi-gigabyte pageview dumps.
"""

from __future__ import annotations

import argparse
import bz2
import gzip
import io
import os
import sqlite3
import time
import urllib.parse
from collections import defaultdict
from pathlib import Path
from typing import TextIO

try:
    import indexed_bzip2  # type: ignore
except ImportError:
    indexed_bzip2 = None


def open_text_dump(path: Path) -> TextIO:
    suffix = path.suffix.lower()
    if suffix == ".bz2":
        if indexed_bzip2 is not None:
            threads = max(1, min(16, (os.cpu_count() or 4)))
            raw = io.BufferedReader(indexed_bzip2.open(str(path), parallelization=threads), buffer_size=4 * 1024 * 1024)
            return io.TextIOWrapper(raw, encoding="utf-8", errors="ignore")
        return bz2.open(path, "rt", encoding="utf-8", errors="ignore")
    if suffix == ".gz":
        return gzip.open(path, "rt", encoding="utf-8", errors="ignore")
    return path.open("rt", encoding="utf-8", errors="ignore")


def normalize_wiki_title(raw_title: str) -> str:
    return urllib.parse.unquote(raw_title).replace("_", " ").strip()


def parse_pageview_line(line: str, target_projects: set[str]) -> tuple[str, int] | None:
    parts = line.split()
    if len(parts) < 3:
        return None
    project = parts[0]
    if project not in target_projects:
        return None
    raw_title = parts[1]
    # Format 1 (monthly/daily complete): project title page_id access total hourly...
    if len(parts) >= 5 and parts[4].isdigit():
        return normalize_wiki_title(raw_title), int(parts[4])
    # Format 2 (hourly): project title views bytes
    if parts[2].isdigit():
        return normalize_wiki_title(raw_title), int(parts[2])
    return None


def join_pageviews(
    db_path: Path,
    pageview_files: list[Path],
    projects: set[str] | None = None,
    replace: bool = False,
) -> int:
    target_projects = projects or {"en", "en.m", "en.wikipedia", "en.wikipedia.org"}
    conn = sqlite3.connect(str(db_path))
    try:
        known_titles = {
            row[0]
            for row in conn.execute("SELECT DISTINCT enwiki_title FROM entities WHERE enwiki_title != ''")
        }
        if not known_titles:
            return 0

        totals: dict[str, int] = defaultdict(int)
        for pv_path in pageview_files:
            with open_text_dump(pv_path) as fh:
                for line in fh:
                    parsed = parse_pageview_line(line, target_projects)
                    if parsed is None:
                        continue
                    title, count = parsed
                    if title in known_titles:
                        totals[title] += count

        if replace:
            conn.execute("DELETE FROM pageviews")

        rows = list(totals.items())
        conn.executemany(
            """
            INSERT INTO pageviews (enwiki_title, views) VALUES (?, ?)
            ON CONFLICT(enwiki_title) DO UPDATE SET views = views + excluded.views
            """,
            rows,
        )
        conn.commit()
        return len(rows)
    finally:
        conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Join Wikimedia pageviews dumps into the landmarks SQLite store.")
    parser.add_argument("--db", type=Path, required=True, help="Path to SQLite database created by ingest_wikidata.py")
    parser.add_argument("files", nargs="+", type=Path, help="One or more pageviews dump files (.bz2 / .gz / .txt)")
    parser.add_argument("--replace", action="store_true", help="Clear existing pageviews before inserting")
    args = parser.parse_args()

    t0 = time.monotonic()
    matched = join_pageviews(args.db, args.files, replace=args.replace)
    print(f"Joined pageviews for {matched:,} landmarks in {time.monotonic() - t0:.1f}s")


if __name__ == "__main__":
    main()
