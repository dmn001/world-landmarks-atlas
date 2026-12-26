import json
import math
import os
import re
from collections import Counter
from pathlib import Path
from urllib.parse import unquote
from flask import Flask, jsonify, render_template, send_file

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"

app = Flask(__name__)
app.config["TEMPLATES_AUTO_RELOAD"] = True

_CACHE = {}

ATLAS_CONFIG = {
    "world": {
        "title": "Picture Atlas",
        "unit": "country",
        "unitPlural": "countries and territories",
        "groups": ["Europe", "Asia", "Africa", "North America", "South America", "Oceania", "Antarctica"],
        "allSlug": "all-world",
        "allName": "All World",
        "allCamera": {"center": [12.0, 26.0], "zoom": 1.85, "pitch": 25, "bearing": 0},
        "groupCameras": {
            "Europe": {"center": [14.0, 50.0], "zoom": 3.7, "pitch": 38, "bearing": 0},
            "Asia": {"center": [95.0, 32.0], "zoom": 2.9, "pitch": 34, "bearing": 0},
            "Africa": {"center": [20.0, 4.0], "zoom": 2.8, "pitch": 32, "bearing": 0},
            "North America": {"center": [-96.0, 40.0], "zoom": 2.9, "pitch": 34, "bearing": 0},
            "South America": {"center": [-60.0, -18.0], "zoom": 2.9, "pitch": 34, "bearing": 0},
            "Oceania": {"center": [140.0, -24.0], "zoom": 3.4, "pitch": 36, "bearing": 0},
            "Antarctica": {"center": [-125.0, -76.0], "zoom": 1.7, "pitch": 0, "bearing": 0},
        },
        "timelineStops": [
            {"pos": 0, "year": -3500, "label": "3500 BC"},
            {"pos": 170, "year": 500, "label": "500 AD"},
            {"pos": 370, "year": 1500, "label": "1500"},
            {"pos": 560, "year": 1800, "label": "1800"},
            {"pos": 780, "year": 1945, "label": "1945"},
            {"pos": 1000, "year": 2026, "label": "Present"},
        ],
        "eras": [
            {"id": "ancient", "name": "Ancient & Classical", "start": -3500, "end": 500, "label": "3500 BC–500 AD", "summary": "Pyramids, megaliths, classical temples, amphitheatres, and early civilizations."},
            {"id": "medieval", "name": "Medieval & Dynastic", "start": 501, "end": 1500, "label": "501–1500", "summary": "Cathedrals, castles, grand mosques, temple complexes, and fortress cities."},
            {"id": "renaissance", "name": "Renaissance & Imperial", "start": 1501, "end": 1800, "label": "1501–1800", "summary": "Royal palaces, Baroque domes, Mughal monuments, and colonial architecture."},
            {"id": "industrial", "name": "Industrial & Belle Époque", "start": 1801, "end": 1945, "label": "1801–1945", "summary": "Iron towers, suspension bridges, grand museums, and early skyscrapers."},
            {"id": "modern", "name": "Modern & Natural Wonders", "start": 1946, "end": 2026, "label": "1946–Present", "summary": "Contemporary architectural icons, cultural venues, and natural wonders."},
        ],
    },
    "us": {
        "title": "United States",
        "unit": "state",
        "unitPlural": "States & DC",
        "groups": ["Northeast", "Midwest", "South", "West"],
        "allSlug": "all-us",
        "allName": "All United States",
        "allCamera": {"center": [-96.5, 38.8], "zoom": 3.7, "pitch": 38, "bearing": 0},
        "groupCameras": {
            "Northeast": {"center": [-73.8, 42.3], "zoom": 5.6, "pitch": 44, "bearing": 0},
            "Midwest": {"center": [-89.5, 42.0], "zoom": 4.8, "pitch": 42, "bearing": 0},
            "South": {"center": [-88.0, 33.2], "zoom": 4.7, "pitch": 42, "bearing": 0},
            "West": {"center": [-115.0, 40.2], "zoom": 4.4, "pitch": 44, "bearing": 0},
        },
        "timelineStops": [
            {"pos": 0, "year": -1500, "label": "Pre-1492"},
            {"pos": 170, "year": 1492, "label": "1492"},
            {"pos": 360, "year": 1800, "label": "1800"},
            {"pos": 580, "year": 1900, "label": "1900"},
            {"pos": 800, "year": 1959, "label": "1959"},
            {"pos": 1000, "year": 2026, "label": "Present"},
        ],
        "eras": [
            {"id": "ancient", "name": "Pre-Columbian", "start": -3000, "end": 1492, "label": "Pre-1492", "summary": "Cliff dwellings, earthen mounds, and Indigenous heritage sites."},
            {"id": "colonial", "name": "Colonial & Founding", "start": 1493, "end": 1800, "label": "1493–1800", "summary": "Spanish missions, colonial forts, and Revolutionary War landmarks."},
            {"id": "frontier", "name": "19th c. & Frontier", "start": 1801, "end": 1900, "label": "1801–1900", "summary": "Civil War battlefields, pioneering bridges, lighthouses, and monuments."},
            {"id": "industrial", "name": "Early 20th Century", "start": 1901, "end": 1959, "label": "1901–1959", "summary": "Art Deco skyscrapers, iconic dams, golden-age bridges, and national parks."},
            {"id": "modern", "name": "Modern & Natural Parks", "start": 1960, "end": 2026, "label": "1960–Present", "summary": "Space-age icons, contemporary towers, museums, and America's great parks."},
        ],
    },
    "uk": {
        "title": "United Kingdom",
        "unit": "county",
        "unitPlural": "Counties",
        "groups": ["England", "Scotland", "Wales", "Northern Ireland"],
        "allSlug": "all-uk",
        "allName": "All United Kingdom",
        "allCamera": {"center": [-2.85, 54.45], "zoom": 5.35, "pitch": 42, "bearing": 0},
        "groupCameras": {
            "England": {"center": [-1.75, 52.75], "zoom": 6.1, "pitch": 44, "bearing": 0},
            "Scotland": {"center": [-4.1, 56.95], "zoom": 6.2, "pitch": 46, "bearing": 0},
            "Wales": {"center": [-3.75, 52.4], "zoom": 7.4, "pitch": 48, "bearing": 0},
            "Northern Ireland": {"center": [-6.75, 54.62], "zoom": 7.9, "pitch": 48, "bearing": 0},
        },
        "timelineStops": [
            {"pos": 0, "year": -2500, "label": "2500 BC"},
            {"pos": 170, "year": 850, "label": "850 AD"},
            {"pos": 360, "year": 1300, "label": "1300"},
            {"pos": 540, "year": 1600, "label": "1600"},
            {"pos": 740, "year": 1837, "label": "1837"},
            {"pos": 880, "year": 1919, "label": "1919"},
            {"pos": 1000, "year": 2026, "label": "Present"},
        ],
        "eras": [
            {"id": "ancient", "name": "Prehistoric & Roman", "start": -3500, "end": 1000, "label": "3500 BC–1000", "summary": "Neolithic stone circles, henges, hillforts, and Roman forts."},
            {"id": "medieval", "name": "Medieval & Castles", "start": 1001, "end": 1605, "label": "1001–1605", "summary": "Norman keeps, gothic cathedrals, monastic abbeys, and Tudor strongholds."},
            {"id": "georgian", "name": "Baronial & Georgian", "start": 1606, "end": 1836, "label": "1606–1836", "summary": "Country estates, Palladian palaces, lighthouses, and pioneering bridges."},
            {"id": "victorian", "name": "Victorian & Industrial", "start": 1837, "end": 1918, "label": "1837–1918", "summary": "Railway viaducts, grand civic architecture, piers, and museums."},
            {"id": "modern", "name": "Modern & Natural Icons", "start": 1919, "end": 2026, "label": "1919–Present", "summary": "Contemporary architectural landmarks and timeless natural wonders."},
        ],
    },
    "vegas": {
        "title": "Las Vegas Strip",
        "unit": "strip",
        "unitPlural": "Resorts & Landmarks",
        "groups": [],
        "allSlug": "strip",
        "allName": "Las Vegas Strip (1941–2028)",
        "allCamera": {"center": [-115.1715, 36.1155], "zoom": 14.7, "pitch": 58, "bearing": 0},
        "groupCameras": {},
        "timelineStops": [
            {"pos": 0, "year": 1941, "label": "1941"},
            {"pos": 160, "year": 1955, "label": "1955"},
            {"pos": 333, "year": 1970, "label": "1970"},
            {"pos": 552, "year": 1989, "label": "1989"},
            {"pos": 678, "year": 2000, "label": "2000"},
            {"pos": 793, "year": 2010, "label": "2010"},
            {"pos": 1000, "year": 2028, "label": "2028"},
        ],
        "eras": [],
    },
}

# Countries split by scripts/build_country_atlas.py. They use the periods of the world atlas.
SPLIT_ATLASES = sorted(path.parent.name for path in DATA_DIR.glob("*/atlas.json"))
for _atlas in SPLIT_ATLASES:
    ATLAS_CONFIG[_atlas] = {
        "timelineStops": ATLAS_CONFIG["world"]["timelineStops"],
        "eras": ATLAS_CONFIG["world"]["eras"],
        **json.loads((DATA_DIR / _atlas / "atlas.json").read_text(encoding="utf-8")),
    }


def get_regions_dir(atlas):
    if atlas == "uk":
        return DATA_DIR / "uk" / "counties"
    return DATA_DIR / atlas / "regions"


def get_index_list(atlas):
    key = f"index:{atlas}"
    if key in _CACHE:
        return _CACHE[key]
    if atlas == "vegas":
        data = load_vegas_raw()
        res = [{"slug": "strip", "name": "Las Vegas Strip", "nation": "Nevada, USA", "count": len(data["hotels"])}]
        _CACHE[key] = res
        return res
    idx_file = DATA_DIR / "uk" / "counties_index.json" if atlas == "uk" else DATA_DIR / atlas / "regions_index.json"
    if not idx_file.exists():
        return []
    raw = json.loads(idx_file.read_text(encoding="utf-8"))
    items = raw.get("counties") if atlas == "uk" else raw.get("regions", [])
    # Counts include the extra places that load when the map is zoomed in.
    extra_counts = count_extras_by_region(atlas)
    items = [{**r, "count": r.get("count", 0) + extra_counts[r["slug"]]} for r in items]
    _CACHE[key] = items
    return items


def load_all_landmarks(atlas):
    key = f"all:{atlas}"
    if key in _CACHE:
        return _CACHE[key]
    reg_dir = get_regions_dir(atlas)
    combined = []
    if reg_dir.exists():
        for p in sorted(reg_dir.glob("*.json")):
            doc = json.loads(p.read_text(encoding="utf-8"))
            r_slug = doc["slug"]
            r_name = doc["name"]
            r_group = doc.get("nation", "")
            for item in doc.get("landmarks", []):
                entry = dict(item)
                entry["regionSlug"] = r_slug
                entry["regionName"] = r_name
                entry["groupName"] = r_group
                if atlas == "uk" and entry.get("era") == "baronial":
                    entry["era"] = "georgian"
                combined.append(entry)
    combined.sort(key=lambda x: (x["built"], x["name"]))
    _CACHE[key] = combined
    return combined


# Extra places are served in 5-degree squares. Keep in sync with build-worker-assets.mjs and app.js
EXTRA_TILE_DEGREES = 5


def load_extra_tiles(atlas):
    """Extra places by tile key; the app fetches a tile only when the map is zoomed in on it."""
    key = f"extras:{atlas}"
    if key in _CACHE:
        return _CACHE[key]
    path = DATA_DIR / atlas / "extras.json"
    doc = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"fields": [], "places": []}
    fields, tiles = doc["fields"], {}
    for row in doc["places"]:
        place = dict(zip(fields, row))
        x = min(71, math.floor((place["lng"] + 180) / EXTRA_TILE_DEGREES))
        y = min(35, math.floor((place["lat"] + 90) / EXTRA_TILE_DEGREES))
        tiles.setdefault(f"{x}_{y}", []).append(row)
    _CACHE[key] = (fields, tiles)
    return _CACHE[key]


def load_photos():
    """Photo address by article title, collected by scripts/build_photos.py"""
    if "photos" not in _CACHE:
        path = DATA_DIR / "photos.json"
        _CACHE["photos"] = json.loads(path.read_text(encoding="utf-8"))["photos"] if path.exists() else {}
    return _CACHE["photos"]


def photo_of(url):
    """Stored photo address of an article, "" if it has no photo, or None if that is not known"""
    if not url or "/wiki/" not in url or "Special:Search" in url:
        return None
    return load_photos().get(unquote(url.split("/wiki/")[1]).replace("_", " "))


def count_extras_by_region(atlas):
    fields, tiles = load_extra_tiles(atlas)
    return Counter(dict(zip(fields, row))["regionSlug"] for rows in tiles.values() for row in rows)


def load_vegas_raw():
    path = DATA_DIR / "vegas" / "hotels.json"
    return json.loads(path.read_text(encoding="utf-8"))


def load_vegas_region():
    raw = load_vegas_raw()
    landmarks = []
    for h in raw["hotels"]:
        is_lm = bool(h.get("isLandmark") or h.get("category") == "landmark")
        closed = h.get("closed")
        if h["status"] == "upcoming":
            yr_disp = f"Est. {h['opened']}"
        elif closed:
            yr_disp = f"{h['opened']}–{closed}"
        else:
            yr_disp = str(h["opened"])
        # Rank Vegas icons cleanly by prominence/room count + landmark bonus
        notability = 20 + (15 if is_lm else 0) + min(25, int((h.get("rooms") or 0) / 220))
        if h["id"] in ("bellagio", "caesars-palace", "sphere", "strat", "flamingo", "venetian", "mgm-grand", "luxor", "wynn", "mirage", "welcome-sign"):
            notability += 25
        landmarks.append({
            "id": h["id"],
            "name": h["name"],
            "built": h["opened"],
            "closed": closed,
            "yearDisplay": yr_disp,
            "ruinedYear": closed,
            "status": h["status"],
            "category": h["category"],
            "isLandmark": is_lm,
            "era": h["era"],
            "lat": h["lat"],
            "lng": h["lng"],
            "location": h.get("address", "Las Vegas Blvd S"),
            "condition": h.get("fate", ""),
            "rooms": h.get("rooms"),
            "replaces": h.get("replaces"),
            "replacedBy": h.get("replacedBy"),
            "summary": h["summary"],
            "wikipediaUrl": h.get("wikipediaUrl"),
            "regionSlug": "strip",
            "regionName": "Las Vegas Strip",
            "groupName": "Nevada, USA",
            "notability": notability,
        })
    landmarks.sort(key=lambda x: (x["built"], x["name"]))
    return {
        "atlas": "vegas",
        "slug": "strip",
        "name": "Las Vegas Strip",
        "group": "Nevada, USA",
        "isOverview": False,
        "tagline": f"Past & Present Resorts & Landmarks · {len(landmarks)} Sites (1941–2028)",
        "camera": ATLAS_CONFIG["vegas"]["allCamera"],
        "eras": raw["eras"],
        "landmarks": landmarks,
        "total": len(landmarks),
    }


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/atlas/search-index")
def api_atlas_search_index():
    key = "global:search-index"
    if key in _CACHE:
        return jsonify(_CACHE[key])
    rows = []
    # Places in a country's own atlas are found once, there, not again under World
    copied = {
        (lm["name"], lm["lat"], lm["lng"])
        for atlas in ("us", "uk", *SPLIT_ATLASES)
        for lm in load_all_landmarks(atlas)
    }
    for atlas in ATLAS_CONFIG:
        if atlas == "vegas":
            continue
        for lm in load_all_landmarks(atlas):
            if atlas == "world" and (lm["name"], lm["lat"], lm["lng"]) in copied:
                continue
            rows.append([
                atlas,
                lm["regionSlug"],
                lm["regionName"],
                lm["id"],
                lm["name"],
                lm.get("yearDisplay", str(lm.get("built", ""))),
                lm.get("category", ""),
                lm.get("notability", 1),
                *([None, None, lm["aliases"]] if lm.get("aliases") else []),
            ])
    for lm in load_vegas_region()["landmarks"]:
        rows.append([
            "vegas",
            "strip",
            "Las Vegas Strip",
            lm["id"],
            lm["name"],
            lm.get("yearDisplay", str(lm.get("built", ""))),
            lm.get("category", ""),
            lm.get("notability", 1),
        ])
    # The world extras cover the other atlases too. Coordinates tell the app which tile to load.
    region_names = {r["slug"]: r["name"] for r in get_index_list("world")}
    fields, tiles = load_extra_tiles("world")
    for tile in tiles.values():
        for row in tile:
            lm = dict(zip(fields, row))
            if (lm["name"], lm["lat"], lm["lng"]) in copied:
                continue
            rows.append([
                "world",
                lm["regionSlug"],
                region_names.get(lm["regionSlug"], ""),
                lm["id"],
                lm["name"],
                lm["yearDisplay"],
                lm["category"],
                lm["notability"],
                lm["lat"],
                lm["lng"],
                *([lm["aliases"]] if lm.get("aliases") else []),
            ])
    rows.sort(key=lambda r: (-r[7], r[4]))
    _CACHE[key] = rows
    return jsonify(rows)


@app.route("/api/atlas/<atlas>/meta")
def api_atlas_meta(atlas):
    if atlas not in ATLAS_CONFIG:
        return jsonify({"error": "Unknown atlas"}), 404
    cfg = ATLAS_CONFIG[atlas]
    regions = get_index_list(atlas)
    total_lm = sum(r.get("count", 0) for r in regions)

    overviews = [{"slug": cfg["allSlug"], "name": f"{cfg['allName']} ({total_lm:,})", "count": total_lm}]
    grouped = []
    for grp in cfg["groups"]:
        g_items = [r for r in regions if r.get("nation") == grp]
        g_total = sum(r.get("count", 0) for r in g_items)
        if g_items:
            g_slug = f"group-{grp.lower().replace(' ', '-')}"
            if len(g_items) > 1:  # Antarctica is a single region
                overviews.append({"slug": g_slug, "name": f"All {grp} ({g_total:,})", "count": g_total})
            grouped.append({"group": grp, "count": len(g_items), "landmarks": g_total, "items": g_items})

    return jsonify({
        "atlas": atlas,
        "title": cfg["title"],
        "unit": cfg["unit"],
        "unitPlural": cfg["unitPlural"],
        "allSlug": cfg["allSlug"],
        "regionCount": sum(r["slug"] != "antarctica" for r in regions),  # not a country
        "totalLandmarks": total_lm,
        "overviews": overviews,
        "grouped": grouped,
        "timelineStops": cfg["timelineStops"],
        "extraTiles": sorted(load_extra_tiles(atlas)[1]),
    })


@app.route("/api/atlas/world/borders-light")
def api_world_borders_light():
    return send_file(DATA_DIR / "world" / "borders-light.geojson", mimetype="application/geo+json")


@app.route("/api/atlas/<atlas>/borders")
def api_atlas_borders(atlas):
    if atlas == "vegas":
        return jsonify({"type": "FeatureCollection", "features": []})
    path = DATA_DIR / "uk" / "uk_borders.geojson" if atlas == "uk" else DATA_DIR / atlas / "borders.geojson"
    if not path.exists():
        return jsonify({"type": "FeatureCollection", "features": []})
    return send_file(path, mimetype="application/geo+json")


@app.route("/api/atlas/<atlas>/extras/<key>")
def api_atlas_extras(atlas, key):
    if atlas not in ATLAS_CONFIG:
        return jsonify({"error": "Unknown atlas"}), 404
    fields, tiles = load_extra_tiles(atlas)
    if key not in tiles:
        return jsonify({"error": "Area not found"}), 404
    link = fields.index("wikipediaUrl")
    return jsonify({"fields": fields, "places": tiles[key], "photos": [photo_of(row[link]) for row in tiles[key]]})


@app.route("/api/atlas/<atlas>/photos/<slug>")
def api_atlas_photos(atlas, slug):
    """Photo addresses of the places in a region, apart from the places so that these load first"""
    response = api_atlas_region(atlas, slug)
    if isinstance(response, tuple):
        return response
    photos = {lm["id"]: photo_of(lm.get("wikipediaUrl")) for lm in response.get_json()["landmarks"]}
    return jsonify({place: photo for place, photo in photos.items() if photo is not None})


@app.route("/api/atlas/<atlas>/region/<slug>")
def api_atlas_region(atlas, slug):
    if atlas not in ATLAS_CONFIG:
        return jsonify({"error": "Unknown atlas"}), 404
    if atlas == "vegas":
        return jsonify(load_vegas_region())

    cfg = ATLAS_CONFIG[atlas]
    if slug == cfg["allSlug"]:
        items = load_all_landmarks(atlas)
        full_count = sum(r["count"] for r in get_index_list(atlas))
        return jsonify({
            "atlas": atlas,
            "slug": slug,
            "name": cfg["title"],
            "group": cfg["title"],
            "isOverview": True,
            "groupFilter": None,
            "tagline": f"{full_count:,} Landmarks across {'the World' if atlas == 'world' else cfg['title']}",
            "camera": cfg["allCamera"],
            "eras": cfg["eras"],
            "landmarks": items,
            "total": len(items),
        })

    if slug.startswith("group-"):
        target_slug = slug[len("group-"):]
        matched_group = next((g for g in cfg["groups"] if g.lower().replace(" ", "-") == target_slug), None)
        if matched_group:
            items = [x for x in load_all_landmarks(atlas) if x["groupName"] == matched_group]
            full_count = sum(r["count"] for r in get_index_list(atlas) if r.get("nation") == matched_group)
            return jsonify({
                "atlas": atlas,
                "slug": slug,
                "name": matched_group,
                "group": matched_group,
                "isOverview": True,
                "groupFilter": matched_group,
                "tagline": f"{full_count:,} Landmarks across {matched_group}",
                "camera": cfg["groupCameras"].get(matched_group, cfg["allCamera"]),
                "eras": cfg["eras"],
                "landmarks": items,
                "total": len(items),
            })

    safe_slug = "".join(ch for ch in slug.lower() if ch.isalnum() or ch in ("-", "_"))
    path = get_regions_dir(atlas) / f"{safe_slug}.json"
    if not path.exists():
        return jsonify({"error": "Region not found"}), 404
    doc = json.loads(path.read_text(encoding="utf-8"))
    for lm in doc["landmarks"]:
        lm["regionSlug"] = doc["slug"]
        lm["regionName"] = doc["name"]
        lm["groupName"] = doc.get("nation", "")
    doc["landmarks"].sort(key=lambda x: (x["built"], x["name"]))
    full_count = len(doc["landmarks"]) + count_extras_by_region(atlas)[doc["slug"]]
    tagline = re.sub(
        r"\b\d[\d,]*\s+Notable\s+Landmarks",
        f"{full_count:,} Notable Landmarks",
        doc.get("tagline", ""),
        flags=re.IGNORECASE,
    )
    return jsonify({
        "atlas": atlas,
        "slug": doc["slug"],
        "name": doc["name"],
        "group": doc.get("nation", ""),
        "isOverview": False,
        "groupFilter": None,
        "tagline": tagline,
        "camera": doc["camera"],
        "eras": doc.get("eras", cfg["eras"]),
        "landmarks": doc["landmarks"],
        "total": len(doc["landmarks"]),
    })


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "1") == "1"
    app.run(host="127.0.0.1", port=port, debug=debug)
