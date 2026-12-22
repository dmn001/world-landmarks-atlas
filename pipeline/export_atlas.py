"""Export curated landmarks from the offline SQLite store into the atlas `data/` layout
and print a concise before-vs-after diff report.

Uses the existing GeoJSON border polygons in `data/{world,us,uk}/` so every curated
landmark is placed in the exact country, US state, or UK county without any hardcoded
local paths.
"""

from __future__ import annotations

import argparse
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

from .config import DEFAULT_DEDUP_METERS, EXTRAS_DEDUP_METERS
from .curate import CuratedLandmark, curate_from_db, find_excluded_settlements
from .naming import other_names, place_name, place_text, summary, tidy_condition


def point_in_ring(x: float, y: float, ring: list[list[float]]) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def point_in_geom(lng: float, lat: float, geom: dict) -> bool:
    gtype = geom["type"]
    coords = geom["coordinates"]
    if gtype == "Polygon":
        if not point_in_ring(lng, lat, coords[0]):
            return False
        return not any(point_in_ring(lng, lat, hole) for hole in coords[1:])
    if gtype == "MultiPolygon":
        for poly in coords:
            if point_in_ring(lng, lat, poly[0]):
                if not any(point_in_ring(lng, lat, hole) for hole in poly[1:]):
                    return True
    return False


def min_dist_to_geom(lng: float, lat: float, geom: dict) -> float:
    gtype = geom["type"]
    coords = geom["coordinates"]
    rings = [coords[0]] if gtype == "Polygon" else [p[0] for p in coords]
    best = 1e9
    for ring in rings:
        step = max(1, len(ring) // 80)
        for pt in ring[::step]:
            d = math.hypot(lng - pt[0], lat - pt[1])
            if d < best:
                best = d
    return best


def geom_bbox(geom: dict) -> tuple[float, float, float, float]:
    gtype = geom["type"]
    coords = geom["coordinates"]
    rings = [coords[0]] if gtype == "Polygon" else [p[0] for p in coords]
    xs, ys = [], []
    for ring in rings:
        for pt in ring:
            xs.append(pt[0])
            ys.append(pt[1])
    return min(xs), min(ys), max(xs), max(ys)


def build_spatial_index(borders_path: Path) -> list[dict]:
    fc = json.loads(borders_path.read_text(encoding="utf-8"))
    entries = []
    for feat in fc["features"]:
        props = feat["properties"]
        geom = feat["geometry"]
        entries.append({
            "slug": props["slug"],
            "name": props["name"],
            "nation": props.get("nation", ""),
            "geom": geom,
            "bbox": geom_bbox(geom),
        })
    return entries


def find_region(lng: float, lat: float, spatial_index: list[dict], max_fallback_deg: float = 0.35) -> dict | None:
    for entry in spatial_index:
        x0, y0, x1, y1 = entry["bbox"]
        if x0 <= lng <= x1 and y0 <= lat <= y1 and point_in_geom(lng, lat, entry["geom"]):
            return entry
    best_entry = None
    best_dist = max_fallback_deg
    for entry in spatial_index:
        x0, y0, x1, y1 = entry["bbox"]
        if x0 - max_fallback_deg <= lng <= x1 + max_fallback_deg and y0 - max_fallback_deg <= lat <= y1 + max_fallback_deg:
            d = min_dist_to_geom(lng, lat, entry["geom"])
            if d < best_dist:
                best_dist = d
                best_entry = entry
    return best_entry


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return s[:60] or "landmark"


def era_for_atlas(atlas: str, yr: int) -> str:
    if atlas == "uk":
        if yr <= 1000:
            return "ancient"
        if yr <= 1605:
            return "medieval"
        if yr <= 1836:
            return "georgian"
        if yr <= 1918:
            return "victorian"
        return "modern"
    if atlas == "us":
        if yr <= 1492:
            return "ancient"
        if yr <= 1800:
            return "colonial"
        if yr <= 1900:
            return "frontier"
        if yr <= 1959:
            return "industrial"
        return "modern"
    if yr <= 500:
        return "ancient"
    if yr <= 1500:
        return "medieval"
    if yr <= 1800:
        return "renaissance"
    if yr <= 1945:
        return "industrial"
    return "modern"


def to_atlas_entry(atlas: str, region_slug: str, region_name: str, nation: str, item: CuratedLandmark) -> dict:
    yr = item.built if item.built is not None else (1950 if item.category == "natural" else 1850)
    if item.built is not None:
        yr_disp = f"{abs(yr)} BC" if yr < 0 else str(yr)
    else:
        yr_disp = "Natural Icon" if item.category == "natural" else "Historic"
    desc = item.description.strip() or ("UNESCO World Heritage Site" if item.is_unesco else "Notable landmark")
    cond = desc[0].upper() + desc[1:]
    if item.is_unesco and "unesco" not in cond.lower() and "world heritage" not in cond.lower():
        cond = f"UNESCO World Heritage Site · {cond}"
    name = place_name(item.name, item.wikipedia_url)
    aliases = other_names(name, item.wikipedia_url)
    return {
        "id": f"{region_slug}-{slugify(item.name)}",
        "name": name,
        **({"aliases": aliases} if aliases else {}),
        "built": yr,
        "yearDisplay": yr_disp,
        "ruinedYear": item.demolished,
        "status": item.status,
        "category": item.category,
        "themes": item.themes,
        "era": era_for_atlas(atlas, yr),
        "lat": item.lat,
        "lng": item.lng,
        "location": f"{region_name}, {nation}".strip(", "),
        "condition": tidy_condition(cond),
        "summary": summary(name, place_text(cond, region_name, atlas)),
        "wikipediaUrl": item.wikipedia_url,
        "notability": int(round(item.score)),
    }


# Fields of an extra place, in the order they are stored in extras.json
EXTRA_FIELDS = [
    "id", "name", "built", "yearDisplay", "ruinedYear", "status", "category", "era",
    "lat", "lng", "condition", "wikipediaUrl", "notability", "regionSlug", "themes", "aliases",
]


def write_extras(path: Path, extras: list[dict]) -> None:
    """Store extra places as compact arrays, one per line. `location` and `summary` (from the name and
    the condition, which here includes the region) are rebuilt by the app."""
    rows = sorted(extras, key=lambda x: (x["regionSlug"], x["id"]))
    lines = ",\n".join(json.dumps([r[f] for f in EXTRA_FIELDS], ensure_ascii=False, separators=(",", ":")) for r in rows)
    path.write_text(f'{{"fields":{json.dumps(EXTRA_FIELDS)},\n"places":[\n{lines}\n]}}\n', encoding="utf-8")


def bucket_by_region(
    all_items: list[CuratedLandmark], atlas: str, spatial: list[dict], known_slugs: set[str]
) -> dict[str, list[CuratedLandmark]]:
    bucketed: dict[str, list[CuratedLandmark]] = defaultdict(list)
    offshore: list[CuratedLandmark] = []
    slugs_by_country: dict[str, Counter] = defaultdict(Counter)
    for it in all_items:
        if atlas == "uk" and not (49.8 <= it.lat <= 61.0 and -8.8 <= it.lng <= 2.0):
            continue
        reg = find_region(it.lng, it.lat, spatial)
        if reg and reg["slug"] in known_slugs:
            bucketed[reg["slug"]].append(it)
            slugs_by_country[it.country_qid][reg["slug"]] += 1
        elif reg is None:
            offshore.append(it)

    # Reefs and remote islands (Great Barrier Reef, Easter Island) lie outside every border polygon.
    # Place them in the region that holds most of their country's other landmarks.
    if atlas == "world":
        for it in offshore:
            if slugs_by_country[it.country_qid]:
                bucketed[slugs_by_country[it.country_qid].most_common(1)[0][0]].append(it)
    return bucketed


def export_atlas(
    db_path: Path,
    data_dir: Path,
    atlas: str,
    mode: str = "travel",
    top_n_per_region: int = 25,
    dedup_meters: float = DEFAULT_DEDUP_METERS,
    dry_run: bool = False,
    keep_existing: bool = False,
    allow_partial: bool = False,
    always_include_score: float | None = None,
    extras_min_score: float | None = None,
) -> dict:
    """Write curated landmarks into `data/<atlas>`.

    By default each region is replaced by the new top N. With `keep_existing`, entries already in
    the region files are kept unchanged and only top-N landmarks that are missing get added, so a
    region can exceed `top_n_per_region`. The one exception is ordinary towns, which are dropped.

    Landmarks scoring at least `always_include_score` are exported whatever their rank, so a fixed
    cap cannot cut famous places from crowded regions.

    With `extras_min_score`, places below the cap that reach this score go to `extras.json`; the app
    loads them only for the area on screen once the map is zoomed in.
    """
    borders_path = data_dir / "uk" / "uk_borders.geojson" if atlas == "uk" else data_dir / atlas / "borders.geojson"
    reg_dir = data_dir / "uk" / "counties" if atlas == "uk" else data_dir / atlas / "regions"
    idx_path = data_dir / "uk" / "counties_index.json" if atlas == "uk" else data_dir / atlas / "regions_index.json"

    country_filter = {"Q145"} if atlas == "uk" else ({"Q30"} if atlas == "us" else None)
    # Pull generously per country before spatial bucketing into states/counties
    no_cap = atlas in ("uk", "us") or always_include_score is not None or extras_min_score is not None
    per_country_cap = 0 if no_cap else top_n_per_region
    curate_options = {
        "db_path": db_path,
        "mode": mode,
        "top_n_per_country": per_country_cap,
        "min_sitelinks": 2 if atlas in ("uk", "us") else 3,
        "country_filter": country_filter,
        "allow_partial": allow_partial,
    }
    ranked = curate_from_db(dedup_meters=dedup_meters, **curate_options)
    excluded_urls = find_excluded_settlements(db_path) if keep_existing else set()
    all_items = [it for items in ranked.values() for it in items]
    spatial = build_spatial_index(borders_path)
    docs = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in reg_dir.glob("*.json")}

    before_total = sum(len(d.get("landmarks", [])) for d in docs.values())
    before_covered = sum(1 for d in docs.values() if len(d.get("landmarks", [])) > 0)
    before_names = {
        lm["name"].lower()
        for d in docs.values()
        for lm in d.get("landmarks", [])
    }

    bucketed = bucket_by_region(all_items, atlas, spatial, set(docs))
    extra_candidates: dict[str, list[CuratedLandmark]] = {}
    if extras_min_score is not None:
        near = curate_from_db(dedup_meters=min(dedup_meters, EXTRAS_DEDUP_METERS), **curate_options)
        near_items = [it for items in near.values() for it in items if it.score >= extras_min_score]
        extra_candidates = bucket_by_region(near_items, atlas, spatial, set(docs))

    after_total = 0
    after_covered = 0
    after_names: set[str] = set()
    added: list[dict] = []
    removed: list[dict] = []
    extras: list[dict] = []

    for slug, doc in docs.items():
        items = sorted(bucketed.get(slug, []), key=lambda x: (-x.score, -x.sitelinks, x.name))
        if top_n_per_region > 0:
            items = [
                it
                for rank, it in enumerate(items)
                if rank < top_n_per_region or (always_include_score is not None and it.score >= always_include_score)
            ]
        previous = doc.get("landmarks", [])
        new_landmarks = []
        if keep_existing:
            new_landmarks = [lm for lm in previous if lm.get("wikipediaUrl") not in excluded_urls]
        used_ids: set[str] = {lm["id"] for lm in new_landmarks}
        kept_keys = {lm["name"].lower() for lm in new_landmarks} | {lm.get("wikipediaUrl") for lm in new_landmarks}
        for it in items:
            if keep_existing and (it.name.lower() in kept_keys or it.wikipedia_url in kept_keys):
                continue
            entry = to_atlas_entry(atlas, slug, doc["name"], doc.get("nation", ""), it)
            if entry["id"] in used_ids:
                entry["id"] = f"{entry['id']}-{it.qid.lower()}"
            used_ids.add(entry["id"])
            new_landmarks.append(entry)

        if extras_min_score is not None:
            shown = {lm.get("wikipediaUrl") or lm["name"].lower() for lm in new_landmarks}
            for it in sorted(extra_candidates.get(slug, []), key=lambda x: (-x.score, -x.sitelinks, x.name)):
                if it.score < extras_min_score or (it.wikipedia_url or it.name.lower()) in shown:
                    continue
                entry = to_atlas_entry(atlas, slug, doc["name"], doc.get("nation", ""), it)
                if entry["id"] in used_ids:
                    entry["id"] = f"{entry['id']}-{it.qid.lower()}"
                used_ids.add(entry["id"])
                condition = place_text(entry["condition"], doc["name"], atlas)
                extras.append({"aliases": "", **entry, "condition": condition, "regionSlug": slug})

        def key(lm: dict) -> str:
            return lm.get("wikipediaUrl") or lm["name"].lower()

        old_keys, new_keys = {key(lm) for lm in previous}, {key(lm) for lm in new_landmarks}
        for group, source, other in ((added, new_landmarks, old_keys), (removed, previous, new_keys)):
            group.extend(
                {"region": doc["name"], "name": lm["name"], "notability": lm["notability"]}
                for lm in source
                if key(lm) not in other
            )
        after_names.update(lm["name"].lower() for lm in new_landmarks)
        new_landmarks.sort(key=lambda x: (x["built"], x["name"]))
        after_total += len(new_landmarks)
        if new_landmarks:
            after_covered += 1

        if not dry_run:
            doc["landmarks"] = new_landmarks
            doc["tagline"] = f"{doc.get('nation', '')} · {len(new_landmarks):,} Notable Landmarks".strip(" ·")
            (reg_dir / f"{slug}.json").write_text(
                json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
            )

    if not dry_run:
        idx_data = json.loads(idx_path.read_text(encoding="utf-8"))
        key = "counties" if atlas == "uk" else "regions"
        by_slug = {item["slug"]: item for item in idx_data[key]}
        for slug, doc in docs.items():
            cnt = len(doc["landmarks"])
            if cnt > 0 or atlas == "uk":
                if slug in by_slug:
                    by_slug[slug]["count"] = cnt
                    if "tagline" in by_slug[slug]:
                        by_slug[slug]["tagline"] = doc["tagline"]
                else:
                    by_slug[slug] = {
                        "slug": slug,
                        "name": doc["name"],
                        "nation": doc.get("nation", ""),
                        "tagline": doc["tagline"],
                        "count": cnt,
                    }
        idx_data[key] = sorted(by_slug.values(), key=lambda x: x["name"])
        idx_path.write_text(json.dumps(idx_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    if extras_min_score is not None and not dry_run:
        write_extras(reg_dir.parent / "extras.json", extras)

    return {
        "atlas": atlas,
        "mode": mode,
        "extras_total": len(extras),
        "before_total": before_total,
        "after_total": after_total,
        "before_covered": before_covered,
        "after_covered": after_covered,
        "total_regions": len(docs),
        "new_unique_names": len(after_names - before_names),
        "removed_unique_names": len(before_names - after_names),
        "added": sorted(added, key=lambda x: (-x["notability"], x["name"])),
        "removed": sorted(removed, key=lambda x: (-x["notability"], x["name"])),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Export curated SQLite landmarks into atlas data/ JSONs with diff.")
    parser.add_argument("--db", type=Path, required=True, help="Path to landmarks.sqlite")
    parser.add_argument("--data-dir", type=Path, default=Path("data"), help="Atlas data/ directory")
    parser.add_argument("--atlases", nargs="+", default=["world", "us", "uk"], choices=["world", "us", "uk"])
    parser.add_argument("--mode", choices=["travel", "historical"], default="travel")
    parser.add_argument("--top-world", type=int, default=25)
    parser.add_argument("--top-us", type=int, default=35)
    parser.add_argument("--top-uk", type=int, default=40)
    parser.add_argument("--dedup-meters", type=float, default=DEFAULT_DEDUP_METERS)
    parser.add_argument("--dry-run", action="store_true", help="Compute diff report without modifying files")
    parser.add_argument("--keep-existing", action="store_true", help="Keep current entries and only add missing ones")
    for name in ("world", "us", "uk"):
        parser.add_argument(
            f"--always-{name}", type=float, help=f"Also export every {name} landmark with at least this score"
        )
    parser.add_argument(
        "--extras-min-score", type=float, help="Write other places with at least this score to extras.json"
    )
    parser.add_argument("--allow-partial", action="store_true", help="Export even if the ingest did not finish")
    parser.add_argument("--report", type=Path, help="Write the full added/removed lists to this JSON file")
    args = parser.parse_args()

    caps = {"world": args.top_world, "us": args.top_us, "uk": args.top_uk}
    always = {"world": args.always_world, "us": args.always_us, "uk": args.always_uk}
    reports = []
    for atlas in args.atlases:
        report = export_atlas(
            db_path=args.db,
            data_dir=args.data_dir,
            atlas=atlas,
            mode=args.mode,
            top_n_per_region=caps[atlas],
            dedup_meters=args.dedup_meters,
            dry_run=args.dry_run,
            keep_existing=args.keep_existing,
            allow_partial=args.allow_partial,
            always_include_score=always[atlas],
            extras_min_score=args.extras_min_score,
        )
        reports.append(report)
        shown = {k: v[:15] if k in ("added", "removed") else v for k, v in report.items()}
        shown["added_count"], shown["removed_count"] = len(report["added"]), len(report["removed"])
        print(json.dumps(shown, indent=2, ensure_ascii=False))
    if args.report:
        args.report.write_text(json.dumps(reports, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
