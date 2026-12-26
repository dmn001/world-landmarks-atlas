"""Draw Monaco, San Marino and Vatican City with better outlines than those of Natural Earth, which has a dozen points for each.

The outlines are in data/small-outlines.geojson. They come from "Global LSIB Polygons Detailed" (2017, public domain): the
Large Scale International Boundaries of the US Department of State, with a coast by the National Geospatial-Intelligence
Agency, https://data.humdata.org/dataset/global-lsib-polygons-detailed, rounded to about a metre. This puts them into the
borders of the world, and fits France and Italy and their regions around them. Run it again after build_borders.py or
build_country_atlas.py, then build_borders.py --only-light. It can be run twice.

    python scripts/build_small_outlines.py [--dry-run]

Needs shapely.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from shapely import set_precision
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
AROUND = {"monaco": "france", "san-marino": "italy", "vatican": "italy"}
GAP_DEGREES = 0.0002  # the edges do not meet exactly, as they were rounded to some 11 metres
GRID_DEGREES = 0.00001  # about a metre; the rest of the borders has 0.0001
KM2 = 111.32 * 110.95


def polygons(geometry) -> list:
    return [part for part in getattr(geometry, "geoms", [geometry]) if part.geom_type == "Polygon"]


def fit(regions: dict, old, new) -> dict:
    """The regions around a country, cut back to its new outline. What it leaves free goes to the region that it borders most"""
    near = {slug: geometry for slug, geometry in regions.items() if geometry.intersects(old.union(new).buffer(0.001))}
    result = {slug: geometry.difference(new) for slug, geometry in near.items()}
    for part in polygons(old.difference(new).difference(unary_union(list(near.values())))):
        slug = max(near, key=lambda s: near[s].buffer(0.0002).intersection(part.boundary).length)
        others = unary_union([geometry for name, geometry in result.items() if name != slug] + [new])
        result[slug] = result[slug].union(part.buffer(GAP_DEGREES).difference(others))
    return {slug: set_precision(geometry, GRID_DEGREES) for slug, geometry in result.items() if not geometry.equals(regions[slug])}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    outlines = {f["properties"]["slug"]: shape(f["geometry"]) for f in json.loads((DATA_DIR / "small-outlines.geojson").read_text(encoding="utf-8"))["features"]}
    files = {atlas: json.loads((DATA_DIR / atlas / "borders.geojson").read_text(encoding="utf-8")) for atlas in ("world", "france", "italy")}
    shapes = {atlas: {f["properties"]["slug"]: shape(f["geometry"]).buffer(0) for f in doc["features"]} for atlas, doc in files.items()}
    changed = {atlas: {} for atlas in files}
    for slug, new in outlines.items():
        old = shapes["world"][slug]
        if old.equals(new):
            print(f"{slug}: has this outline already")
            continue
        country = AROUND[slug]
        for atlas, regions in (("world", {country: shapes["world"][country]}), (country, shapes[country])):
            fitted = fit(regions, old, new)
            shapes[atlas] |= fitted
            changed[atlas] |= fitted
            print(f"{slug}: {atlas}:", ", ".join(f"{name} {(fitted[name].area - regions[name].area) * KM2 * 0.73:+.1f} km2" for name in fitted) or "nothing around it changes")
        shapes["world"][slug] = changed["world"][slug] = new
    if args.dry_run:
        print("Dry run: nothing written")
        return
    for atlas, doc in files.items():
        for feature in doc["features"]:
            if feature["properties"]["slug"] in changed[atlas]:
                geometry = changed[atlas][feature["properties"]["slug"]]
                feature["geometry"] = {"type": "MultiPolygon", "coordinates": json.loads(json.dumps([mapping(part)["coordinates"] for part in polygons(geometry)]))}
        if changed[atlas]:
            (DATA_DIR / atlas / "borders.geojson").write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
