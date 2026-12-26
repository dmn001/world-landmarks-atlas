"""Draw small countries and territories with better outlines than those of Natural Earth, which has a dozen points for many.

The outlines are in data/small-outlines.geojson. They come from "Global LSIB Polygons Detailed" (2017, public domain): the
Large Scale International Boundaries of the US Department of State, with a coast by the National Geospatial-Intelligence
Agency, https://data.humdata.org/dataset/global-lsib-polygons-detailed. Each was compared with the old one on the map.
Not better, and so left as they are: Anguilla, American Samoa, British Virgin Islands, Curacao, Guernsey, Macao, Maldives,
Marshall Islands, Nauru, Norfolk Island, Pitcairn, Saint Barthelemy, Saint Pierre and Miquelon, Samoa, Seychelles, Tuvalu.

This puts them into the borders of the world, and fits the countries around them, and the regions of those countries. Run
it again after build_borders.py or build_country_atlas.py, then build_borders.py --only-light. It can be run twice.

    python scripts/build_small_outlines.py [--dry-run]
    python scripts/build_small_outlines.py --from-zip global_lsib_polygons_detailed.zip    make data/small-outlines.geojson again (104 MB)

Needs shapely.
"""

from __future__ import annotations

import argparse
import json
import re
import struct
import zipfile
from pathlib import Path

from shapely import set_precision
from shapely.geometry import Polygon, mapping, shape
from shapely.ops import unary_union

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
OUTLINES = DATA_DIR / "small-outlines.geojson"
NAMES = {  # our slug: how its name starts in the file
    "andorra": "Andorra", "antigua-and-barb": "Antigua", "aruba": "Aruba", "bahrain": "Bahrain", "barbados": "Barbados",
    "bermuda": "Bermuda", "cabo-verde": "Cabo Verde", "cayman-is": "Cayman", "comoros": "Comoros", "cook-is": "Cook",
    "dominica": "Dominica$", "faeroe-is": "Fa.?roe", "grenada": "Grenada", "guam": "Guam", "hong-kong": "Hong Kong",
    "isle-of-man": "Isle of Man", "jersey": "Jersey", "kiribati": "Kiribati", "liechtenstein": "Liechtenstein",
    "luxembourg": "Luxembourg", "malta": "Malta", "mauritius": "Mauritius", "micronesia": "Micronesia", "monaco": "Monaco",
    "montserrat": "Montserrat", "niue": "Niue", "palau": "Palau", "s-o-tom-and-principe": "S.o Tom", "saint-lucia": "St Lucia",
    "san-marino": "San Marino", "singapore": "Singapore", "sint-maarten": "Sint Maarten", "st-kitts-and-nevis": "St Kitts",
    "st-martin": "St Martin", "st-vin-and-gren": "St Vincent", "tonga": "Tonga", "turks-and-caicos-is": "Turks",
    "u-s-virgin-is": "U.?S.? Virgin|Virgin Is.*US", "vatican": "Vatican", "wallis-and-futuna-is": "Wallis",
}
FINE = {"monaco", "san-marino", "vatican"}  # to a metre; the others to 11, like the rest of the borders
SMOOTH_DEGREES = 0.00015  # some 15 metres
SMALLEST_KM2 = 0.02  # rocks
SAME_ISLAND_DEGREES = 0.03  # the old outline can be this far off, some 3 km
CLOSE_DEGREES = 0.005
GAP_DEGREES = 0.0002  # the edges do not meet exactly, as they were rounded to some 11 metres
KM2 = 111.32 * 110.95 * 0.8  # for messages only


def polygons(geometry) -> list:
    return [part for part in getattr(geometry, "geoms", [geometry]) if part.geom_type == "Polygon"]


def read_zip(path: Path) -> dict[str, object]:
    """The shapes in a zipped shapefile, by name. Rings that run clockwise are outlines, the others are holes"""
    with zipfile.ZipFile(path) as archive:
        table, shapes = (archive.read(next(n for n in archive.namelist() if n.lower().endswith(end))) for end in (".dbf", ".shp"))
    count, header, width = struct.unpack("<IHH", table[4:12])
    start, at = 1, 32
    while not table[at:at + 32].startswith(b"COUNTRY_NA"):
        start, at = start + table[at + 16], at + 32
    names = [table[header + i * width + start:header + i * width + start + table[at + 16]].decode("utf-8", "replace").strip() for i in range(count)]
    found, at = {}, 100
    for name in names:
        body, size = at + 8, struct.unpack(">I", shapes[at + 4:at + 8])[0] * 2
        parts, points = struct.unpack("<II", shapes[body + 36:body + 44])
        starts = [*struct.unpack(f"<{parts}I", shapes[body + 44:body + 44 + 4 * parts]), points]
        xy = struct.unpack(f"<{2 * points}d", shapes[body + 44 + 4 * parts:body + 44 + 4 * parts + 16 * points])
        rings = [list(zip(xy[2 * a:2 * b:2], xy[2 * a + 1:2 * b:2])) for a, b in zip(starts, starts[1:])]
        found[name], at = rings, body + size
    return found


def outline(rings: list) -> object:
    turn = lambda ring: sum((b[0] - a[0]) * (b[1] + a[1]) for a, b in zip(ring, ring[1:]))  # noqa: E731
    land = unary_union([Polygon(ring).buffer(0) for ring in rings if turn(ring) > 0])
    return land.difference(unary_union([Polygon(ring).buffer(0) for ring in rings if turn(ring) < 0]))


def missing_islands(old, new) -> list:
    """Islands of the old outline that the new one lacks: nothing there, and none of a similar size nearby"""
    known = polygons(new)
    alike = lambda a, b: a.centroid.distance(b.centroid) < SAME_ISLAND_DEGREES and 1 / 3 < a.area / b.area < 3  # noqa: E731
    return [
        part for part in polygons(old)
        if not part.intersects(new)
        and part.intersection(new.buffer(CLOSE_DEGREES)).area < part.area / 2
        and not any(alike(part, other) for other in known)
    ]


def make_outlines(path: Path, world: dict) -> None:
    found = read_zip(path)
    lines = []
    for slug, start in NAMES.items():
        name, = [n for n in found if re.match(start, n)]
        new = outline(found[name])
        if slug not in FINE:
            missing = missing_islands(world[slug], new)
            if missing:
                print(f"{slug}: {len(missing)} islands stay as they were, {sum(part.area for part in missing) * KM2:.1f} km2")
            new = set_precision(unary_union([new, *missing]).simplify(SMOOTH_DEGREES), 0.0001)
            new = unary_union([part for part in polygons(new) if part.area * KM2 > SMALLEST_KM2])
        new = set_precision(new, 0.00001 if slug in FINE else 0.0001)
        lines.append(json.dumps({"type": "Feature", "properties": {"slug": slug, "name": name}, "geometry": mapping(new)}, separators=(",", ":")))
        print(f"{slug}: {sum(len(p.exterior.coords) for p in polygons(new))} points, {len(polygons(new))} parts")
    OUTLINES.write_text('{"type":"FeatureCollection","features":[\n' + ",\n".join(lines) + "\n]}\n", encoding="utf-8", newline="\n")


def fit(regions: dict, old, new) -> dict:
    """The regions around a country, cut back to its new outline. Land that it leaves free goes to the region that it borders most"""
    near = {slug: geometry for slug, geometry in regions.items() if geometry.intersects(old.union(new).buffer(0.001))}
    if not near:
        return {}
    result = {slug: geometry.difference(new) for slug, geometry in near.items()}
    shared = lambda slug, part: near[slug].buffer(GAP_DEGREES).intersection(part.boundary).length  # noqa: E731
    for part in polygons(old.difference(new).difference(unary_union(list(near.values())))):
        slug = max(near, key=lambda name: shared(name, part))
        if shared(slug, part) < part.length / 4:
            continue  # sea
        others = unary_union([geometry for name, geometry in result.items() if name != slug] + [new])
        result[slug] = result[slug].union(part.buffer(GAP_DEGREES).difference(others))
    return {slug: set_precision(geometry, 0.00001) for slug, geometry in result.items() if geometry.symmetric_difference(near[slug]).area > 1e-9}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from-zip", type=Path)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    files, shapes, changed = {}, {}, {}

    def load(atlas: str) -> dict:
        if atlas not in files:
            files[atlas] = json.loads((DATA_DIR / atlas / "borders.geojson").read_text(encoding="utf-8"))
            shapes[atlas] = {f["properties"]["slug"]: shape(f["geometry"]).buffer(0) for f in files[atlas]["features"]}
            changed[atlas] = {}
        return shapes[atlas]

    world = load("world")
    if args.from_zip:
        make_outlines(args.from_zip, world)
    outlines = {f["properties"]["slug"]: shape(f["geometry"]) for f in json.loads(OUTLINES.read_text(encoding="utf-8"))["features"]}
    for slug, new in outlines.items():
        old = world[slug]
        if old.equals(new):
            continue
        fitted = fit({name: geometry for name, geometry in world.items() if name not in outlines}, old, new)
        around = [("world", world, fitted)]
        around += [(country, load(country), fit(load(country), old, new)) for country in fitted if (DATA_DIR / country / "borders.geojson").exists()]
        for atlas, regions, fitting in around:
            for name, geometry in fitting.items():
                print(f"{slug}: {atlas}, {name} {(geometry.area - regions[name].area) * KM2:+.1f} km2")
            regions |= fitting
            changed[atlas] |= fitting
        world[slug] = changed["world"][slug] = new
    print(f"{sum(slug in changed['world'] for slug in outlines)} of {len(outlines)} outlines are new")
    if args.dry_run:
        print("Dry run: borders not written")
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
