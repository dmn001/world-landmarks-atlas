"""Give Gibraltar its own entry in the world atlas, with the places that were listed under Spain.

Gibraltar was missing from the borders, so the export put its places in the nearest country. This writes
data/world/regions/gibraltar.json, adds it to the index and the borders, and takes its places out of Spain, in the
world atlas and in the atlas of Spain. Run it again after exporting the world atlas or drawing the borders again, and
before build_country_atlas.py, then build_borders.py --only-light and build_sizes.py.

    python scripts/build_gibraltar.py [--dry-run] [--outline downloaded-file.geojson]

Natural Earth draws Gibraltar with seven points, and Spain over a third of it. So the outline is the one of
geoBoundaries (CC BY 4.0, traced from Sentinel-2 images), and Spain is cut back to it. Needs shapely.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from build_atlas_data import geom_bbox_and_camera  # noqa: E402
from build_borders import DATA_DIR, round_geometry  # noqa: E402
from build_ocean_countries import read, write, write_borders  # noqa: E402
from pipeline.export_atlas import write_extras  # noqa: E402
from pipeline.naming import summary  # noqa: E402

SLUG, NAME, NATION = "gibraltar", "Gibraltar", "Europe"
WEST, SOUTH, EAST, NORTH = -5.3700, 36.1050, -5.3330, 36.1553  # Spain begins at the fence north of the airport
OUTLINE_URL = (
    "https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc"
    "/gbOpen/GIB/ADM0/geoBoundaries-GIB-ADM0.geojson"  # 20 KB
)
SMOOTH_DEGREES = 0.00012  # some 12 metres: takes out the steps of the pixels it was traced from
GRID_DEGREES = 0.0001  # as round_geometry; rounding on a grid keeps an outline from crossing itself
FENCE = 36.1530  # nothing south of this, between the bay and the sea, is Spain
DESCRIPTIONS = {
    "Cathedral of the Holy Trinity": "Cathedral for the Church of England Diocese of Gibraltar in Europe",
    "Ibrahim-al-Ibrahim Mosque": "Mosque in Gibraltar",
}


def inside(place: dict) -> bool:
    return SOUTH < place["lat"] < NORTH and WEST < place["lng"] < EAST


def to_gibraltar(place: dict) -> dict:
    """The same place under its new country, with the country in its description put right"""
    text = re.sub(r"(,| in) Spain$", "", place["condition"])
    text = DESCRIPTIONS.get(place["name"]) or (text if NAME in text else f"{text} in {NAME}")
    moved = {key: value for key, value in place.items() if key not in ("regionSlug", "aliases") or (key == "aliases" and value)}
    return moved | {
        "id": place["id"].replace("spain-", f"{SLUG}-", 1),
        "location": f"{NAME}, {NATION}",
        "condition": text,
        "summary": summary(place["name"], text),
    }


def read_outline(path: Path | None):
    from shapely import set_precision
    from shapely.geometry import MultiPolygon, Polygon, shape

    if path:
        doc = json.loads(path.read_text(encoding="utf-8"))
    else:
        with urllib.request.urlopen(OUTLINE_URL, timeout=60) as response:
            doc = json.loads(response.read())
    whole = shape(doc["features"][0]["geometry"]).simplify(SMOOTH_DEGREES)
    parts = [Polygon(part.exterior) for part in getattr(whole, "geoms", [whole])]
    large = MultiPolygon([part for part in parts if part.area > whole.area / 500])  # without specks
    return set_precision(large, GRID_DEGREES)


def cut_spain(outline) -> None:
    from shapely import set_precision
    from shapely.geometry import box, mapping, shape

    ours = outline.union(box(WEST - 0.03, SOUTH - 0.03, EAST + 0.03, FENCE))
    for atlas, region in (("world", "spain"), ("spain", "andalusia")):
        path = DATA_DIR / atlas / "borders.geojson"
        borders = read(path)
        spain = next(f for f in borders["features"] if f["properties"]["slug"] == region)
        rest = set_precision(shape(spain["geometry"]).buffer(0).difference(ours), GRID_DEGREES)
        spain["geometry"] = round_geometry(json.loads(json.dumps(mapping(rest))))
        path.write_text(json.dumps(borders, separators=(",", ":")), encoding="utf-8")


def main() -> None:
    from shapely.geometry import mapping

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--outline", type=Path, help="Read the outline from this file instead of downloading it")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    # Everything is read before anything is written
    shape_of_it = read_outline(args.outline)
    outline = round_geometry(json.loads(json.dumps(mapping(shape_of_it))))
    target = DATA_DIR / "world" / "regions" / f"{SLUG}.json"
    places = {place["wikipediaUrl"]: place for place in (read(target)["landmarks"] if target.exists() else [])}
    changes = []
    for atlas, region in (("world", "spain"), ("spain", "andalusia")):
        path, extras_path = DATA_DIR / atlas / "regions" / f"{region}.json", DATA_DIR / atlas / "extras.json"
        doc, extras, index = read(path), read(extras_path), read(DATA_DIR / atlas / "regions_index.json")
        rows = [dict(zip(extras["fields"], row)) for row in extras["places"]]
        taken = [place for place in [*doc["landmarks"], *(row for row in rows if row["regionSlug"] == region)] if inside(place)]
        doc["landmarks"] = [place for place in doc["landmarks"] if not inside(place)]
        kept = [row for row in rows if not (row["regionSlug"] == region and inside(row))]
        entry = next(r for r in index["regions"] if r["slug"] == region)
        entry["count"] = len(doc["landmarks"])
        entry["tagline"] = doc["tagline"] = re.sub(r"\d+(?= Notable)", str(entry["count"]), entry["tagline"])
        print(f"{doc['name']}: {len(taken)} places go, {entry['tagline']}")
        if atlas == "world":
            places |= {place["wikipediaUrl"]: to_gibraltar(place) for place in taken}
        changes.append((path, doc, extras_path, kept if len(kept) < len(rows) else None, atlas, index))

    landmarks = sorted(places.values(), key=lambda place: (-place["notability"], place["name"]))
    for place in landmarks:
        print(f"  {place['notability']} {place['id']}: {place['summary']}")
    if args.dry_run:
        print("Dry run: nothing written")
        return

    tagline = f"{NATION} · {len(landmarks)} Notable Landmarks"
    entry = {"slug": SLUG, "name": NAME, "nation": NATION, "tagline": tagline, "count": len(landmarks)}
    for path, doc, extras_path, kept, atlas, index in changes:
        write(path, doc)
        if kept is not None:
            write_extras(extras_path, kept)
        if atlas == "world":
            index["regions"] = sorted([r for r in index["regions"] if r["slug"] != SLUG] + [entry], key=lambda r: r["name"])
        write(DATA_DIR / atlas / "regions_index.json", index)
    bbox, camera = geom_bbox_and_camera(outline, is_world=True)
    write(target, {
        "slug": SLUG, "name": NAME, "nation": NATION, "tagline": tagline,
        "description": f"Explore {len(landmarks)} landmarks in {NAME} in 3D.",
        "bbox": bbox, "camera": camera | {"zoom": 13.0},
        "eras": read(DATA_DIR / "world" / "regions" / "spain.json")["eras"], "landmarks": landmarks,
    })
    cut_spain(shape_of_it)
    write_borders({"slug": SLUG, "name": NAME, "nation": NATION, "count": len(landmarks)}, outline)


if __name__ == "__main__":
    main()
