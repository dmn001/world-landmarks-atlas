"""Rapidly iterate on category mapping, heritage boosts, ~150m spatial dedup, and per-country Top N rankings.

Reads purely from the local SQLite store created by `ingest_wikidata.py` (and optional `join_pageviews.py`).
Supports two modes:
  - `travel`:     Visitable discovery mode — filters out non-ruin demolished items (P576),
                  weights pageviews + heritage + sitelinks.
  - `historical`: Educational atlas mode — preserves demolished items with `ruinedYear` for the Time Machine,
                  weights sitelinks + heritage + historical depth.
"""

from __future__ import annotations

import argparse
import json
import math
import sqlite3
from collections import defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path

from .config import (
    ATTRACTION_QIDS,
    BROAD_TYPE_MATCHES,
    CATEGORY_PRIORITY,
    COORDINATE_FIXES,
    COUNTRY_FALLBACK,
    DEDUP_PROTECTED_SCORE,
    DEDUP_PROTECTED_SITELINKS,
    DEFAULT_DEDUP_METERS,
    DEFAULT_HERITAGE_BOOST,
    FAMOUS_ATTRACTION_SCORE,
    HERITAGE_BOOSTS,
    HISTORIC_BEFORE_YEAR,
    HISTORIC_QIDS,
    NEVER_ATTRACTION_QIDS,
    NOT_LANDMARK_QIDS,
    P31_CATEGORY_MAP,
    RUIN_OR_ARCHAEOLOGICAL_QIDS,
    SETTLEMENT_QIDS,
    STANDING_DESPITE_P576,
    VISITABLE_REMAINS_QIDS,
    WEAK_SETTLEMENT_MATCHES,
)
from .ingest_wikidata import get_ingest_status

EARTH_RADIUS_M = 6_371_000.0


@dataclass
class CuratedLandmark:
    qid: str
    name: str
    description: str
    enwiki_title: str
    wikipedia_url: str
    country_qid: str
    lat: float
    lng: float
    category: str
    built: int | None
    demolished: int | None
    status: str
    is_ruin: bool
    is_unesco: bool
    sitelinks: int
    pageviews: int
    heritage_boost: float
    score: float
    themes: list[str]
    rank_in_country: int = 0
    merged_qids: list[str] | None = None


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * EARTH_RADIUS_M * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def map_category(p31_qids: list[str], p1435_qids: list[str]) -> str | None:
    matched = {P31_CATEGORY_MAP[q] for q in p31_qids if q in P31_CATEGORY_MAP}
    for cat in CATEGORY_PRIORITY:
        if cat in matched:
            return cat
    if "Q9259" in p1435_qids:
        return "ancient"
    return None


def is_ordinary_settlement(p31_qids: list[str], p1435_qids: list[str]) -> bool:
    """True for non-UNESCO towns whose only landmark evidence is a weak type such as "fortress"."""
    if "Q9259" in p1435_qids or not SETTLEMENT_QIDS & set(p31_qids):
        return False
    return {q for q in p31_qids if q in P31_CATEGORY_MAP} <= WEAK_SETTLEMENT_MATCHES


def is_institution_or_transport(p31_qids: list[str], p1435_qids: list[str]) -> bool:
    """True for universities, airports, towns and so on whose only landmark evidence is a broad type."""
    if "Q9259" in p1435_qids or not NOT_LANDMARK_QIDS & set(p31_qids):
        return False
    return {q for q in p31_qids if q in P31_CATEGORY_MAP} <= BROAD_TYPE_MATCHES


def is_intact_building(p31_qids: list[str], description: str) -> bool:
    """A castle, palace or religious building whose only sign of ruin is also being an archaeological site."""
    types = set(p31_qids)
    if types & RUIN_OR_ARCHAEOLOGICAL_QIDS != {"Q839954"} or "ruin" in description.lower():
        return False
    return any(P31_CATEGORY_MAP.get(q) in ("castle", "estate") for q in types)


def themes_for(
    category: str, p31_qids: list[str], p1435_qids: list[str], built: int | None, is_ruin: bool, score: float
) -> list[str]:
    """Which of the app's Historic / Attractions / Nature buttons a place belongs to: several, or none."""
    types = set(p31_qids)
    natural_types = {q for q in types if P31_CATEGORY_MAP.get(q) == "natural"} - ATTRACTION_QIDS
    man_made = category != "natural"

    old = built is not None and built < HISTORIC_BEFORE_YEAR
    historic = (
        category in ("ancient", "castle")
        or is_ruin
        or bool(types & HISTORIC_QIDS)
        or (man_made and (old or bool(p1435_qids)))
        or (category == "estate" and built is None)
    )
    attraction = not types & NEVER_ATTRACTION_QIDS and (
        bool(types & ATTRACTION_QIDS) or (man_made and score >= FAMOUS_ATTRACTION_SCORE)
    )
    flags = {"historic": historic, "attraction": attraction, "nature": bool(natural_types)}
    return [theme for theme, matches in flags.items() if matches]


def wikipedia_url(enwiki_title: str) -> str:
    return f"https://en.wikipedia.org/wiki/{enwiki_title.replace(' ', '_')}" if enwiki_title else ""


def find_excluded_settlements(db_path: Path) -> set[str]:
    """Wikipedia URLs of every town that `is_ordinary_settlement` rules out."""
    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute("SELECT enwiki_title, p31_qids, p1435_qids FROM entities WHERE enwiki_title != ''")
        return {
            wikipedia_url(title)
            for title, p31, p1435 in rows
            if is_ordinary_settlement([q for q in p31.split(",") if q], [q for q in p1435.split(",") if q])
        }
    finally:
        conn.close()


def compute_heritage_boost(p1435_qids: list[str]) -> float:
    if not p1435_qids:
        return 0.0
    best = 0.0
    for q in p1435_qids:
        best = max(best, HERITAGE_BOOSTS.get(q, DEFAULT_HERITAGE_BOOST))
    return best


def score_landmark(
    sitelinks: int,
    pageviews: int,
    heritage_boost: float,
    inception_year: int | None,
    mode: str,
) -> float:
    pv_term = math.log10(pageviews + 1) * (10.0 if mode == "travel" else 4.0)
    age_bonus = 0.0
    if mode == "historical" and inception_year is not None:
        if inception_year <= 500:
            age_bonus = 8.0
        elif inception_year <= 1500:
            age_bonus = 5.0
        elif inception_year <= 1800:
            age_bonus = 2.5
    sitelink_weight = 1.0 if mode == "travel" else 1.25
    return round(sitelinks * sitelink_weight + heritage_boost + pv_term + age_bonus, 3)


def deduplicate_nearby(
    candidates: list[CuratedLandmark],
    radius_meters: float = DEFAULT_DEDUP_METERS,
) -> list[CuratedLandmark]:
    """Greedy spatial clustering: highest-scoring landmark absorbs nearby sub-entities within `radius_meters`.

    Landmarks reaching `DEDUP_PROTECTED_SITELINKS` or `DEDUP_PROTECTED_SCORE` are never absorbed.
    """
    if radius_meters <= 0:
        return candidates

    # Grid cell size in degrees (~radius_meters at equator; check 3x3 neighbor cells)
    cell_deg = max(radius_meters / 111_000.0, 1e-4)
    grid: dict[tuple[int, int], list[CuratedLandmark]] = defaultdict(list)
    kept: list[CuratedLandmark] = []

    ordered = sorted(candidates, key=lambda x: (-x.score, -x.sitelinks, x.name))
    for item in ordered:
        cx = int(math.floor(item.lat / cell_deg))
        cy = int(math.floor(item.lng / cell_deg))
        duplicate_of: CuratedLandmark | None = None

        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for existing in grid.get((cx + dx, cy + dy), ()):
                    if haversine_meters(item.lat, item.lng, existing.lat, existing.lng) <= radius_meters:
                        duplicate_of = existing
                        break
                if duplicate_of is not None:
                    break
            if duplicate_of is not None:
                break

        protected = item.sitelinks >= DEDUP_PROTECTED_SITELINKS or item.score >= DEDUP_PROTECTED_SCORE
        if duplicate_of is not None and not protected:
            if duplicate_of.merged_qids is None:
                duplicate_of.merged_qids = []
            duplicate_of.merged_qids.append(item.qid)
        else:
            kept.append(item)
            grid[(cx, cy)].append(item)

    return kept


def curate_from_db(
    db_path: Path,
    mode: str = "travel",
    top_n_per_country: int = 20,
    dedup_meters: float = DEFAULT_DEDUP_METERS,
    min_sitelinks: int = 2,
    country_filter: set[str] | None = None,
    allow_partial: bool = False,
) -> dict[str, list[CuratedLandmark]]:
    if mode not in ("travel", "historical"):
        raise ValueError(f"Unsupported mode: {mode!r} (expected 'travel' or 'historical')")

    conn = sqlite3.connect(str(db_path))
    try:
        status = get_ingest_status(conn)
        if status != "complete" and not allow_partial:
            raise RuntimeError(
                f"{db_path} is not a finished ingest (status: {status}); landmarks would be silently missing. "
                "Re-run pipeline.ingest_wikidata to the end, or pass --allow-partial."
            )
        rows = conn.execute(
            """
            SELECT e.qid, e.label, e.description, e.enwiki_title, e.sitelinks,
                   e.lat, e.lng, e.country_qid, e.inception_year, e.demolished_year,
                   e.is_ruin, e.p31_qids, e.p1435_qids, COALESCE(p.views, 0)
            FROM entities e
            LEFT JOIN pageviews p ON p.enwiki_title = e.enwiki_title
            WHERE e.sitelinks >= ?
            """,
            (min_sitelinks,),
        ).fetchall()
    finally:
        conn.close()

    by_country: dict[str, list[CuratedLandmark]] = defaultdict(list)

    for row in rows:
        (
            qid,
            label,
            desc,
            enwiki_title,
            sitelinks,
            lat,
            lng,
            country_qid,
            inception,
            demolished,
            is_ruin_int,
            p31_csv,
            p1435_csv,
            views,
        ) = row

        lat, lng = COORDINATE_FIXES.get(qid, (lat, lng))
        country_qid = country_qid or COUNTRY_FALLBACK.get(qid, "")
        if not country_qid:
            continue
        if country_filter and country_qid not in country_filter:
            continue

        p31_list = [q for q in p31_csv.split(",") if q]
        p1435_list = [q for q in p1435_csv.split(",") if q]
        category = map_category(p31_list, p1435_list)
        if category is None or is_ordinary_settlement(p31_list, p1435_list):
            continue
        if is_institution_or_transport(p31_list, p1435_list):
            continue

        if qid in STANDING_DESPITE_P576:
            demolished = None
        is_ruin = bool(is_ruin_int) or qid in VISITABLE_REMAINS_QIDS
        is_demolished = demolished is not None
        if not is_demolished and qid not in VISITABLE_REMAINS_QIDS and is_intact_building(p31_list, desc):
            is_ruin = False  # e.g. Tower of London

        # Travel / discovery mode filters out non-ruin demolished items (P576)
        if mode == "travel" and is_demolished and not is_ruin:
            continue

        if is_ruin or is_demolished:
            status = "ruined"
        else:
            status = "standing"

        heritage_boost = compute_heritage_boost(p1435_list)
        score = score_landmark(sitelinks, views, heritage_boost, inception, mode)
        wiki_url = wikipedia_url(enwiki_title)

        by_country[country_qid].append(
            CuratedLandmark(
                qid=qid,
                name=label,
                description=desc,
                enwiki_title=enwiki_title,
                wikipedia_url=wiki_url,
                country_qid=country_qid,
                lat=lat,
                lng=lng,
                category=category,
                built=inception,
                demolished=demolished,
                status=status,
                is_ruin=is_ruin,
                is_unesco="Q9259" in p1435_list,
                sitelinks=sitelinks,
                pageviews=views,
                heritage_boost=heritage_boost,
                score=score,
                themes=themes_for(category, p31_list, p1435_list, inception, is_ruin, score),
            )
        )

    ranked_by_country: dict[str, list[CuratedLandmark]] = {}
    for country_qid, items in sorted(by_country.items()):
        deduped = deduplicate_nearby(items, radius_meters=dedup_meters)
        top_items = deduped[:top_n_per_country] if top_n_per_country > 0 else deduped
        for idx, item in enumerate(top_items, start=1):
            item.rank_in_country = idx
        ranked_by_country[country_qid] = top_items

    return ranked_by_country


def write_parquet_if_available(records: list[dict], parquet_path: Path) -> None:
    try:
        import pyarrow as pa
        import pyarrow.parquet as pq
    except ImportError as exc:
        raise RuntimeError("Parquet export requires `pyarrow` (`pip install pyarrow`).") from exc

    parquet_path.parent.mkdir(parents=True, exist_ok=True)
    table = pa.Table.from_pylist(records)
    pq.write_table(table, str(parquet_path))


def main() -> None:
    parser = argparse.ArgumentParser(description="Curate and rank per-country landmarks from the offline SQLite store.")
    parser.add_argument("--db", type=Path, required=True, help="Path to SQLite database")
    parser.add_argument("--mode", choices=["travel", "historical"], default="travel", help="Ranking mode")
    parser.add_argument("--top-n", type=int, default=20, help="Top N landmarks per country (default: 20)")
    parser.add_argument("--dedup-meters", type=float, default=DEFAULT_DEDUP_METERS, help="Spatial dedup radius in meters")
    parser.add_argument("--min-sitelinks", type=int, default=2, help="Minimum sitelinks threshold")
    parser.add_argument("--countries", nargs="*", help="Optional list of Wikidata country QIDs (e.g. Q145 Q30)")
    parser.add_argument("--allow-partial", action="store_true", help="Curate even if the ingest did not finish")
    parser.add_argument("--out-json", type=Path, help="Output JSON file path")
    parser.add_argument("--out-parquet", type=Path, help="Optional Parquet output path (requires pyarrow)")
    args = parser.parse_args()

    country_filter = set(args.countries) if args.countries else None
    ranked = curate_from_db(
        db_path=args.db,
        mode=args.mode,
        top_n_per_country=args.top_n,
        dedup_meters=args.dedup_meters,
        min_sitelinks=args.min_sitelinks,
        country_filter=country_filter,
        allow_partial=args.allow_partial,
    )

    flat_records = [asdict(item) for items in ranked.values() for item in items]
    total_merged = sum(len(item.merged_qids or []) for items in ranked.values() for item in items)
    print(
        f"[{args.mode}] Curated {len(flat_records):,} landmarks across {len(ranked):,} countries "
        f"(deduped {total_merged:,} nearby sub-entities within {args.dedup_meters:.0f}m)."
    )

    if args.out_json:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "mode": args.mode,
            "topNPerCountry": args.top_n,
            "dedupMeters": args.dedup_meters,
            "countryCount": len(ranked),
            "totalLandmarks": len(flat_records),
            "countries": {k: [asdict(x) for x in v] for k, v in ranked.items()},
        }
        args.out_json.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Wrote JSON output to {args.out_json}")

    if args.out_parquet:
        write_parquet_if_available(flat_records, args.out_parquet)
        print(f"Wrote Parquet output to {args.out_parquet}")


if __name__ == "__main__":
    main()
