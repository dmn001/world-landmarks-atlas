"""Add Antarctica to the world atlas: a chosen list of places, and the outline from Natural Earth 1:10m.

The normal export sorts landmarks by country, so it drops nearly everything in Antarctica and files the rest under
the country that runs or claims it. This writes data/world/regions/antarctica.json, adds the continent to the index
and the borders, and takes places south of 60 degrees out of the other countries. Run it again after exporting the
world atlas, and before build_country_atlas.py.

    python scripts/build_antarctica.py --db ./landmarks.sqlite [--source-dir folder-with-the-downloaded-borders]

The database is the one described in pipeline/README.md. It is only read. Places it lacks come from Wikidata.
"""

from __future__ import annotations

import argparse
import json
import math
import sqlite3
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from build_borders import COUNTRIES_FILE, DATA_DIR, read_features, round_geometry  # noqa: E402
from pipeline.curate import CuratedLandmark, map_category, score_landmark, themes_for, wikipedia_url  # noqa: E402
from pipeline.export_atlas import to_atlas_entry, write_extras  # noqa: E402
from pipeline.ingest_wikidata import parse_entity_line  # noqa: E402

WORLD = DATA_DIR / "world"
SLUG, NAME = "antarctica", "Antarctica"
TREATY_LATITUDE = -60  # the Antarctic Treaty covers everything south of here
PAGEVIEWS_MONTH = "2026110100/2026113000"  # the month in the database
CAMERA = {"center": [-125.0, -76.0], "zoom": 1.7, "pitch": 0, "bearing": 0}

# Wikidata item -> what it lacks or gets wrong: category, year built, description, and whether it is historic
PLACES: dict[str, dict] = {
    # Nature
    "Q933": {"category": "natural", "text": "Southernmost point on Earth, in the middle of Antarctica."},
    "Q188982": {},  # Mount Erebus
    "Q163758": {"category": "natural"},  # Vinson Massif
    "Q152044": {"category": "natural"},  # Lake Vostok
    "Q885118": {"category": "natural"},  # Blood Falls
    "Q1045820": {"category": "natural", "text": "Active volcano whose flooded crater is a natural harbour, in Antarctica"},  # Deception Island
    "Q571433": {"category": "natural"},  # McMurdo Dry Valleys
    "Q200255": {"category": "natural"},  # Ross Ice Shelf
    "Q776909": {"category": "natural"},  # Larsen Ice Shelf
    "Q7799533": {"text": "Vast, fast-melting glacier in West Antarctica"},  # Thwaites Glacier
    "Q791644": {},  # Beardmore Glacier
    "Q278245": {"category": "natural"},  # Lambert Glacier
    "Q1056741": {},  # Mount Terror
    "Q924312": {},  # Mount Sidley
    "Q384811": {"category": "natural"},  # Don Juan Pond
    "Q1190747": {"category": "natural", "text": "Ice-covered salt lake in the McMurdo Dry Valleys"},  # Lake Vanda
    "Q203098": {"category": "natural"},  # Onyx River
    "Q60347905": {"category": "natural", "text": "Lake under the ice of West Antarctica"},  # Mercer Lake
    "Q988689": {"category": "natural"},  # Elephant Island
    "Q148154": {},  # Paulet Island
    "Q1021728": {"category": "natural"},  # Snow Hill Island
    "Q202780": {"category": "natural", "text": "Uninhabited volcanic island in the Bellingshausen Sea"},  # Peter I Island
    "Q1570949": {"category": "natural"},  # Half Moon Island
    "Q837233": {"category": "natural"},  # Lemaire Channel
    "Q141643": {"category": "natural"},  # Paradise Harbour
    "Q999005": {"category": "natural", "text": "Bay in the Ross Ice Shelf, Antarctica, where Amundsen set out for the South Pole"},  # Bay of Whales
    "Q1929197": {},  # Mount Kirkpatrick
    "Q319671": {"category": "natural"},  # Transantarctic Mountains
    "Q3376580": {"category": "natural"},  # Ulvetanna
    "Q619297": {"category": "natural", "text": "Cape in Victoria Land with the first buildings in Antarctica, from 1899"},  # Cape Adare
    "Q1728332": {"category": "natural", "text": "Cape on Ross Island, Antarctica, with Shackleton's hut from 1908"},  # Cape Royds
    # Explorers
    "Q3476159": {"built": 1911, "text": "Hut from Scott's last expedition, at Cape Evans on Ross Island", "historic": True},
    "Q15214127": {"built": 1902, "text": "Hut from Scott's first expedition, on Ross Island", "historic": True},
    "Q1630514": {"built": 1912, "text": "Huts from Mawson's expedition, at Cape Denison", "historic": True},
    "Q911858": {"built": 1912, "demolished": 1915, "text": "Wreck of Shackleton's ship, on the sea floor off Antarctica", "historic": True},
    "Q2104764": {"built": 1944, "historic": True},  # Port Lockroy
    "Q1469788": {"built": 1958, "text": "Point of Antarctica farthest from the sea, with an abandoned Soviet station and its bust of Lenin", "historic": True},
    # Research stations
    "Q243307": {"category": "modern", "text": "United States research station at the South Pole, Antarctica."},
    "Q498627": {"text": "Largest research station in Antarctica, run by the United States"},  # McMurdo
    "Q211014": {},  # Vostok
    "Q1136714": {"built": 1957, "text": "New Zealand research station on Ross Island"},  # Scott Base
    "Q1571679": {"built": 1956},  # Halley
    "Q1635867": {"built": 1975},  # Rothera
    "Q1368174": {},  # Esperanza
    "Q403127": {"text": "French and Italian research station on the Antarctic Plateau"},  # Concordia
    "Q1315213": {"text": "Australian research station in Princess Elizabeth Land"},  # Davis
    "Q1434388": {"text": "Australian research station in Mac. Robertson Land"},  # Mawson
    "Q1333903": {"built": 1968, "text": "United States research station on Anvers Island"},  # Palmer
    "Q7933": {"built": 2009, "text": "German research station on the Ekström Ice Shelf"},  # Neumayer III
    "Q588342": {"built": 2009, "text": "Belgian research station in Queen Maud Land"},  # Princess Elisabeth
    "Q1082371": {"text": "Norwegian research station in Queen Maud Land"},  # Troll
    "Q403901": {"text": "French research station in Adélie Land"},  # Dumont d'Urville
    "Q683143": {"built": 1984, "text": "Brazilian research station on King George Island"},  # Comandante Ferraz
    "Q1548160": {"built": 1985, "text": "Chinese research station on King George Island"},  # Great Wall
    "Q2071240": {"text": "Bulgarian research station on Livingston Island"},  # St. Kliment Ohridski
    # Churches
    "Q23728695": {"category": "estate", "historic": False},  # Our Lady of the Snows, at Belgrano II
    "Q5748369": {"category": "estate", "text": "Roman Catholic church on King George Island", "historic": False},  # St. Mary Queen of Peace
    "Q1257646": {"built": 2004, "category": "estate", "text": "Russian Orthodox church on King George Island"},
    "Q1645963": {"built": 1956, "category": "estate", "text": "Church at McMurdo Station on Ross Island"},
}


def fetch(url: str) -> dict:
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (landmark data script)"})
    for _ in range(5):
        time.sleep(0.5)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.loads(response.read())
        except urllib.error.HTTPError as error:
            if error.code != 429:
                raise
            wait = error.headers.get("Retry-After", "")
            time.sleep(int(wait) if wait.isdigit() else 10)
    raise SystemExit(f"Too many requests, try again later: {url}")


def read_database(path: Path) -> dict[str, tuple]:
    """Rows of the chosen places as parse_entity_line returns them, followed by the page views."""
    conn = sqlite3.connect(f"{path.resolve().as_uri()}?immutable=1", uri=True)
    try:
        rows = conn.execute(
            f"""
            SELECT e.qid, e.label, e.description, e.enwiki_title, e.sitelinks, e.lat, e.lng, e.country_qid,
                   e.inception_year, e.demolished_year, e.is_ruin, e.p31_qids, e.p1435_qids, COALESCE(p.views, 0)
            FROM entities e
            LEFT JOIN pageviews p ON p.enwiki_title = e.enwiki_title
            WHERE e.qid IN ({",".join("?" * len(PLACES))})
            """,
            list(PLACES),
        ).fetchall()
    finally:
        conn.close()
    return {row[0]: row for row in rows}


def read_wikidata(qids: list[str]) -> dict[str, dict]:
    entities: dict[str, dict] = {}
    for start in range(0, len(qids), 50):
        query = {
            "action": "wbgetentities", "format": "json", "languages": "en",
            "props": "labels|descriptions|claims|sitelinks", "ids": "|".join(qids[start:start + 50]),
        }
        entities.update(fetch("https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(query))["entities"])
    return entities


def read_pageviews(title: str) -> int:
    article = urllib.parse.quote(title.replace(" ", "_"), safe="")
    url = f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/{article}/monthly/{PAGEVIEWS_MONTH}"
    try:
        return sum(item["views"] for item in fetch(url)["items"])
    except urllib.error.HTTPError as error:
        if error.code == 404:  # nobody read it that month
            return 0
        raise


def read_online(qids: list[str]) -> dict[str, tuple]:
    rows = {}
    for qid, entity in read_wikidata(qids).items():
        row = parse_entity_line(json.dumps(entity, separators=(",", ":")).encode())
        if row is None:
            raise SystemExit(f"{qid}: no coordinates or no English Wikipedia article")
        rows[qid] = (*row, read_pageviews(row[3]))
    return rows


def build_landmark(row: tuple, fixes: dict) -> dict:
    qid, label, description, title, sitelinks, lat, lng, country, built, demolished, _, types, heritage, views = row
    if lat > TREATY_LATITUDE:
        raise SystemExit(f"{label} is not in Antarctica: {lat}, {lng}")
    kinds, listings = [q for q in types.split(",") if q], [q for q in heritage.split(",") if q]
    category = fixes.get("category") or map_category(kinds, listings) or "modern"
    built = fixes.get("built", built) if category != "natural" else None
    demolished = fixes.get("demolished", demolished)
    ruined = demolished is not None
    score = score_landmark(sitelinks, views, 0.0, built, "travel")
    themes = themes_for(category, kinds, listings, built, ruined, score)
    if category == "natural" and "nature" not in themes:
        themes.append("nature")
    if "historic" in fixes:
        themes = ["historic"] * fixes["historic"] + [theme for theme in themes if theme != "historic"]
    return to_atlas_entry("world", SLUG, NAME, "", CuratedLandmark(
        qid=qid, name=label, description=fixes.get("text", description), enwiki_title=title,
        wikipedia_url=wikipedia_url(title), country_qid=country, lat=lat, lng=lng, category=category,
        built=built, demolished=demolished, status="ruined" if ruined else "standing", is_ruin=ruined, is_unesco=False,
        sitelinks=sitelinks, pageviews=views, heritage_boost=0.0, score=score, themes=themes,
    ))


def read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def write(path: Path, doc: dict) -> None:
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")


def take_out_of_other_countries(index: dict) -> None:
    for region in index["regions"]:
        path = WORLD / "regions" / f"{region['slug']}.json"
        doc = read(path)
        kept = [place for place in doc["landmarks"] if place["lat"] > TREATY_LATITUDE]
        if len(kept) == len(doc["landmarks"]):
            continue
        print(f"Moved out of {region['name']}:", ", ".join(p["name"] for p in doc["landmarks"] if p not in kept))
        doc["landmarks"] = kept
        region["count"] = len(kept)
        region["tagline"] = doc["tagline"] = f"{region['nation']} · {len(kept)} Notable Landmarks"
        write(path, doc)

    path = WORLD / "extras.json"
    extras = read(path)
    places = [dict(zip(extras["fields"], row)) for row in extras["places"]]
    kept = [place for place in places if place["lat"] > TREATY_LATITUDE]
    if len(kept) < len(places):
        print("Moved out of the extra places:", ", ".join(p["name"] for p in places if p not in kept))
        write_extras(path, kept)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db", type=Path, required=True, help="SQLite store with the landmarks and page views")
    parser.add_argument("--source-dir", type=Path, help="Read the borders from here instead of downloading them")
    args = parser.parse_args()

    # Everything is read before anything is written
    rows = read_database(args.db)
    missing = [qid for qid in PLACES if qid not in rows]
    print(f"{len(rows)} places in the database, {len(missing)} to look up online")
    rows.update(read_online(missing))
    landmarks = [build_landmark(rows[qid], fixes) for qid, fixes in PLACES.items()]
    landmarks.sort(key=lambda place: (-place["notability"], place["name"]))
    outline = next(f for f in read_features(args.source_dir, COUNTRIES_FILE) if f["properties"]["NAME"] == NAME)

    index = read(WORLD / "regions_index.json")
    index["regions"] = [region for region in index["regions"] if region["slug"] != SLUG]
    take_out_of_other_countries(index)
    entry = {"slug": SLUG, "name": NAME, "nation": NAME, "tagline": f"{len(landmarks)} Notable Landmarks", "count": len(landmarks)}
    index["regions"].append(entry)
    index["regions"].sort(key=lambda region: region["name"])
    write(WORLD / "regions_index.json", index)

    write(WORLD / "regions" / f"{SLUG}.json", {
        "slug": SLUG,
        "name": NAME,
        "nation": NAME,
        "tagline": entry["tagline"],
        "description": f"Explore {len(landmarks)} landmarks in Antarctica in 3D.",
        "bbox": [-180, -90, 180, math.ceil(max(place["lat"] for place in landmarks))],
        "camera": CAMERA,
        "eras": read(WORLD / "regions" / "iceland.json")["eras"],
        "landmarks": landmarks,
    })

    path = WORLD / "borders.geojson"
    borders = read(path)
    borders["features"] = [f for f in borders["features"] if f["properties"]["slug"] != SLUG]
    borders["features"].append({
        "type": "Feature",
        "properties": {"slug": SLUG, "name": NAME, "nation": NAME, "count": len(landmarks)},
        "geometry": round_geometry(outline["geometry"]),
    })
    path.write_text(json.dumps(borders, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(landmarks)} places in Antarctica")


if __name__ == "__main__":
    main()
