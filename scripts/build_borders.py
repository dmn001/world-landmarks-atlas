"""Draw the countries and US states in data/*/borders.geojson in full detail, from Natural Earth 1:10m.

Only the shapes change: the list of regions, their properties and the landmarks stay as they are. The
"lakes" files leave out the big lakes; in the plain ones Michigan reaches the middle of Lake Superior.

    python scripts/build_borders.py [--source-dir folder-with-the-downloaded-files]
"""

from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
SOURCE_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
COUNTRIES_FILE = "ne_10m_admin_0_countries_lakes.geojson"  # 14 MB
STATES_FILE = "ne_10m_admin_1_states_provinces_lakes.geojson"  # 41 MB, whole world
DECIMALS = 4  # about 11 metres


def round_ring(ring: list[list[float]]) -> list[list[float]]:
    points: list[list[float]] = []
    for x, y, *_ in ring:
        point = [round(x, DECIMALS), round(y, DECIMALS)]
        if not points or points[-1] != point:
            points.append(point)
    return points


def round_geometry(geometry: dict) -> dict:
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    rounded = []
    for polygon in polygons:
        outer, *holes = [round_ring(ring) for ring in polygon]
        if len(outer) >= 4:  # smaller islets collapse to a point or a line
            rounded.append([outer, *(hole for hole in holes if len(hole) >= 4)])
    return {"type": "MultiPolygon", "coordinates": rounded}


def read_features(source_dir: Path | None, name: str) -> list[dict]:
    if source_dir:
        return json.loads((source_dir / name).read_bytes())["features"]
    with urllib.request.urlopen(SOURCE_URL + name, timeout=120) as response:
        return json.loads(response.read())["features"]


def redraw(path: Path, detailed: dict[str, dict]) -> None:
    borders = json.loads(path.read_text(encoding="utf-8"))
    names = [region["properties"]["name"] for region in borders["features"]]
    missing = [name for name in names if name not in detailed]
    if missing:
        raise SystemExit(f"{path} not changed: no outline for {', '.join(missing)}")
    for region in borders["features"]:
        region["geometry"] = round_geometry(detailed[region["properties"]["name"]])
    path.write_text(json.dumps(borders, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(names)} outlines to {path}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source-dir", type=Path, help="Read the two files from here instead of downloading them")
    args = parser.parse_args()
    countries = read_features(args.source_dir, COUNTRIES_FILE)
    states = read_features(args.source_dir, STATES_FILE)
    redraw(DATA_DIR / "world" / "borders.geojson", {f["properties"]["NAME"]: f["geometry"] for f in countries})
    redraw(
        DATA_DIR / "us" / "borders.geojson",
        {f["properties"]["name"]: f["geometry"] for f in states if f["properties"]["iso_a2"] == "US"},
    )


if __name__ == "__main__":
    main()
