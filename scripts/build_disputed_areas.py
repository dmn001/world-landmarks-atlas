"""Draw disputed areas by one rule: the position of the United Nations and most countries.

Natural Earth draws who controls the land. So Crimea was in Russia, and the Golan Heights and East Jerusalem in Israel. The
areas in data/disputed-areas.geojson each go from one country to another: Crimea to Ukraine, the Golan Heights to Syria,
and the land on either side of the armistice line of 1949 to Palestine or Israel. The lines are those of Natural Earth and
of "Global LSIB Polygons Detailed" (see build_small_outlines.py). Crimea also leaves the atlas of Russia.
The places in these areas are in data/country-fixes.json.

    python scripts/build_disputed_areas.py [--dry-run]

Run it after apply_country_fixes.py, and again after build_borders.py or build_country_atlas.py, then build_borders.py
--only-light. It can be run twice. Needs shapely.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from shapely import set_precision
from shapely.geometry import mapping, shape

sys.path.insert(0, str(Path(__file__).resolve().parent))

from apply_country_fixes import moved, put  # noqa: E402
from build_city_states import Atlas  # noqa: E402
from build_small_outlines import KM2, polygons  # noqa: E402
from build_ocean_countries import DATA_DIR  # noqa: E402

GAP_DEGREES = 0.0003  # the two sources do not meet exactly
LEAVES = ("russia", "crimea-disputed", "krasnodar-krai")  # atlas, region, and where places that stay in the atlas go


def leave_atlas(dry_run: bool) -> None:
    """Take a region out of the atlas of a country"""
    slug, region, next_to = LEAVES
    atlas = Atlas(slug)
    if all(entry["slug"] != region for entry in atlas.index["regions"]):
        print(f"{region} is not in the atlas of {slug}")
        return
    world = Atlas("world")
    home = {place["wikipediaUrl"] for place in world.region(slug)["landmarks"]} | {row["wikipediaUrl"] for row in world.extras if row["regionSlug"] == slug}
    rest = [place for place in atlas.take(region, lambda place: True) if place["wikipediaUrl"] in home]
    for place in rest:
        put(atlas, moved(place, next_to, atlas.region(next_to), place["condition"]), False)
    print(f"{region} leaves the atlas of {slug}; {len(rest)} places go to {next_to}: {', '.join(place['name'] for place in rest)}")
    if dry_run:
        return
    atlas.regions.pop(region)
    atlas.index["regions"] = [entry for entry in atlas.index["regions"] if entry["slug"] != region]
    atlas.write()
    path = DATA_DIR / slug / "borders.geojson"
    borders = json.loads(path.read_text(encoding="utf-8"))
    borders["features"] = [f for f in borders["features"] if f["properties"]["slug"] != region]
    path.write_text(json.dumps(borders, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA_DIR / slug / "regions" / f"{region}.json").unlink()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    path = DATA_DIR / "world" / "borders.geojson"
    borders = json.loads(path.read_text(encoding="utf-8"))
    shapes = {f["properties"]["slug"]: shape(f["geometry"]).buffer(0) for f in borders["features"]}
    changed = set()
    for feature in json.loads((DATA_DIR / "disputed-areas.geojson").read_text(encoding="utf-8"))["features"]:
        about, area = feature["properties"], shape(feature["geometry"])
        old, new = about["from"], about["to"]
        if shapes[old].intersection(area).area < area.area / 100:
            print(f"{about['name']}: already in {new}")
            continue
        near = area.buffer(GAP_DEGREES)
        shapes[old] = shapes[old].difference(area)
        others = [geometry for slug, geometry in shapes.items() if slug != new and geometry.intersects(near)]
        for geometry in others:
            near = near.difference(geometry)
        shapes[new] = shapes[new].union(near)
        changed |= {old, new}
        print(f"{about['name']}: from {old} to {new}, {area.area * KM2:.0f} km2")
    if changed and not args.dry_run:
        for feature in borders["features"]:
            if feature["properties"]["slug"] in changed:
                whole = set_precision(shapes[feature["properties"]["slug"]], 0.0001)
                parts = [part for part in polygons(whole) if part.area * KM2 > 0.01]
                feature["geometry"] = {"type": "MultiPolygon", "coordinates": json.loads(json.dumps([mapping(part)["coordinates"] for part in parts]))}
        path.write_text(json.dumps(borders, separators=(",", ":")), encoding="utf-8")
    leave_atlas(args.dry_run)
    if args.dry_run:
        print("Dry run: nothing written")


if __name__ == "__main__":
    main()
