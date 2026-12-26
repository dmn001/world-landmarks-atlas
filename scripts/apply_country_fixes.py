"""Move places that are listed under a neighbouring country to their own, in the world atlas and in those of the countries.

The export sorted places by rough borders, so stadiums in Sochi came under Georgia and the centre of Macao under China. The
places to move are in data/country-fixes.json, by Wikipedia article. Each lies inside the borders of its new country (or
on its coast), and Wikidata names that country only. Not in the list: mountains, bridges and lakes that belong to both sides,
and places where the two do not agree. "text" is a new description, where the old one names the wrong country or repeats itself.

Disputed areas follow one rule, the position of the United Nations and most countries: Crimea is in Ukraine, the Golan Heights
in Syria, East Jerusalem with the Old City in Palestine and West Jerusalem in Israel. Descriptions of places in Jerusalem
name the city and no country, also those that stay where they are ("from" and "to" are the same).

    python scripts/apply_country_fixes.py [--dry-run]

Run it again after exporting the world atlas or building the atlases of countries. It can be run twice.
The atlases of the US and the UK have a list of their own: places leave them, but do not enter.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.parse
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_city_states import MAIN_PLACES, Atlas  # noqa: E402
from build_ocean_countries import DATA_DIR  # noqa: E402
from pipeline.naming import FULL_REGION_NAMES, REGION_ALIASES, place_text, summary  # noqa: E402

DAYS = ROOT / "static" / "days.json"
OWN_ATLAS = {"united-states-of-america": "us", "united-kingdom": "uk"}
WORLD_MAIN, WORLD_ALWAYS = 100, 70  # a country has at least so many main places if it can, and all from this notability on
NEAR_DEGREES = 0.2  # a place on the coast can lie just outside the outline of its region


def article(place: dict) -> str:
    return urllib.parse.unquote(place["wikipediaUrl"].split("/wiki/")[-1]).replace("_", " ")


def without_country(text: str, name: str) -> str:
    """Take off the country that the export added at the end"""
    names = {name, FULL_REGION_NAMES.get(name, name), *REGION_ALIASES.get(FULL_REGION_NAMES.get(name, name), [])}
    return re.sub(rf"(,| in)( the)? ({'|'.join(map(re.escape, names))})$", "", text)


def moved(place: dict, slug: str, region: dict, text: str) -> dict:
    """The place under its new region, with all that a main and a lesser place need"""
    return {"aliases": "", **place} | {
        "id": f"{slug}-{place['id'].removeprefix(place['regionSlug'] + '-')}",
        "regionSlug": slug,
        "location": f"{region['name']}, {region['nation']}",
        "condition": text,
        "summary": summary(place["name"], text),
    }


def put(atlas: Atlas, place: dict, main: bool) -> None:
    if main:
        own = {key: value for key, value in place.items() if key != "regionSlug" and (key != "aliases" or value)}
        atlas.region(place["regionSlug"])["landmarks"].append(own)
    else:
        atlas.extras.append(place)


def fill_up(atlas: Atlas, slug: str, size: int) -> list[str]:
    """The best lesser places take the free spots among the main ones"""
    doc = atlas.region(slug)
    rest = sorted((row for row in atlas.extras if row["regionSlug"] == slug), key=lambda row: (-row["notability"], row["name"]))
    chosen = rest[: max(0, size - len(doc["landmarks"]))]
    ids = {row["id"] for row in chosen}
    atlas.extras = [row for row in atlas.extras if row["id"] not in ids]
    for row in chosen:
        put(atlas, moved(row, slug, doc, row["condition"]), True)
    return [row["name"] for row in chosen]


def region_at(place: dict, shapes: dict) -> str | None:
    from shapely.geometry import Point

    spot = Point(place["lng"], place["lat"])
    slug = min(shapes, key=lambda name: shapes[name].distance(spot))
    return slug if shapes[slug].distance(spot) < NEAR_DEGREES else None


def main() -> None:
    from shapely.geometry import shape

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    fixes = json.loads((DATA_DIR / "country-fixes.json").read_text(encoding="utf-8"))
    world, atlases, shapes, ids = Atlas("world"), {}, {}, {}
    sizes = {slug: len(world.region(slug)["landmarks"]) for slug in {fix[key] for fix in fixes.values() for key in ("from", "to")}}
    taken = {p["id"] for region in world.index["regions"] for p in world.region(region["slug"])["landmarks"]} | {row["id"] for row in world.extras}
    done, touched = 0, set()
    of_a_day = {row["id"] for row in json.loads(DAYS.read_text(encoding="utf-8"))}  # these must be main places

    def atlas_of(country: str) -> Atlas | None:
        slug = OWN_ATLAS.get(country, country)
        if slug not in atlases and (DATA_DIR / slug / "regions_index.json").exists():
            atlases[slug] = Atlas(slug)
            borders = json.loads((DATA_DIR / slug / "borders.geojson").read_text(encoding="utf-8"))
            shapes[slug] = {f["properties"]["slug"]: shape(f["geometry"]).buffer(0) for f in borders["features"]}
        return atlases.get(slug)

    for title, fix in fixes.items():
        old, new = fix["from"], fix["to"]
        if old == new:
            for place in [*world.region(old)["landmarks"], *(row for row in world.extras if row["regionSlug"] == old)]:
                if article(place) == title and place["condition"] != fix["text"]:
                    place |= {"condition": fix["text"]} | ({"summary": summary(place["name"], fix["text"])} if "summary" in place else {})
                    done += 1
                    print(f"{old}: {place['name']} — {fix['text']}")
            continue
        found = world.take(old, lambda place: article(place) == title)
        if not found:
            there = [p for p in [*world.region(new)["landmarks"], *(r for r in world.extras if r["regionSlug"] == new)] if article(p) == title]
            if not there:
                raise SystemExit(f"Nothing written: {title} is neither under {old} nor under {new}")
            continue
        place, = found
        done += 1
        source, target = world.region(old), world.region(new)
        text = fix.get("text") or place_text(without_country(place["condition"], source["name"]), target["name"], "world")
        here = moved(place, new, target, text)
        while here["id"] in taken:  # there are two Plaza Hotels in the US
            here["id"] += "-2"
        taken.add(here["id"])
        ids[place["id"]] = here["id"], new
        lowest = min((p["notability"] for p in target["landmarks"]), default=0)
        was_main = "location" in place  # lesser places are stored without it
        main_place = (
            here["notability"] >= WORLD_ALWAYS or len(target["landmarks"]) < WORLD_MAIN
            or (was_main and here["notability"] >= lowest) or place["id"] in of_a_day
        )
        put(world, here, main_place)
        print(f"{old} -> {new}: {here['summary']}{'' if main_place else ' (lesser)'}")

        if left := atlas_of(old):
            for slug in [region["slug"] for region in left.index["regions"]]:
                if left.take(slug, lambda p: article(p) == title):
                    print(f"    leaves {left.slug}/{slug}")
                    touched.add((left.slug, slug))
        entered = atlas_of(new)
        if entered and entered.slug not in OWN_ATLAS.values():
            known = any(article(row) == title for row in entered.extras) or any(
                article(p) == title for region in entered.index["regions"] for p in entered.region(region["slug"])["landmarks"]
            )
            slug = None if known else region_at(here, shapes[entered.slug])
            if slug:
                doc = entered.region(slug)
                put(entered, moved({**here, "regionSlug": new}, slug, doc, place_text(text, doc["name"], entered.slug)), False)
                print(f"    enters {entered.slug}/{slug}")
                touched.add((entered.slug, slug))

    for slug, size in sizes.items():
        if up := fill_up(world, slug, min(size, WORLD_MAIN)):
            print(f"{slug}: {', '.join(up)} move up")
    for atlas in atlases.values():
        if atlas.slug in OWN_ATLAS.values():
            continue
        for region in atlas.index["regions"]:  # the best 50 of each region are its main places
            if (atlas.slug, region["slug"]) not in touched:
                continue
            doc = atlas.region(region["slug"])
            best = sorted([p["notability"] for p in doc["landmarks"]] + [r["notability"] for r in atlas.extras if r["regionSlug"] == region["slug"]], reverse=True)[:MAIN_PLACES]
            if best and len(doc["landmarks"]) >= MAIN_PLACES:
                for low in sorted((p for p in doc["landmarks"] if p["notability"] < best[-1]), key=lambda p: p["notability"]):
                    doc["landmarks"].remove(low)
                    atlas.extras.append({"aliases": "", **low, "regionSlug": region["slug"]})
            if up := fill_up(atlas, region["slug"], MAIN_PLACES):
                print(f"{atlas.slug}/{region['slug']}: {', '.join(up)} move up")

    for atlas in (world, *atlases.values()):
        every = Counter([p["id"] for doc in atlas.regions.values() for p in doc["landmarks"]] + [row["id"] for row in atlas.extras])
        if double := [name for name, count in every.items() if count > 1]:
            raise SystemExit(f"Nothing written: these ids would exist twice in {atlas.slug}: {', '.join(sorted(double))}")
    print(f"{done} of {len(fixes)} places move")
    if args.dry_run or not done:
        print("Nothing written")
        return
    for atlas in (world, *atlases.values()):
        for slug in [slug for slug, doc in atlas.regions.items() if not doc["landmarks"] and atlas.slug == "world"]:
            print(f"note: {slug} has no main place left")
        atlas.write()
    days = DAYS.read_text(encoding="utf-8")
    for old_id, (new_id, slug) in ids.items():
        days = re.sub(rf'("id": )"{re.escape(old_id)}"(, "name": "(?:[^"\\]|\\.)*", "region": )"[^"]*"', rf'\1"{new_id}"\2"{slug}"', days)
    DAYS.write_text(days, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
