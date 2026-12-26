"""Write static/capitals.json, the capital cities asked in the quiz, from Natural Earth 1:10m.

Natural Earth's list is a few years old in places, so CORRECTIONS below wins over it. Capitals whose status is
disputed are left out, and so are those of territories.

    python scripts/build_capitals.py [--source-dir folder-with-the-downloaded-file]

Needs shapely.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from build_borders import DATA_DIR, read_features

PLACES_FILE = "ne_10m_populated_places_simple.geojson"  # 5 MB
OUT_FILE = DATA_DIR.parent / "static" / "capitals.json"

# Slug of the country in the world atlas -> name of the city, and its position where Natural Earth lacks it
CORRECTIONS: dict[str, tuple] = {
    "benin": ("Porto-Novo",),
    "bolivia": ("Sucre",),  # the government sits in La Paz
    "burundi": ("Gitega",),  # since 2019
    "cyprus": ("Nicosia", 33.3666, 35.1667),  # divided, so it can match the north
    "eq-guinea": ("Ciudad de la Paz", 10.8225, 1.5889),  # since January 2026
    "maldives": ("Malé", 73.5089, 4.1755),
    "mauritius": ("Port Louis", 57.5012, -20.1609),
    "nauru": ("Yaren", 166.9209, -0.5477),  # the seat of government; there is no official capital
    "palau": ("Ngerulmud", 134.6242, 7.5006),
    "seychelles": ("Victoria", 55.454, -4.6191),
    "south-africa": ("Pretoria",),  # one of three
    "sri-lanka": ("Sri Jayawardenepura Kotte",),
    "tanzania": ("Dodoma",),
}
DISPUTED = {"israel", "n-cyprus", "palestine", "somaliland", "w-sahara"}
SPELLING = {
    "Andorra": "Andorra la Vella",
    "Bogota": "Bogotá",
    "København": "Copenhagen",
    "Nur-Sultan": "Astana",
    "Port-of-Spain": "Port of Spain",
    "Saint George's": "St. George's",
    "Saint John's": "St. John's",
    "Tarawa": "South Tarawa",
    "Washington,  D.C.": "Washington, D.C.",
}
# How well known each capital is, from the most to the least. The quiz starts with the first ones
LEVELS = [
    """Paris; London; Berlin; Rome; Madrid; Washington, D.C.; Moscow; Tokyo; Beijing; Athens; Cairo; Dublin; Vienna;
    Amsterdam; Lisbon; Brussels; Stockholm; Copenhagen; Oslo; Warsaw""",
    """Helsinki; Prague; Budapest; Reykjavík; Kyiv; Bern; Ottawa; Canberra; Mexico City; Buenos Aires; Brasília; Havana;
    Lima; Santiago; New Delhi; Bangkok; Singapore; Seoul; Jakarta; Ankara; Tehran; Baghdad; Nairobi; Wellington; Pretoria;
    Hanoi; Manila; Bogotá; Kabul; Riyadh; Vatican City; Monaco; Luxembourg; Pyongyang; Kuala Lumpur; Bucharest; Belgrade;
    Kathmandu""",
    """Sofia; Zagreb; Bratislava; Ljubljana; Sarajevo; Tallinn; Riga; Vilnius; Minsk; Tirana; Valletta; Nicosia; Caracas;
    Quito; Montevideo; Panama City; Kingston; Damascus; Beirut; Amman; Doha; Abu Dhabi; Kuwait City; Islamabad; Dhaka; Taipei;
    Ulaanbaatar; Phnom Penh; Rabat; Tunis; Algiers; Tripoli; Addis Ababa; Dakar; Accra; Khartoum; Mogadishu; Kinshasa;
    Harare; Tbilisi; Yerevan; Baku""",
    """Skopje; Podgorica; Pristina; Chișinău; Andorra la Vella; San Marino; Vaduz; Muscat; Sanaa; Manama; Astana; Tashkent;
    Bishkek; Dushanbe; Ashgabat; Thimphu; Vientiane; Naypyidaw; Sri Jayawardenepura Kotte; San José; Guatemala City;
    San Salvador; Managua; Tegucigalpa; Santo Domingo; Port-au-Prince; Nassau; Bridgetown; Port of Spain; Asunción; Sucre;
    Georgetown; Abuja; Kampala; Kigali; Lusaka; Luanda; Maputo; Windhoek; Gaborone; Antananarivo; Bamako; Monrovia;
    Freetown; Dodoma; Suva; Port Moresby; Malé; Port Louis""",
    """Belmopan; Paramaribo; St. George's; St. John's; Basseterre; Castries; Roseau; Kingstown; Bandar Seri Begawan; Dili;
    Lilongwe; Gitega; Juba; Asmara; Djibouti; Yaoundé; Libreville; Brazzaville; Bangui; N'Djamena; Niamey; Ouagadougou;
    Yamoussoukro; Lomé; Porto-Novo; Conakry; Bissau; Banjul; Nouakchott; Praia; São Tomé; Ciudad de la Paz; Maseru; Mbabane;
    Moroni; Honiara; Port Vila; Apia; Nuku'alofa; South Tarawa; Funafuti; Majuro; Palikir; Ngerulmud; Yaren; Victoria""",
]
COASTAL_DEGREES = 0.5  # small islands are drawn coarsely, so their capital can lie just off the shore


def levels() -> dict[str, int]:
    return {" ".join(name.split()): level for level, names in enumerate(LEVELS, 1) for name in names.split(";")}


def main() -> None:
    from shapely import STRtree
    from shapely.geometry import Point, shape

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source-dir", type=Path, help="Read the file from here instead of downloading it")
    args = parser.parse_args()

    borders = json.loads((DATA_DIR / "world" / "borders.geojson").read_text(encoding="utf-8"))["features"]
    slugs = [country["properties"]["slug"] for country in borders]
    tree = STRtree([shape(country["geometry"]) for country in borders])
    cities: dict[str, dict[str, tuple]] = {}
    capitals: dict[str, list[str]] = {}
    for city in read_features(args.source_dir, PLACES_FILE):
        about = city["properties"]
        lng, lat = city["geometry"]["coordinates"]
        index, away = tree.query_nearest(Point(lng, lat), max_distance=COASTAL_DEGREES, return_distance=True, all_matches=False)
        if not len(index):
            continue
        slug = slugs[index[0]]
        cities.setdefault(slug, {})[about["name"]] = (lng, lat)
        if about["featurecla"] == "Admin-0 capital":
            capitals.setdefault(slug, []).append(about["name"])

    rows = []
    level = levels()
    for slug in sorted((capitals.keys() | CORRECTIONS.keys()) - DISPUTED):
        name, *position = CORRECTIONS.get(slug) or capitals[slug]
        if slug not in CORRECTIONS and len(capitals[slug]) > 1:
            print(f"{slug}: took {name} from {capitals[slug]}")
        lng, lat = position if slug in CORRECTIONS and position else cities[slug][name]
        rows.append({"country": slug, "name": SPELLING.get(name, name), "lng": round(lng, 3), "lat": round(lat, 3)})
        rows[-1]["level"] = level[rows[-1]["name"]]
    lines = ",\n".join(json.dumps(row, ensure_ascii=False) for row in rows)
    OUT_FILE.write_text(f"[\n{lines}\n]\n", encoding="utf-8")
    print(f"Wrote {len(rows)} capitals to {OUT_FILE}")
    print("; ".join(f"{row['country']} {row['name']}" for row in rows))


if __name__ == "__main__":
    main()
