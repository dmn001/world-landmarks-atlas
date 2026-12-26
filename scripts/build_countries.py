"""Collect the facts for the card of a country into static/countries.json, from Wikidata (CC0) and Wikimedia Commons, and the
population from the World Bank (CC BY 4.0) where it has one.

For each country and territory of the world atlas: its full name, article, flag, capital, population with its year, official
languages, currency, and a recording of its anthem with maker and licence. The introduction is not stored: the app asks
Wikipedia for it, as for places. Numbers of Wikidata come from Natural Earth. What Wikidata has wrong, or what needs a
word of explanation, is in OWN and STATUS below.

    python scripts/build_countries.py --borders ne_10m_admin_0_countries_lakes.geojson [--dry-run]

It asks Wikidata and Commons for 50 at a time, and takes about a minute.
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORLD_BANK = "https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?format=json&mrnev=1&per_page=400"
OUT = ROOT / "static" / "countries.json"
AGENT = "PictureAtlas/1.0 (https://pictureatlas.pages.dev)"
FREE = re.compile(r"public domain|^PD|CC0|CC[ -]BY(?:[ -]SA)?[ -]\d|^CC BY|GFDL|free|attribution|copyrighted free use", re.I)
QIDS = {"gibraltar": "Q1410", "palestine": "Q219060"}  # added by hand, or the region instead of the state in Natural Earth

# What Wikidata lacks or has in a way that needs a word of explanation
CAPITALS = {
    "benin": "Porto-Novo (government in Cotonou)", "bolivia": "Sucre (government in La Paz)", "eswatini": "Mbabane and Lobamba", "germany": "Berlin", "hong-kong": None, "macao": None,
    "israel": "Jerusalem (most countries have their embassy in Tel Aviv)", "palestine": "Claims East Jerusalem; government in Ramallah",
    "montserrat": "Brades (Plymouth was buried by a volcano)", "south-africa": "Pretoria, Cape Town and Bloemfontein",
    "sri-lanka": "Sri Jayawardenepura Kotte (largest city: Colombo)", "yemen": "Sanaa (government in Aden)",
}
NAMES = {"ireland": "Ireland", "st-martin": "Saint Martin", "guernsey": "Guernsey", "indian-ocean-ter": "Indian Ocean Territories", "land": "Åland"}  # else the title of the article
LANGUAGES = {
    "united-states-of-america": ["English"], "norway": ["Norwegian", "Sámi"], "uruguay": ["Spanish"], "guinea": ["French"], "north-korea": ["Korean"],
    "philippines": ["Filipino", "English"], "antigua-and-barb": ["English"], "taiwan": ["Mandarin", "Taiwanese Hokkien", "Hakka", "Formosan languages"],
}
PLAIN = {  # simpler names for what Wikidata calls
    "Putonghua": "Standard Chinese", "Modern Greek": "Greek", "British English": "English", "Standard Algerian Berber": "Tamazight",
    "Standard Moroccan Tamazight": "Tamazight", "Maldivian": "Dhivehi", "Bangla": "Bengali", "bir": "birr", "Nuevo sol": "sol", "peso": "Mexican peso",
    "Argentine convertible peso": "Argentine peso", "CFP Franc": "CFP franc", "Zambian Kwacha": "Zambian kwacha", "Vanuatu vatus": "vatu",
    "sovereign bolivar": "bolívar", "Turkmenistan new manat": "Turkmen manat", "United States dollar": "US dollar", "United Arab Emirates dirham": "UAE dirham",
}
MONEY = {
    "marshall-is": ["US dollar"], "w-sahara": ["Moroccan dirham"], "el-salvador": ["US dollar"], "france": ["euro"], "timor-leste": ["US dollar"],
    "zimbabwe": ["Zimbabwe Gold", "US dollar"], "macao": ["Macanese pataca"], "kiribati": ["Australian dollar"], "tuvalu": ["Australian dollar"], "niue": ["New Zealand dollar"],
}
# Recordings that are on Commons but not yet on Wikidata, and better names
KING = "United States Navy Band - God Save the Queen.ogg"
SOUNDS = {
    **dict.fromkeys(("united-kingdom", "anguilla", "bermuda", "british-virgin-is", "cayman-is", "falkland-is", "gibraltar", "guernsey", "jersey", "montserrat", "turks-and-caicos-is"), ("God Save the King", KING)),
    **dict.fromkeys(("china", "hong-kong", "macao"), ("March of the Volunteers", "March of the Volunteers instrumental.ogg")),
    "san-marino": ("Inno Nazionale della Repubblica", True), "south-africa": ("National Anthem of South Africa", True),
    "germany": ("Deutschlandlied (third verse)", True), "venezuela": ("Gloria al Bravo Pueblo", True), "paraguay": ("National Anthem of Paraguay", True),
    "american-samoa": ("Amerika Samoa", None), "denmark": ("Der er et yndigt land", None), "malawi": ("Mulungu dalitsa Malaŵi", None),
    "mexico": ("National Anthem of Mexico", None), "antigua-and-barb": ("Fair Antigua, We Salute Thee", None),
    "bhutan": ("Druk Tsenden", "National Anthem of Bhutan “Druk tsendhen”.ogg"), "burkina-faso": ("Ditanyè", "National anthem of Burkina Faso.oga"),
    "c-te-d-ivoire": ("L'Abidjanaise", "United States Navy Band - National Anthem of Côte D'Ivoire \"L'Abidjanaise\".ogg"),
    "gambia": ("For The Gambia Our Homeland", "For The Gambia Our Homeland (instrumental).ogg"), "greenland": ("Nuna asiilasooq", "Nuna Asiilasooq.wav"),
    "guam": ("Stand Ye Guamanians", "Stand Ye Guamanians.oga"), "iraq": ("Mawtini", "Iraqi national anthem, performed by the U.S. Navy Band.wav"),
    "kiribati": ("Kunan Kiribati", "Kiribati Anthem Performed by US Navy Band.oga"), "moldova": ("Limba noastră", "Imnul Republicii Moldova US NAVY.ogg"),
    "new-caledonia": ("Soyons unis, devenons frères", "Soyons unis, devenons frères.opus"), "palau": ("Belau rekid", "Belau rekid (instrumental).oga"),
    "palestine": ("Fida'i", "Fedai.ogg"), "papua-new-guinea": ("O Arise, All You Sons", "O Arise, All You Sons (instrumental).ogg"),
    "portugal": ("A Portuguesa", "A Portuguesa.ogg"), "samoa": ("The Banner of Freedom", "Samoa Tulaʻi.ogg"),
    "senegal": ("Le Lion rouge", "National Anthem of Senegal.ogg"), "somaliland": ("Samo ku waar", "Samo ku waar - Anthem of Somaliland (Instrumental).ogg"),
    "spain": ("Marcha Real", "Marcha Real-Royal March by US Navy Band.ogg"),
    "trinidad-and-tobago": ("Forged from the Love of Liberty", "Forged from the Love of Liberty (instrumental).ogg"),
    "tuvalu": ("Tuvalu mo te Atua", "Tuvalu mo te Atua MIDI.wav"), "ukraine": ("Shche ne vmerla Ukrainy", "National anthem of Ukraine, instrumental.oga"),
}
STATUS = {
    "falkland-is": "British territory, also claimed by Argentina.", "gibraltar": "British territory, also claimed by Spain.",
    "kosovo": "Declared independence from Serbia in 2008. More than 100 countries recognise it; Serbia and the UN do not.",
    "n-cyprus": "Only Turkey recognises it. The UN and all other countries see it as part of Cyprus.",
    "palestine": "Recognised by most countries, and an observer state at the UN. Much of it is under Israeli occupation.",
    "siachen-glacier": "Controlled by India and claimed by Pakistan. Only soldiers live here.",
    "somaliland": "Has governed itself since 1991. Almost all countries see it as part of Somalia.",
    "taiwan": "Governs itself, but China claims it. Few countries officially recognise it.",
    "w-sahara": "Mostly controlled by Morocco, and claimed by the Sahrawi Republic. The UN sees its status as unsettled.",
}
BELONGS = {  # else "Territory of ..."
    **dict.fromkeys(("guernsey", "jersey", "isle-of-man"), "Crown Dependency, not part of the United Kingdom"),
    **dict.fromkeys(("hong-kong", "macao"), "Special administrative region of China"),
    **dict.fromkeys(("aruba", "cura-ao", "sint-maarten"), "Self-governing, in the Kingdom of the Netherlands"),
    **dict.fromkeys(("faeroe-is", "greenland"), "Self-governing, in the Kingdom of Denmark"),
    **dict.fromkeys(("cook-is", "niue"), "Self-governing, in free association with New Zealand"),
    "land": "Self-governing region of Finland", "indian-ocean-ter": "Christmas Island and the Cocos (Keeling) Islands, of Australia",
    "falkland-is": None, "gibraltar": None, "palestine": None, "siachen-glacier": None,
}
NO_FACTS = {"siachen-glacier", "indian-ocean-ter"}  # not one thing on Wikidata


def ask(host: str, **query) -> dict:
    url = f"https://{host}/w/api.php?format=json&maxlag=5&{urllib.parse.urlencode(query)}"
    for wait in (2, 5, 10, None):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=60) as answer:
                doc = json.loads(answer.read())
            if "error" not in doc:
                return doc
            problem = doc["error"].get("info")
        except OSError as error:
            problem = error
        if wait is None:
            raise SystemExit(f"Nothing written: {host} does not answer: {problem}")
        time.sleep(wait)


def entities(ids: list[str], props: str) -> dict:
    found = {}
    ids = sorted(set(ids))
    for i in range(0, len(ids), 50):
        found |= ask("www.wikidata.org", action="wbgetentities", ids="|".join(ids[i:i + 50]), props=props, languages="en", sitefilter="enwiki")["entities"]
        time.sleep(0.3)
    return found


def best(claims: dict, prop: str) -> list:
    """The values that hold now: the preferred ones if there are any, and none that have ended"""
    rows = [c for c in claims.get(prop, []) if c["rank"] != "deprecated" and "P582" not in c.get("qualifiers", {}) and c["mainsnak"].get("datavalue")]
    return [c for c in rows if c["rank"] == "preferred"] or rows


def value(claim: dict):
    return claim["mainsnak"]["datavalue"]["value"]


def year(claim: dict) -> int:
    times = claim.get("qualifiers", {}).get("P585", [])
    return int(times[0]["datavalue"]["value"]["time"][1:5]) if times and times[0].get("datavalue") else 0


def commons_path(name: str) -> str:
    """Where Commons keeps a file: a folder from its checksum, then the name, as in data/photos.json"""
    name = name.replace(" ", "_")
    sum_ = hashlib.md5(name.encode()).hexdigest()
    return f"{sum_[:2]}/{urllib.parse.quote(name)}"


def files(names: list[str]) -> dict:
    """Address, maker and licence of files on Commons"""
    found = {}
    names = sorted(set(names))
    for i in range(0, len(names), 50):
        doc = ask("commons.wikimedia.org", action="query", titles="|".join(f"File:{n}" for n in names[i:i + 50]), prop="videoinfo", viprop="url|size|extmetadata|derivatives", redirects=1)["query"]
        back = {row["to"]: row["from"] for key in ("normalized", "redirects") for row in doc.get(key, [])}
        for page in doc["pages"].values():
            info = page.get("videoinfo", [None])[0]
            if not info:
                continue
            meta = info.get("extmetadata", {})
            text = lambda key: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", meta.get(key, {}).get("value", "")))).strip()  # noqa: E731
            row = {
                "url": info["url"].split("?")[0], "page": info["descriptionurl"], "seconds": round(info.get("duration") or 0),
                "licence": text("LicenseShortName"), "maker": text("Artist")[:80],
                "mp3": next((d["src"].split("?")[0] for d in info.get("derivatives", []) if d.get("type", "").startswith("audio/mpeg")), None),
            }
            title = page["title"]
            for _ in range(3):
                found[title.removeprefix("File:")] = row
                title = back.get(title, title)
        time.sleep(0.3)
    return found


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--borders", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    index = json.loads((ROOT / "data" / "world" / "regions_index.json").read_text(encoding="utf-8"))["regions"]
    earth = {f["properties"]["NAME"]: f["properties"] for f in json.loads(args.borders.read_bytes())["features"]}
    qids = {r["slug"]: QIDS.get(r["slug"]) or earth.get(r["name"], {}).get("WIKIDATAID") for r in index}
    print("no number:", [s for s, q in qids.items() if not q])
    people = entities([q for q in qids.values() if q], "claims|labels|sitelinks")
    print(len(people), "countries read", flush=True)
    words = [value(c)["id"] for e in people.values() for p in ("P36", "P37", "P38") for c in best(e.get("claims", {}), p)]
    anthems = [value(c)["id"] for e in people.values() for c in best(e.get("claims", {}), "P85")]
    named = entities(words, "labels") | entities(anthems, "labels|claims")
    print(len(named), "names read", flush=True)
    label = lambda q: named[q].get("labels", {}).get("en", {}).get("value", q)  # noqa: E731
    sounds = {slug: (name, [file] if isinstance(file, str) else []) for slug, (name, file) in SOUNDS.items()}
    for slug, q in qids.items():
        for claim in best(people.get(q, {}).get("claims", {}), "P85"):
            anthem = value(claim)["id"]
            name, recordings = sounds.get(slug, (label(anthem), []))
            if (name == label(anthem) or SOUNDS.get(slug, (0, 0))[1] is True) and not recordings:
                sounds[slug] = (name, [value(c) for c in best(named[anthem].get("claims", {}), "P51")])
    on_commons = files([n for _, names in sounds.values() for n in names])

    with urllib.request.urlopen(urllib.request.Request(WORLD_BANK, headers={"User-Agent": AGENT}), timeout=60) as answer:
        counted = {row["countryiso3code"]: [row["value"], int(row["date"])] for row in json.loads(answer.read())[1] if row["value"]}
    print(len(counted), "populations read", flush=True)

    rows, silent = {}, []
    for region in index:
        slug = region["slug"]
        e, about = people.get(qids[slug], {}), earth.get(region["name"], {})
        claims = {} if slug in NO_FACTS else e.get("claims", {})
        counts = [c for c in claims.get("P1082", []) if c["rank"] != "deprecated" and c["mainsnak"].get("datavalue") and "P518" not in c.get("qualifiers", {})]
        latest = max(counts, key=lambda c: (year(c), c["rank"] == "preferred"), default=None)
        plain = lambda c: PLAIN.get(label(value(c)["id"]), label(value(c)["id"]))  # noqa: E731
        languages = LANGUAGES.get(slug) or list(dict.fromkeys(plain(c) for c in best(claims, "P37")))
        capital = CAPITALS.get(slug, " and ".join(dict.fromkeys(label(value(c)["id"]) for c in best(claims, "P36"))))
        flag = next((value(c) for c in best(claims, "P41")), None)
        owner = about.get("SOVEREIGNT")
        belongs = BELONGS.get(slug, f"Territory of {'the ' if owner in ('United Kingdom', 'United States of America') else ''}{owner}" if owner and owner != about.get("ADMIN") else None)
        name, names = sounds.get(slug, (None, []))
        free = [on_commons[n] for n in names if n in on_commons and FREE.search(on_commons[n]["licence"])]
        good = next((f for f in free if 25 <= f["seconds"] <= 240), free[0] if free else None)
        if not good:
            silent.append(slug)
        title = e.get("sitelinks", {}).get("enwiki", {}).get("title")
        rows[slug] = {key: found for key, found in {
            "name": NAMES.get(slug) or re.sub(r" \(.*\)$", "", title or region["name"]),
            "article": title, "status": STATUS.get(slug), "belongs": belongs,
            "flag": commons_path(flag) if flag else None, "capital": capital or None,
            "people": counted.get(about.get("ISO_A3_EH") or about.get("ISO_A3")) or ([int(float(value(latest)["amount"])), year(latest)] if latest and slug not in {"antarctica", *NO_FACTS} else None),
            "area": region.get("area"), "languages": languages[:4] or None, "moreLanguages": max(0, len(languages) - 4) or None,
            "money": MONEY.get(slug) or list(dict.fromkeys(plain(c) for c in best(claims, "P38")))[:2] or None,
            "anthem": {"name": name, "seconds": good["seconds"], "url": good["mp3"] or good["url"], "page": good["page"], "maker": good["maker"], "licence": good["licence"]} if good else None,
        }.items() if found}
    print(len(rows), "countries;", sum("flag" in r for r in rows.values()), "flags;", sum("anthem" in r for r in rows.values()), "anthems. Without:", ", ".join(silent))
    if args.dry_run:
        print("Dry run: nothing written")
        return
    text = ",\n".join(f"{json.dumps(slug)}: {json.dumps(row, ensure_ascii=False, separators=(',', ':'))}" for slug, row in rows.items())
    args.out.write_text("{\n" + text + "\n}\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
