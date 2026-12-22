"""Split a country of the world atlas into its own atlas, by state or province.

Reads the landmarks in data/world and the borders of Natural Earth 1:10m, and writes data/<atlas>/. Nothing
in data/world changes. Run it again after exporting the world atlas, or these keep the old landmarks.

    python scripts/build_country_atlas.py all [--source-dir folder-with-the-downloaded-file]

Needs shapely. To add a country, named by its slug in the world atlas: add it to country_regions.py, to
NATIONS in pipeline/naming.py, and to SPLIT_COUNTRIES in static/app.js and src/index.ts.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from build_atlas_data import geom_bbox_and_camera  # noqa: E402
from build_borders import STATES_FILE, read_features, round_geometry  # noqa: E402
from country_regions import COUNTRIES  # noqa: E402
from pipeline.export_atlas import (  # noqa: E402
    build_spatial_index,
    find_region,
    point_in_geom,
    slugify,
    write_extras,
)
from pipeline.naming import _mentions, place_text, summary, tidy_condition  # noqa: E402

# Places listed for each region at once. The rest load when the map is zoomed in.
MAIN_PLACES = 50

# Peaks and bridges this close to a border (about 1.5 km) belong to both sides, so they stay where they were.
# Other places this many degrees (about 2 km) outside their country were sorted wrongly.
ON_THE_BORDER = 0.015
CLEARLY_OUTSIDE = 0.02
# Still matched to the nearest region: small islands, and the middle of big lakes
OFFSHORE = 2.0


def ring_frames(geometry: dict) -> list[tuple]:
    return [
        (min(p[0] for p in ring), min(p[1] for p in ring), max(p[0] for p in ring), max(p[1] for p in ring), ring)
        for polygon in geometry["coordinates"]
        for ring in polygon
    ]


def distance_to_border(lng: float, lat: float, geometry: dict, limit: float = 1.0) -> float:
    """In degrees, to the nearest line of the outline, or infinite beyond the limit."""
    shrink = math.cos(math.radians(lat))
    best = limit
    found = math.inf
    frames = _FRAMES.setdefault(id(geometry), (geometry, ring_frames(geometry)))[1]
    for west, south, east, north, ring in frames:
        if max((west - lng) * shrink, (lng - east) * shrink, south - lat, lat - north) > best:
            continue
        points = [((x - lng) * shrink, y - lat) for x, y in ring]
        for (ax, ay), (bx, by) in zip(points, points[1:]):
            dx, dy = bx - ax, by - ay
            along = max(0, min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) if dx or dy else 0
            away = math.hypot(ax + along * dx, ay + along * dy)
            if away <= best:
                best = found = away
    return found


_FRAMES: dict[int, tuple] = {}


def region_at(lng: float, lat: float, index: list[dict]) -> dict | None:
    """The region a place lies in, or the nearest one for piers and small islands."""
    inside = find_region(lng, lat, index, max_fallback_deg=0)
    if inside:
        return inside
    away, nearest = min(
        ((distance_to_border(lng, lat, entry["geom"], OFFSHORE), n) for n, entry in enumerate(index)),
        default=(math.inf, 0),
    )
    return index[nearest] if away <= OFFSHORE else None


def region_slug(name: str) -> str:
    """Like slugify, but "Pará" becomes "para" and not "par"."""
    letters = unicodedata.normalize("NFD", name.replace("ı", "i"))
    return slugify("".join(c for c in letters if not unicodedata.combining(c)))


def region_shapes(country: dict, states: list[dict]) -> tuple[dict[str, dict], dict[str, set[str]]]:
    """Outline and other names of every region."""
    from shapely import make_valid, union_all
    from shapely.geometry import mapping, shape

    wanted = {name for names in country["groups"].values() for name in names}
    renamed = country.get("names", {})
    parts, others = defaultdict(list), defaultdict(set)
    for state in states:
        about = state["properties"]
        if about["adm0_a3"] != country["code"] or not about["name"]:
            continue
        if country.get("merge") and about["region"]:
            native = english = about["region"]
        else:
            native, english = about["name"], about["name_en"]
        name = renamed.get(native, english)
        if name in wanted:
            parts[name].append(state["geometry"])
            others[name].update({native, english, name.split(" (")[0]} - {name})
    missing = wanted - parts.keys()
    if missing:
        raise SystemExit(f"Nothing written: no outline for {', '.join(sorted(missing))}")
    shapes = {}
    for name, geometries in parts.items():
        if len(geometries) > 1:
            joined = union_all([make_valid(shape(geometry)) for geometry in geometries])
            polygons = [p for p in getattr(joined, "geoms", [joined]) if p.geom_type == "Polygon"]
            geometries = [{"type": "MultiPolygon", "coordinates": [mapping(p)["coordinates"] for p in polygons]}]
        shapes[name] = round_geometry(geometries[0])
    return shapes, others


def write_json(path: Path, data: dict, **options) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, **options) + "\n", encoding="utf-8")


def load_world_places(world_dir: Path) -> list[dict]:
    """Main and extra places alike, each with the slug of its country."""
    places = []
    for path in sorted((world_dir / "regions").glob("*.json")):
        doc = json.loads(path.read_text(encoding="utf-8"))
        places += [{**place, "regionSlug": doc["slug"]} for place in doc["landmarks"]]
    extras = json.loads((world_dir / "extras.json").read_text(encoding="utf-8"))
    return places + [dict(zip(extras["fields"], row)) for row in extras["places"]]


def build(atlas: str, states: list[dict], data_dir: Path) -> None:
    country = COUNTRIES[atlas]
    title = json.loads((data_dir / "world" / "regions" / f"{atlas}.json").read_text(encoding="utf-8"))
    group_of = {name: group for group, names in country["groups"].items() for name in names}
    shapes, others = region_shapes(country, states)
    include = country.get("include", {})

    out_dir = data_dir / atlas
    (out_dir / "regions").mkdir(parents=True, exist_ok=True)
    borders = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"slug": region_slug(name), "name": name, "nation": group_of[name]},
                "geometry": shapes[name],
            }
            for name in sorted(shapes)
        ],
    }
    (out_dir / "borders.geojson").write_text(
        json.dumps(borders, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    index = build_spatial_index(out_dir / "borders.geojson")
    world = build_spatial_index(data_dir / "world" / "borders.geojson")
    world_shapes = {entry["slug"]: entry["geom"] for entry in world}
    by_region = defaultdict(list)
    taken_in, left_out = [], []
    for place in load_world_places(data_dir / "world"):
        lng, lat, home = place["lng"], place["lat"], place["regionSlug"]
        if home == atlas:
            # The world atlas was sorted with rough borders, so a few places really lie next door
            actual = find_region(lng, lat, world, max_fallback_deg=0)
            region = region_at(lng, lat, index)
            if actual and actual["slug"] != atlas:
                near = place["category"] in ("natural", "engineering") and region
                if not near or distance_to_border(lng, lat, region["geom"]) > ON_THE_BORDER:
                    region = None
            if place["name"] in include:
                region = {"slug": region_slug(include[place["name"]])}
            if not region:
                left_out.append(place["name"])
        else:
            region = find_region(lng, lat, index, max_fallback_deg=0)
            if place["category"] == "natural":
                region = None  # peaks on the border, already listed on the other side
            if region and home in world_shapes:
                shape = world_shapes[home]
                if point_in_geom(lng, lat, shape) or distance_to_border(lng, lat, shape) < CLEARLY_OUTSIDE:
                    region = None
            if region:
                taken_in.append(place["name"])
        if region:
            by_region[region["slug"]].append(place)

    extras, rows = [], []
    for entry in index:
        slug, name, group = entry["slug"], entry["name"], entry["nation"]
        places = []
        for place in by_region[slug]:
            # "Museum in Shanghai, China" just across the border stays as it is
            other = any(_mentions(place["condition"], region) for region in shapes if region != name)
            text = tidy_condition(place["condition"]) if other else place_text(place["condition"], name, atlas, others[name])
            own = {key: value for key, value in place.items() if key != "regionSlug"}
            own["id"] = slug + place["id"].removeprefix(place["regionSlug"])
            own.update(location=f"{name}, {group}", condition=text, summary=summary(place["name"], text))
            places.append(own)
        places.sort(key=lambda p: (-p["notability"], p["name"]))
        extras += [{"aliases": "", **place, "regionSlug": slug} for place in places[MAIN_PLACES:]]
        main_places = sorted(places[:MAIN_PLACES], key=lambda p: (p["built"], p["name"]))
        for place in main_places:
            if not place.get("aliases"):
                place.pop("aliases", None)
        tagline = f"{group} · {len(main_places)} Notable Landmarks"
        bbox, camera = geom_bbox_and_camera(entry["geom"])
        write_json(
            out_dir / "regions" / f"{slug}.json",
            {
                "slug": slug, "name": name, "nation": group, "tagline": tagline,
                "bbox": bbox, "camera": camera, "landmarks": main_places,
            },
            indent=2,
        )
        rows.append({"slug": slug, "name": name, "nation": group, "tagline": tagline, "count": len(main_places)})
    write_extras(out_dir / "extras.json", extras)
    write_json(out_dir / "regions_index.json", {"regions": rows}, indent=2)

    cameras = {}
    for group, names in country["groups"].items():
        x0, y0, x1, y1 = zip(*(geom_bbox_and_camera(shapes[name])[0] for name in names))
        west, south, east, north = min(x0), min(y0), max(x1), max(y1)
        frame = [[west, south], [east, south], [east, north], [west, north], [west, south]]
        cameras[group] = {**geom_bbox_and_camera({"type": "Polygon", "coordinates": [frame]})[1], "pitch": 40}
    write_json(
        out_dir / "atlas.json",
        {
            "title": title["name"], "unit": country["unit"][0], "unitPlural": country["unit"][1],
            "allSlug": f"all-{atlas}", "allName": f"All {title['name']}", "allCamera": title["camera"],
            "groups": list(country["groups"]), "groupCameras": cameras,
        },
        indent=2,
    )
    print(f"{atlas}: {len(rows)} regions, {sum(r['count'] for r in rows)} main places, {len(extras)} extra")
    print(f"Listed under another country in the world atlas, but inside these borders: {taken_in}")
    print(f"Left out, because they lie in another country or far away: {left_out}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("atlas", nargs="+", choices=[*COUNTRIES, "all"])
    parser.add_argument("--source-dir", type=Path, help=f"Read {STATES_FILE} from here instead of downloading it")
    parser.add_argument("--data-dir", type=Path, default=ROOT / "data")
    args = parser.parse_args()
    states = read_features(args.source_dir, STATES_FILE)
    for atlas in COUNTRIES if "all" in args.atlas else args.atlas:
        build(atlas, states, args.data_dir)


if __name__ == "__main__":
    main()
