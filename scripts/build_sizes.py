"""Work out how large each country, state or province is, for the "Smallest first" order of the country list.

Adds "area" (square kilometres) to every entry in data/*/regions_index.json and data/uk/counties_index.json, measured
from the outlines in the borders files. Big lakes are not included. The outlines are drawn too roughly for the smallest
countries, so OFFICIAL has their real size. Run it again after any program that writes those index files.

    python scripts/build_sizes.py [--dry-run]
"""

from __future__ import annotations

import argparse
import json
import math

from build_borders import DATA_DIR

EARTH_RADIUS_KM = 6371.0072  # of a sphere with the same surface as the Earth
# From Wikidata (P2046), December 2026, for those under 3,000 square kilometres. Macao is without its waters
OFFICIAL: dict[str, float] = {
    "vatican": 0.44, "monaco": 2.08, "gibraltar": 6.8, "nauru": 21.2, "st-barth-lemy": 25, "tuvalu": 25.6, "macao": 33,
    "sint-maarten": 34, "norfolk-island": 34.6, "pitcairn-is": 46.5, "bermuda": 53, "st-martin": 56,
    "san-marino": 61.2, "guernsey": 63.4, "anguilla": 97.6, "montserrat": 102, "jersey": 118,
    "wallis-and-futuna-is": 142, "british-virgin-is": 153, "liechtenstein": 160, "marshall-is": 181,
    "aruba": 193, "american-samoa": 199, "cook-is": 240, "st-pierre-and-miquelon": 242, "niue": 260,
    "cayman-is": 262, "st-kitts-and-nevis": 272, "maldives": 298, "malta": 316, "u-s-virgin-is": 346,
    "grenada": 348, "st-vin-and-gren": 389, "turks-and-caicos-is": 417, "barbados": 439, "antigua-and-barb": 440,
    "cura-ao": 444, "seychelles": 459, "n-mariana-is": 464, "palau": 466, "andorra": 468, "guam": 544,
    "isle-of-man": 572, "saint-lucia": 617, "micronesia": 702, "singapore": 719, "tonga": 749, "dominica": 751,
    "bahrain": 786, "kiribati": 811, "s-o-tom-and-principe": 1000, "hong-kong": 1110, "faeroe-is": 1400,
    "land": 1580, "comoros": 2030, "mauritius": 2040, "luxembourg": 2590, "samoa": 2840,
}


def ring_km2(ring: list[list[float]]) -> float:
    total = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        total += math.radians(x2 - x1) * (2 + math.sin(math.radians(y1)) + math.sin(math.radians(y2)))
    return abs(total) * EARTH_RADIUS_KM**2 / 2


def area_km2(geometry: dict) -> float:
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return sum(ring_km2(outer) - sum(map(ring_km2, holes)) for outer, *holes in polygons)


def tidy(km2: float) -> float:
    """Three figures are enough, and honest about how exact the outlines are"""
    rounded = float(f"{km2:.3g}")
    return int(rounded) if rounded >= 10 else round(rounded, 2)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    for path in sorted(DATA_DIR.glob("*/*s_index.json")):
        atlas = path.parent.name
        borders = path.with_name("uk_borders.geojson" if atlas == "uk" else "borders.geojson")
        shapes = {f["properties"]["slug"]: f["geometry"] for f in json.loads(borders.read_text(encoding="utf-8"))["features"]}
        text = path.read_text(encoding="utf-8")
        doc = json.loads(text)
        regions = doc["counties" if atlas == "uk" else "regions"]
        for region in regions:
            official = OFFICIAL.get(region["slug"]) if atlas == "world" else None
            region["area"] = official or tidy(area_km2(shapes[region["slug"]]))
        if not args.dry_run:
            end = "\n" if text.endswith("\n") else ""
            path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + end, encoding="utf-8", newline="\n")
        order = sorted(regions, key=lambda r: r["area"])
        print(f"{atlas}: {len(regions)}; smallest", ", ".join(f"{r['name']} {r['area']}" for r in order[: 45 if atlas == "world" else 3]))
        print("   largest", ", ".join(f"{r['name']} {r['area']:,}" for r in order[:-6:-1]))


if __name__ == "__main__":
    main()
