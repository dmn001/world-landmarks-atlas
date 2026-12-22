"""Draw every country in data/world/borders.geojson in full detail, from Natural Earth 1:10m.

Only the shapes change: the list of countries, their properties and the landmarks stay as they are.

    python scripts/build_world_borders.py [--source ne_10m_admin_0_countries.geojson]
"""

from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

BORDERS = Path(__file__).resolve().parent.parent / "data" / "world" / "borders.geojson"
SOURCE_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson"
)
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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, help="Use this copy instead of downloading (13 MB)")
    args = parser.parse_args()
    if args.source:
        raw = args.source.read_bytes()
    else:
        with urllib.request.urlopen(SOURCE_URL, timeout=120) as response:
            raw = response.read()
    detailed = {f["properties"]["NAME"]: f["geometry"] for f in json.loads(raw)["features"]}
    borders = json.loads(BORDERS.read_text(encoding="utf-8"))
    names = [country["properties"]["name"] for country in borders["features"]]
    missing = [name for name in names if name not in detailed]
    if missing:
        raise SystemExit(f"Nothing written: no outline for {', '.join(missing)}")

    for country in borders["features"]:
        country["geometry"] = round_geometry(detailed[country["properties"]["name"]])
    BORDERS.write_text(json.dumps(borders, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(names)} countries to {BORDERS}")


if __name__ == "__main__":
    main()
