"""Put the places of Monaco and Vatican City under their own country, in the world atlas.

Natural Earth draws both so roughly that the export gave most of their places to France and Italy, and put places on
the French coast and in Ostia under them instead. This moves the places named below: into data/world/regions/monaco.json
and vatican.json, out of France and Italy, and out of the atlases of those two countries, where the next best places
take the free spots. Nothing is lost: what leaves Monaco or Vatican City becomes a lesser place of France or Italy.

    python scripts/build_city_states.py [--dry-run]

Run it again after exporting the world atlas or building the atlases of France and Italy. It can be run twice.
Buildings of the Vatican that stand on Italian ground, such as the Palace of the Holy Office, stay under Italy.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from build_ocean_countries import DATA_DIR, read, write  # noqa: E402
from pipeline.export_atlas import write_extras  # noqa: E402
from pipeline.naming import place_text, summary  # noqa: E402

STATES = {
    "monaco": {
        "name": "Monaco",
        "around": ("france", "France", "provence-alpes-cote-d-azur"),
        "camera": {"center": [7.4243, 43.7385], "zoom": 13.4, "pitch": 44, "bearing": 0},
        "bbox": [7.4090, 43.7247, 7.4398, 43.7519],
        "inside": [
            "Albert I Lycée", "Avenue Princesse Grace", "Cathedral of Our Lady Immaculate", "Chemin des Révoires",
            "Circuit de Monaco", "Fairmont Monte Carlo", "Fontvieille Park and Princess Grace Rose Garden",
            "Fort Antoine Theatre", "Grimaldi Forum", "Hotel Metropole", "Hôtel Hermitage Monte-Carlo",
            "Hôtel de Paris Monte-Carlo", "Japanese Garden", "Jardin Exotique de Monaco", "Monaco Cemetery",
            "Monte Carlo Casino", "Monte-Carlo Bay Hotel & Resort", "Musée océanographique de Monaco", "Odeon Tower",
            "Prince's Palace of Monaco", "Remand Prison of Monaco", "Rock of Monaco", "Sainte-Dévote Chapel", "Stade Louis II",
        ],
    },
    "vatican": {
        "name": "Vatican",
        "around": ("italy", "Italy", "lazio"),
        "camera": {"center": [12.4525, 41.9033], "zoom": 14.8, "pitch": 44, "bearing": 0},
        "bbox": [12.4457, 41.9002, 12.4584, 41.9074],
        "inside": [
            "Angels Unawares", "Apollo Belvedere", "Apostolic Palace", "Augustus of Prima Porta", "Borgia Apartment",
            "Cappella Paolina", "Cortile del Belvedere", "Domus Sanctae Marthae", "Fontana della Pigna",
            "Fountains of St. Peter's Square", "Gardens of Vatican City", "Governorate's Palace", "Gregorian Tower",
            "Laocoön and His Sons", "Mater Ecclesiae Monastery", "Pietà", "Saint Peter's Square",
            "San Pellegrino in Vaticano", "Sant'Anna dei Palafrenieri", "Sistine Chapel", "St Stephen of the Abyssinians",
            "St. Peter's Basilica", "The Vision of Constantine", "Vatican City", "Vatican Hill", "Vatican Library",
            "Vatican Museums", "Vatican obelisk", "circus of Nero",
        ],
    },
}
# Where the old text names the wrong country, or says too little
DESCRIPTIONS = {
    "Angels Unawares": "Sculpture in Saint Peter's Square, Vatican City",
    "Cathedral of Our Lady Immaculate": "Roman Catholic cathedral in Monaco",
    "Chemin des Révoires": "Highest point in Monaco",
    "circus of Nero": "Ancient Roman circus on the site of today's Vatican City",
    "Domus Sanctae Marthae": "Guesthouse in Vatican City",
    "Fountains of St. Peter's Square": "Pair of fountains in Vatican City",
    "Vatican Hill": "Hill on which St. Peter's Basilica stands, in Vatican City",
    "Vatican obelisk": "Obelisk in Saint Peter's Square, Vatican City",
}
MAIN_PLACES = 50  # of a region in the atlas of a country, as in build_country_atlas.py


def rename(place: dict, slug: str) -> str:
    """The id of a place under another region: the part after the region stays"""
    old = place["regionSlug"]
    return f"{slug}-{place['id'].removeprefix(f'{old}-')}"


def as_main(place: dict, region: dict, slug: str, atlas: str) -> dict:
    """A lesser place as it is stored in the file of a region"""
    text = place["condition"]
    if atlas == "world":
        text = DESCRIPTIONS.get(place["name"]) or re.sub(r"(, | in )(Italy|France)$", "", text)
        text = place_text(text, region["name"], "world")
    main = {key: value for key, value in place.items() if key != "regionSlug" and (key != "aliases" or value)}
    return main | {
        "id": rename(place, slug),
        "location": f"{region['name']}, {region['nation']}",
        "condition": text,
        "summary": summary(place["name"], text),
    }


def as_extra(place: dict, slug: str, name: str, atlas: str) -> dict:
    return {"aliases": "", **place, "id": rename(place, slug), "regionSlug": slug, "condition": place_text(place["condition"], name, atlas)}


def patiently(action, *args) -> None:
    """Another program can hold a file for a moment. A half-written atlas is worse than a short wait"""
    for wait in (1, 2, 4, 8, None):
        try:
            return action(*args)
        except OSError as error:
            if wait is None:
                raise SystemExit(f"NOT COMPLETE, restore data with git and run this again: {error}") from error
            time.sleep(wait)


class Atlas:
    """The files of an atlas that hold places. Read once, changed in memory, written at the end"""

    def __init__(self, slug: str):
        self.slug, self.dir, self.regions, self.before = slug, DATA_DIR / slug, {}, {}
        self.index = read(self.dir / "regions_index.json")
        extras = read(self.dir / "extras.json")
        self.extras = [dict(zip(extras["fields"], row)) for row in extras["places"]]
        self.same = json.dumps(self.extras)

    def region(self, slug: str) -> dict:
        if slug not in self.regions:
            self.regions[slug] = read(self.dir / "regions" / f"{slug}.json")
            self.before[slug] = json.dumps(self.regions[slug])
        return self.regions[slug]

    def take(self, slug: str, wanted) -> list[dict]:
        """Take places out of a region, main and lesser ones"""
        doc = self.region(slug)
        mine = [place | {"regionSlug": slug} for place in doc["landmarks"]] + [row for row in self.extras if row["regionSlug"] == slug]
        found = [place for place in mine if wanted(place)]
        ids = {place["id"] for place in found}
        doc["landmarks"] = [place for place in doc["landmarks"] if place["id"] not in ids]
        self.extras = [row for row in self.extras if not (row["regionSlug"] == slug and row["id"] in ids)]
        return found

    def write(self) -> None:
        if json.dumps(self.extras) == self.same and all(json.dumps(doc) == self.before[slug] for slug, doc in self.regions.items()):
            return
        for slug, doc in self.regions.items():
            if json.dumps(doc) == self.before[slug]:
                continue
            doc["landmarks"].sort(key=lambda place: place["built"])  # stable: places of the same year keep their order
            entry = next(region for region in self.index["regions"] if region["slug"] == slug)
            entry["count"] = len(doc["landmarks"])
            entry["tagline"] = doc["tagline"] = re.sub(r"\d+(?= Notable)", str(entry["count"]), entry["tagline"])
            patiently(write, self.dir / "regions" / f"{slug}.json", doc)
        patiently(write, self.dir / "regions_index.json", self.index)
        patiently(write_extras, self.dir / "extras.json", self.extras)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    world = Atlas("world")
    atlases = [world]
    for slug, state in STATES.items():
        inside = set(state["inside"])
        country, country_name, region = state["around"]
        doc = world.region(slug)
        leaving = world.take(slug, lambda place: place["name"] not in inside)
        own = world.take(slug, lambda place: True)
        # Names repeat within a country, so a place must also be near
        west, south, east, north = state["bbox"]
        near = lambda place: place["name"] in inside and west - 0.002 < place["lng"] < east + 0.002 and south - 0.002 < place["lat"] < north + 0.002  # noqa: E731
        coming = world.take(country, near)
        doc["landmarks"] = [as_main(place, doc, slug, "world") for place in own + coming]
        doc |= {"camera": state["camera"], "bbox": state["bbox"], "description": f"Explore {len(own) + len(coming)} landmarks in {state['name']} in 3D."}
        missing = inside - {place["name"] for place in doc["landmarks"]}
        if missing:
            raise SystemExit(f"Nothing written: not found for {slug}: {', '.join(sorted(missing))}")
        world.extras += [as_extra(place, country, country_name, "world") for place in leaving]

        around = Atlas(country)
        atlases.append(around)
        its = around.region(region)
        gone = around.take(region, near)
        known = {place["wikipediaUrl"] for place in its["landmarks"]} | {row["wikipediaUrl"] for row in around.extras}
        new = [place for place in leaving if place["wikipediaUrl"] not in known]
        around.extras += [as_extra(place, region, its["name"], country) for place in new]
        rest = sorted((row for row in around.extras if row["regionSlug"] == region), key=lambda row: (-row["notability"], row["name"]))
        promoted = rest[: max(0, MAIN_PLACES - len(its["landmarks"]))]
        ids = {row["id"] for row in promoted}
        around.extras = [row for row in around.extras if row["id"] not in ids]
        its["landmarks"] += [as_main(row, its, region, country) for row in promoted]

        print(f"{state['name']}: {len(own)} stay, {len(coming)} come from {country_name}, {len(leaving)} go there")
        for place in sorted(doc["landmarks"], key=lambda place: -place["notability"]):
            print(f"  {place['notability']:>4} {place['id']}: {place['summary']}")
        print("  go:", "; ".join(f"{row['id']} ({row['condition']})" for row in world.extras[-len(leaving):] if leaving))
        print(f"  {its['name']}: {len(gone)} go, {len(new)} new, {len(promoted)} move up:", "; ".join(row["name"] for row in promoted))
    if args.dry_run:
        print("Dry run: nothing written")
        return
    for atlas in atlases:
        atlas.write()


if __name__ == "__main__":
    main()
