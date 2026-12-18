"""Look up coordinates on English Wikipedia for landmarks that have none on Wikidata.

`ingest_wikidata.py --keep-missing-coords` records them in `missing_coords`. Those whose article has a
primary coordinate on Earth are added to `entities`. Run `join_pageviews.py --replace` afterwards, so that
the added places get their view counts too.
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Callable

API = "https://en.wikipedia.org/w/api.php"
TITLES_PER_REQUEST = 50


def fetch_coordinates(titles: list[str]) -> dict[str, tuple[float, float]]:
    """Coordinates by requested title. Raises if Wikipedia keeps refusing."""
    query = urllib.parse.urlencode({
        "action": "query", "format": "json", "formatversion": "2", "redirects": "1",
        "prop": "coordinates", "coprop": "globe", "colimit": "max", "titles": "|".join(titles),
    })
    request = urllib.request.Request(API, data=query.encode(), headers={"User-Agent": "landmark-coordinates/1.0"})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                data = json.load(response)
            if "query" in data:
                break
            problem = str(data.get("error"))
        except (urllib.error.URLError, TimeoutError) as exc:
            problem = str(exc)
        time.sleep(min(120, 10 * 2**attempt))
    else:
        raise RuntimeError(f"Wikipedia did not answer: {problem}")
    return parse_coordinates(data, titles)


def parse_coordinates(data: dict, titles: list[str]) -> dict[str, tuple[float, float]]:
    renamed = {r["from"]: r["to"] for key in ("normalized", "redirects") for r in data["query"].get(key, [])}
    found = {}
    for page in data["query"].get("pages", []):
        for coord in page.get("coordinates", []):
            if coord.get("primary", True) and coord.get("globe", "earth") == "earth":
                found[page["title"]] = (round(coord["lat"], 6), round(coord["lon"], 6))
                break
    out = {}
    for title in titles:
        target = renamed.get(title, title)
        target = renamed.get(target, target)  # normalized, then redirected
        if target in found:
            out[title] = found[target]
    return out


def fill_coordinates(
    db_path: Path,
    min_sitelinks: int = 3,
    fetch: Callable[[list[str]], dict[str, tuple[float, float]]] = fetch_coordinates,
    pause_seconds: float = 2.0,
) -> tuple[int, int]:
    """Return (places looked up, places added)."""
    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute(
            """
            SELECT * FROM missing_coords
            WHERE sitelinks >= ? AND country_qid != '' AND qid NOT IN (SELECT qid FROM entities)
            ORDER BY sitelinks DESC, qid
            """,
            (min_sitelinks,),
        ).fetchall()
        added = 0
        for start in range(0, len(rows), TITLES_PER_REQUEST):
            batch = rows[start : start + TITLES_PER_REQUEST]
            coords = fetch([row[3] for row in batch])
            complete = [row[:5] + coords[row[3]] + row[5:] for row in batch if row[3] in coords]
            conn.executemany("INSERT OR IGNORE INTO entities VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", complete)
            conn.commit()
            added += len(complete)
            if start + TITLES_PER_REQUEST < len(rows):
                time.sleep(pause_seconds)
        return len(rows), added
    finally:
        conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Fill in missing landmark coordinates from English Wikipedia.")
    parser.add_argument("--db", type=Path, required=True, help="SQLite database from ingest_wikidata.py")
    parser.add_argument("--min-sitelinks", type=int, default=3, help="Skip places in fewer Wikipedias (default: 3)")
    args = parser.parse_args()
    looked_up, added = fill_coordinates(args.db, args.min_sitelinks)
    print(f"Looked up {looked_up:,} landmarks without coordinates, added {added:,}")


if __name__ == "__main__":
    main()
