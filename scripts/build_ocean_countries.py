"""Add the countries that Natural Earth files under the open ocean to the world atlas: Maldives, Mauritius, Seychelles.

build_atlas_data.py used to keep only countries on one of six continents, which left these three out. This writes
their files in data/world/regions, and adds them to the index and the borders. Other countries stay as they are. Run
build_borders.py --only-light and build_photos.py afterwards.

    python scripts/build_ocean_countries.py --db ./landmarks.sqlite [--source-dir folder-with-the-downloaded-borders]

The database is the one described in pipeline/README.md. It is only read. Needs shapely.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from build_atlas_data import OCEAN_COUNTRIES, geom_bbox_and_camera, slugify  # noqa: E402
from build_borders import COUNTRIES_FILE, DATA_DIR, read_features, round_geometry  # noqa: E402
from pipeline.curate import curate_from_db  # noqa: E402
from pipeline.export_atlas import to_atlas_entry  # noqa: E402

WORLD = DATA_DIR / "world"
QIDS = {"Maldives": "Q826", "Mauritius": "Q1027", "Seychelles": "Q1042"}
OFFSHORE_DEGREES = 0.3  # reefs and bridges lie outside the outline; the Chagos Islands lie much further off
MIN_SITELINKS = 3  # as in export_atlas.py


def read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def write(path: Path, doc: dict) -> None:
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")


def write_borders(properties: dict, outline: dict) -> None:
    """Add an outline to the borders of the world, or replace it"""
    path = WORLD / "borders.geojson"
    borders = read(path)
    borders["features"] = [f for f in borders["features"] if f["properties"]["slug"] != properties["slug"]]
    borders["features"].append({"type": "Feature", "properties": properties, "geometry": outline})
    path.write_text(json.dumps(borders, separators=(",", ":")), encoding="utf-8")


def main() -> None:
    from shapely.geometry import Point, shape

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db", type=Path, required=True, help="SQLite store with the landmarks and page views")
    parser.add_argument("--source-dir", type=Path, help="Read the borders from here instead of downloading them")
    parser.add_argument("--allow-partial", action="store_true", help="Also read a database without an ingest status")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    # Everything is read before anything is written
    outlines = {f["properties"]["NAME"]: f["geometry"] for f in read_features(args.source_dir, COUNTRIES_FILE)}
    found = curate_from_db(
        args.db, top_n_per_country=0, min_sitelinks=MIN_SITELINKS, country_filter=set(QIDS.values()), allow_partial=args.allow_partial
    )
    eras = read(WORLD / "regions" / "sri-lanka.json")["eras"]
    index, borders = read(WORLD / "regions_index.json"), read(WORLD / "borders.geojson")
    for name, continent in OCEAN_COUNTRIES.items():
        slug, outline = slugify(name), round_geometry(outlines[name])
        near = shape(outline).buffer(OFFSHORE_DEGREES)
        items = sorted(found.get(QIDS[name], []), key=lambda x: (-x.score, -x.sitelinks, x.name))
        far = [it.name for it in items if not near.contains(Point(it.lng, it.lat))]
        landmarks = [to_atlas_entry("world", slug, name, continent, it) for it in items if it.name not in far]
        print(f"{name}: {len(landmarks)} places; too far off:", ", ".join(far) or "none")
        print("   ", "; ".join(place["name"] for place in landmarks))
        bbox, camera = geom_bbox_and_camera(outline, is_world=True)
        print("   ", bbox, camera)
        tagline = f"{continent} · {len(landmarks)} Notable Landmarks"
        entry = {"slug": slug, "name": name, "nation": continent, "tagline": tagline, "count": len(landmarks)}
        index["regions"] = sorted([r for r in index["regions"] if r["slug"] != slug] + [entry], key=lambda r: r["name"])
        borders["features"] = [f for f in borders["features"] if f["properties"]["slug"] != slug]
        borders["features"].append({
            "type": "Feature",
            "properties": {"slug": slug, "name": name, "nation": continent, "count": len(landmarks)},
            "geometry": outline,
        })
        if not args.dry_run:
            write(WORLD / "regions" / f"{slug}.json", {
                "slug": slug, "name": name, "nation": continent, "tagline": tagline,
                "description": f"Explore {len(landmarks)} landmarks in {name} ({continent}) in 3D.",
                "bbox": bbox, "camera": camera, "eras": eras, "landmarks": landmarks,
            })
    if args.dry_run:
        print("Dry run: nothing written")
        return
    write(WORLD / "regions_index.json", index)
    (WORLD / "borders.geojson").write_text(json.dumps(borders, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
