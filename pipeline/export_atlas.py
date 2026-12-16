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
from collections import defaultdict
from pathlib import Path

from .config import DEFAULT_DEDUP_METERS
from .curate import CuratedLandmark, curate_from_db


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
    summary = f"{item.name} — {cond} in {region_name}."
    return {
        "id": f"{region_slug}-{slugify(item.name)}",
        "name": item.name,
        "built": yr,
        "yearDisplay": yr_disp,
        "ruinedYear": item.demolished,
        "status": item.status,
        "category": item.category,
        "era": era_for_atlas(atlas, yr),
        "lat": item.lat,
        "lng": item.lng,
        "location": f"{region_name}, {nation}".strip(", "),
        "condition": cond,
        "summary": summary,
        "wikipediaUrl": item.wikipedia_url,
        "notability": int(round(item.score)),
    }


def export_atlas(
    db_path: Path,
    data_dir: Path,
    atlas: str,
    mode: str = "travel",
    top_n_per_region: int = 25,
    dedup_meters: float = DEFAULT_DEDUP_METERS,
    dry_run: bool = False,
) -> dict:
    borders_path = data_dir / "uk" / "uk_borders.geojson" if atlas == "uk" else data_dir / atlas / "borders.geojson"
    reg_dir = data_dir / "uk" / "counties" if atlas == "uk" else data_dir / atlas / "regions"
    idx_path = data_dir / "uk" / "counties_index.json" if atlas == "uk" else data_dir / atlas / "regions_index.json"

    country_filter = {"Q145"} if atlas == "uk" else ({"Q30"} if atlas == "us" else None)
    # Pull generously per country before spatial bucketing into states/counties
    per_country_cap = 0 if atlas in ("uk", "us") else top_n_per_region
    ranked = curate_from_db(
        db_path=db_path,
        mode=mode,
        top_n_per_country=per_country_cap,
        dedup_meters=dedup_meters,
        min_sitelinks=2 if atlas in ("uk", "us") else 3,
        country_filter=country_filter,
    )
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

    bucketed: dict[str, list[CuratedLandmark]] = defaultdict(list)
    for it in all_items:
        if atlas == "uk" and not (49.8 <= it.lat <= 61.0 and -8.8 <= it.lng <= 2.0):
            continue
        reg = find_region(it.lng, it.lat, spatial)
        if reg and reg["slug"] in docs:
            bucketed[reg["slug"]].append(it)

    after_total = 0
    after_covered = 0
    after_names: set[str] = set()
    sample_added: list[str] = []

    for slug, doc in docs.items():
        items = sorted(bucketed.get(slug, []), key=lambda x: (-x.score, -x.sitelinks, x.name))
        if top_n_per_region > 0:
            items = items[:top_n_per_region]
        new_landmarks = []
        used_ids: set[str] = set()
        for it in items:
            entry = to_atlas_entry(atlas, slug, doc["name"], doc.get("nation", ""), it)
            if entry["id"] in used_ids:
                entry["id"] = f"{entry['id']}-{it.qid.lower()}"
            used_ids.add(entry["id"])
            new_landmarks.append(entry)
            after_names.add(entry["name"].lower())
            if entry["name"].lower() not in before_names and len(sample_added) < 15:
                sample_added.append(f"{entry['name']} ({doc['name']})")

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

    return {
        "atlas": atlas,
        "mode": mode,
        "before_total": before_total,
        "after_total": after_total,
        "before_covered": before_covered,
        "after_covered": after_covered,
        "total_regions": len(docs),
        "new_unique_names": len(after_names - before_names),
        "removed_unique_names": len(before_names - after_names),
        "sample_added": sample_added,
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
    args = parser.parse_args()

    caps = {"world": args.top_world, "us": args.top_us, "uk": args.top_uk}
    for atlas in args.atlases:
        report = export_atlas(
            db_path=args.db,
            data_dir=args.data_dir,
            atlas=atlas,
            mode=args.mode,
            top_n_per_region=caps[atlas],
            dedup_meters=args.dedup_meters,
            dry_run=args.dry_run,
        )
        print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
