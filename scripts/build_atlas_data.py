"""
Build unified Picture Atlas datasets in ./data/:
  1. World (all sovereign countries across 6 continents, Natural Earth 10m + Wikidata/UNESCO)
  2. United States (50 states + DC, PublicaMundi GeoJSON + Wikidata US landmarks)
  3. United Kingdom (93 counties + landmarks from optional UK_DATA_SRC)
  4. Las Vegas Strip (resorts & landmarks from optional VEGAS_DATA_SRC)
"""
import json
import math
import os
import re
import shutil
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

from build_borders import COUNTRIES_FILE, SOURCE_URL, STATES_FILE, round_geometry

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
UK_SRC = Path(os.environ.get("UK_DATA_SRC", BASE_DIR / "data" / "uk"))
VEGAS_SRC = Path(os.environ.get("VEGAS_DATA_SRC", BASE_DIR / "data" / "vegas"))

USER_AGENT = "WorldLandmarksAtlas/1.0 (educational)"

WORLD_ERAS = [
    {
        "id": "ancient",
        "name": "Ancient & Classical",
        "start": -3500,
        "end": 500,
        "label": "3500 BC–500 AD",
        "summary": "Pyramids, megaliths, classical temples, amphitheatres, and early world civilizations.",
    },
    {
        "id": "medieval",
        "name": "Medieval & Dynastic",
        "start": 501,
        "end": 1500,
        "label": "501–1500",
        "summary": "Gothic cathedrals, castles, grand mosques, temple complexes, and fortress cities.",
    },
    {
        "id": "renaissance",
        "name": "Renaissance & Imperial",
        "start": 1501,
        "end": 1800,
        "label": "1501–1800",
        "summary": "Royal palaces, Baroque domes, Mughal monuments, and colonial architecture.",
    },
    {
        "id": "industrial",
        "name": "Industrial & Belle Époque",
        "start": 1801,
        "end": 1945,
        "label": "1801–1945",
        "summary": "Iron towers, suspension bridges, grand museums, and early skyscrapers.",
    },
    {
        "id": "modern",
        "name": "Modern & Natural Wonders",
        "start": 1946,
        "end": 2026,
        "label": "1946–Present",
        "summary": "Contemporary architectural icons, cultural landmarks, and timeless natural wonders.",
    },
]

US_ERAS = [
    {
        "id": "ancient",
        "name": "Pre-Columbian & Indigenous",
        "start": -3000,
        "end": 1492,
        "label": "Pre-1492",
        "summary": "Ancestral cliff dwellings, earthen mounds, petroglyphs, and Indigenous heritage sites.",
    },
    {
        "id": "colonial",
        "name": "Colonial & Founding",
        "start": 1493,
        "end": 1800,
        "label": "1493–1800",
        "summary": "Spanish missions, colonial forts, Revolutionary War sites, and early civic landmarks.",
    },
    {
        "id": "frontier",
        "name": "19th Century & Frontier",
        "start": 1801,
        "end": 1900,
        "label": "1801–1900",
        "summary": "Civil War battlefields, pioneering suspension bridges, lighthouses, and national monuments.",
    },
    {
        "id": "industrial",
        "name": "Early 20th Century",
        "start": 1901,
        "end": 1959,
        "label": "1901–1959",
        "summary": "Art Deco skyscrapers, iconic dams, golden-age bridges, and national park lodges.",
    },
    {
        "id": "modern",
        "name": "Modern & Natural Parks",
        "start": 1960,
        "end": 2026,
        "label": "1960–Present",
        "summary": "Space-age icons, contemporary towers, museums, and America's great natural landscapes.",
    },
]


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")


def http_get_json(url, timeout=45, retries=3):
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as e:
            last_err = e
            time.sleep(1.5 * (attempt + 1))
    raise last_err


# ---- Geometry Utilities ----

def sq_seg_dist(p, a, b):
    x, y = a[0], a[1]
    dx, dy = b[0] - x, b[1] - y
    if dx != 0 or dy != 0:
        t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy)
        if t > 1:
            x, y = b[0], b[1]
        elif t > 0:
            x += dx * t
            y += dy * t
    return (p[0] - x) ** 2 + (p[1] - y) ** 2


def rdp_simplify(points, eps):
    if len(points) <= 4:
        return [[round(p[0], 4), round(p[1], 4)] for p in points]
    eps_sq = eps * eps
    stack = [(0, len(points) - 1)]
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    while stack:
        start, end = stack.pop()
        max_d, idx = 0.0, -1
        for i in range(start + 1, end):
            d = sq_seg_dist(points[i], points[start], points[end])
            if d > max_d:
                max_d, idx = d, i
        if max_d > eps_sq and idx != -1:
            keep[idx] = True
            stack.append((start, idx))
            stack.append((idx, end))
    out = [[round(points[i][0], 4), round(points[i][1], 4)] for i in range(len(points)) if keep[i]]
    if len(out) < 4:
        out = [[round(p[0], 4), round(p[1], 4)] for p in points[:4]]
    if out[0] != out[-1]:
        out.append(out[0])
    return out


def ring_area(ring):
    a = 0.0
    for i in range(len(ring) - 1):
        a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
    return abs(a) * 0.5


def simplify_geom(geom, eps=0.04):
    gtype = geom["type"]
    if gtype == "Polygon":
        rings = [rdp_simplify(r, eps) for r in geom["coordinates"] if len(r) >= 4]
        return {"type": "Polygon", "coordinates": [r for r in rings if len(r) >= 4]}
    elif gtype == "MultiPolygon":
        areas = [ring_area(p[0]) for p in geom["coordinates"]]
        max_a = max(areas) if areas else 0
        polys = []
        for p, a in zip(geom["coordinates"], areas):
            if a < min(0.015, max_a * 0.002):
                continue
            rings = [rdp_simplify(r, eps) for r in p if len(r) >= 4]
            rings = [r for r in rings if len(r) >= 4]
            if rings:
                polys.append(rings)
        if not polys and areas:
            best = geom["coordinates"][areas.index(max_a)]
            polys = [[rdp_simplify(best[0], eps * 0.3)]]
        return {"type": "MultiPolygon", "coordinates": polys}
    return geom


def geom_bbox_and_camera(geom, is_world=False):
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    # Focus on largest polygon (critical for France, USA, Russia, Netherlands with overseas territories!)
    best_area, best_ring = -1.0, None
    min_x, min_y, max_x, max_y = 999.0, 999.0, -999.0, -999.0
    for p in polys:
        outer = p[0]
        a = ring_area(outer)
        if a > best_area:
            best_area, best_ring = a, outer
        for x, y in outer:
            if x < min_x: min_x = x
            if x > max_x: max_x = x
            if y < min_y: min_y = y
            if y > max_y: max_y = y

    # Compute camera from largest contiguous polygon so France focuses on mainland Europe, not French Guiana!
    pmin_x = min(pt[0] for pt in best_ring)
    pmax_x = max(pt[0] for pt in best_ring)
    pmin_y = min(pt[1] for pt in best_ring)
    pmax_y = max(pt[1] for pt in best_ring)
    cx = round((pmin_x + pmax_x) / 2, 4)
    cy = round((pmin_y + pmax_y) / 2, 4)
    span = max(pmax_y - pmin_y, (pmax_x - pmin_x) * max(0.25, math.cos(math.radians(cy))))

    if span > 30:
        zoom = 3.2
    elif span > 18:
        zoom = 4.0
    elif span > 10:
        zoom = 4.8
    elif span > 6:
        zoom = 5.5
    elif span > 3.5:
        zoom = 6.2
    elif span > 2.0:
        zoom = 7.0
    elif span > 1.0:
        zoom = 8.0
    elif span > 0.4:
        zoom = 9.2
    else:
        zoom = 10.6

    return [round(min_x, 4), round(min_y, 4), round(max_x, 4), round(max_y, 4)], {
        "center": [cx, cy],
        "zoom": zoom,
        "pitch": 44 if is_world else 48,
        "bearing": 0,
    }


def point_in_ring(lng, lat, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lng < (xj - xi) * (lat - yi) / (yj - yi + 1e-15) + xi):
            inside = not inside
        j = i
    return inside


def point_in_geom(lng, lat, geom):
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    for poly in polys:
        if point_in_ring(lng, lat, poly[0]):
            if not any(point_in_ring(lng, lat, h) for h in poly[1:]):
                return True
    return False


# Natural Earth files these countries under "Seven seas (open ocean)"
OCEAN_COUNTRIES = {"Maldives": "Asia", "Mauritius": "Africa", "Seychelles": "Africa"}


def parse_point(wkt):
    m = re.match(r"Point\(([-0-9.]+)\s+([-0-9.]+)\)", wkt or "")
    return (float(m.group(1)), float(m.group(2))) if m else None


def parse_inception(val):
    if not val:
        return None
    m = re.match(r"^(-?\d+)-", val)
    if not m:
        return None
    yr = int(m.group(1))
    return yr if -5000 <= yr <= 2030 else None


def format_year_display(yr):
    if yr < 0:
        return f"c. {abs(yr)} BC"
    if yr < 1000:
        return f"c. {yr} AD"
    return str(yr)


def infer_year(desc, cat, is_us=False):
    t = desc or ""
    m_bc = re.search(r"\b(\d{3,4})\s*(?:BC|BCE)\b", t)
    if m_bc:
        yr = -int(m_bc.group(1))
        return yr, f"c. {abs(yr)} BC"
    years = [int(y) for y in re.findall(r"\b(1\d{3}|20[0-2]\d)\b", t)]
    if years:
        yr = min(years)
        return yr, str(yr)
    m_cent = re.search(r"\b(\d{1,2})(?:st|nd|rd|th)[-\s]+century\b", t, re.I)
    if m_cent:
        c = int(m_cent.group(1))
        if 1 <= c <= 21:
            return (c - 1) * 100 + 50, f"{c}th c."
    low = t.lower()
    if "ancient" in low or "roman" in low or "neolithic" in low or "prehistoric" in low or "archaeological" in low:
        return (-500, "Ancient") if not is_us else (900, "Pre-Columbian")
    if "medieval" in low or "castle" in low:
        return (1250, "Medieval") if not is_us else (1820, "19th c.")
    if cat == "natural":
        return 1950, "Natural Icon"
    if cat == "ancient":
        return (-800, "Ancient") if not is_us else (1000, "Pre-Columbian")
    if cat == "castle":
        return (1350, "Historic") if not is_us else (1780, "Historic")
    if cat == "estate":
        return (1680, "Historic") if not is_us else (1850, "Historic")
    if cat == "engineering":
        return 1890, "Historic"
    return 1965, "Modern"


def era_for_world(yr):
    if yr <= 500: return "ancient"
    if yr <= 1500: return "medieval"
    if yr <= 1800: return "renaissance"
    if yr <= 1945: return "industrial"
    return "modern"


def era_for_us(yr):
    if yr <= 1492: return "ancient"
    if yr <= 1800: return "colonial"
    if yr <= 1900: return "frontier"
    if yr <= 1959: return "industrial"
    return "modern"


def select_diverse(items, max_count=25):
    if len(items) <= max_count:
        return sorted(items, key=lambda x: -x["sitelinks"])
    by_cat = defaultdict(list)
    for it in sorted(items, key=lambda x: -x["sitelinks"]):
        by_cat[it["category"]].append(it)
    selected, used = [], set()
    order = ["castle", "ancient", "estate", "engineering", "natural", "modern"]
    for _ in range(3):
        for cat in order:
            for it in by_cat[cat]:
                if it["qid"] not in used:
                    selected.append(it)
                    used.add(it["qid"])
                    break
            if len(selected) >= max_count:
                break
        if len(selected) >= max_count:
            break
    for it in sorted(items, key=lambda x: -x["sitelinks"]):
        if len(selected) >= max_count:
            break
        if it["qid"] not in used:
            selected.append(it)
            used.add(it["qid"])
    return selected


def run_sparql_batch(queries, label):
    seen = {}
    for idx, (cat, sparql) in enumerate(queries, 1):
        print(f"  [{label} {idx}/{len(queries)}] Wikidata '{cat}'...", flush=True)
        url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(sparql)
        try:
            data = http_get_json(url, timeout=45, retries=2)
        except Exception as e:
            print(f"    WARN skip '{cat}': {e}", flush=True)
            continue
        rows = data["results"]["bindings"]
        added = 0
        for r in rows:
            qid = r["item"]["value"].rsplit("/", 1)[-1]
            name = r["itemLabel"]["value"]
            if name.startswith("Q") and name[1:].isdigit():
                continue
            pt = parse_point(r["coord"]["value"])
            if not pt:
                continue
            lng, lat = pt
            wiki_url = r["article"]["value"]
            desc = r.get("itemDescription", {}).get("value", "")
            sitelinks = int(r["sitelinks"]["value"])
            inc = parse_inception(r.get("inception", {}).get("value"))
            if qid not in seen:
                seen[qid] = {
                    "qid": qid,
                    "name": name,
                    "description": desc,
                    "lat": round(lat, 5),
                    "lng": round(lng, 5),
                    "built": inc,
                    "category": cat,
                    "wikipediaUrl": wiki_url,
                    "sitelinks": sitelinks,
                }
                added += 1
            elif seen[qid]["built"] is None and inc is not None:
                seen[qid]["built"] = inc
        print(f"    -> {len(rows)} rows, {added} new (total {len(seen)})", flush=True)
        time.sleep(0.8)
    return list(seen.values())


# ---- 1. Copy UK & Vegas datasets ----

def copy_existing_datasets():
    print("\n=== Copying UK (93 counties) & Vegas Strip datasets ===", flush=True)
    uk_dst = DATA_DIR / "uk"
    if uk_dst.exists():
        shutil.rmtree(uk_dst)
    shutil.copytree(UK_SRC, uk_dst)
    print(f"Copied UK dataset to {uk_dst}", flush=True)

    vegas_dst = DATA_DIR / "vegas"
    vegas_dst.mkdir(parents=True, exist_ok=True)
    shutil.copy2(VEGAS_SRC / "hotels.json", vegas_dst / "hotels.json")
    print(f"Copied Vegas Strip dataset to {vegas_dst}", flush=True)


# ---- 2. Build US States (50 States + DC) ----

US_QUERIES = [
    (
        "natural",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q34918903 wd:Q46169 wd:Q34038 wd:Q35509 wd:Q8502 }
          ?item wdt:P17 wd:Q30 ; wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 10)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1400
        """,
    ),
    (
        "castle",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q57821 wd:Q23413 wd:Q4989906 wd:Q893775 }
          ?item wdt:P17 wd:Q30 ; wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 5)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1400
        """,
    ),
    (
        "ancient",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q839954 wd:Q624232 }
          ?item wdt:P17 wd:Q30 ; wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 8)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1400
        """,
    ),
    (
        "engineering",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q12280 wd:Q12570 wd:Q158555 wd:Q158626 wd:Q1302299 wd:Q158438 wd:Q537127 wd:Q158218 wd:Q1068842 wd:Q39715 wd:Q12323 wd:Q12518 }
          ?item wdt:P17 wd:Q30 ; wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 7)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1400
        """,
    ),
    (
        "estate",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q2977 wd:Q16560 wd:Q190107 wd:Q11303 }
          ?item wdt:P17 wd:Q30 ; wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 10)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1400
        """,
    ),
    (
        "modern",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q33506 wd:Q207694 wd:Q570116 wd:Q483110 }
          ?item wdt:P17 wd:Q30 ; wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 10)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1400
        """,
    ),
    (
        "estate",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          ?item wdt:P17 wd:Q30 ; wdt:P1435 wd:Q624232 ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 5)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1600
        """,
    ),
]

US_REGIONS_MAP = {
    "Connecticut": "Northeast", "Maine": "Northeast", "Massachusetts": "Northeast",
    "New Hampshire": "Northeast", "New Jersey": "Northeast", "New York": "Northeast",
    "Pennsylvania": "Northeast", "Rhode Island": "Northeast", "Vermont": "Northeast",
    "Illinois": "Midwest", "Indiana": "Midwest", "Iowa": "Midwest", "Kansas": "Midwest",
    "Michigan": "Midwest", "Minnesota": "Midwest", "Missouri": "Midwest", "Nebraska": "Midwest",
    "North Dakota": "Midwest", "Ohio": "Midwest", "South Dakota": "Midwest", "Wisconsin": "Midwest",
    "Alabama": "South", "Arkansas": "South", "Delaware": "South", "District of Columbia": "South",
    "Florida": "South", "Georgia": "South", "Kentucky": "South", "Louisiana": "South",
    "Maryland": "South", "Mississippi": "South", "North Carolina": "South", "Oklahoma": "South",
    "South Carolina": "South", "Tennessee": "South", "Texas": "South", "Virginia": "South",
    "West Virginia": "South",
    "Alaska": "West", "Arizona": "West", "California": "West", "Colorado": "West",
    "Hawaii": "West", "Idaho": "West", "Montana": "West", "Nevada": "West",
    "New Mexico": "West", "Oregon": "West", "Utah": "West", "Washington": "West", "Wyoming": "West",
}


def build_us():
    print("\n=== Building US States (50 States + DC) ===", flush=True)
    us_dir = DATA_DIR / "us"
    reg_dir = us_dir / "regions"
    reg_dir.mkdir(parents=True, exist_ok=True)

    raw = http_get_json(SOURCE_URL + STATES_FILE)
    states = []
    for f in raw["features"]:
        name = f["properties"]["name"]
        if f["properties"]["iso_a2"] != "US" or name not in US_REGIONS_MAP:
            continue
        geom = simplify_geom(f["geometry"], eps=0.01)
        bbox, cam = geom_bbox_and_camera(geom, is_world=False)
        if name == "Alaska":
            cam = {"center": [-152.0, 64.2], "zoom": 3.6, "pitch": 45, "bearing": 0}
        elif name == "Hawaii":
            cam = {"center": [-156.8, 20.6], "zoom": 6.4, "pitch": 48, "bearing": 0}
        states.append({
            "slug": slugify(name),
            "name": name,
            "group": US_REGIONS_MAP[name],
            "bbox": bbox,
            "camera": cam,
            "geometry": round_geometry(f["geometry"]),
        })
    states.sort(key=lambda s: s["name"])

    landmarks = run_sparql_batch(US_QUERIES, "US")
    buckets = defaultdict(list)
    for lm in landmarks:
        lng, lat = lm["lng"], lm["lat"]
        for s in states:
            bx0, by0, bx1, by1 = s["bbox"]
            if bx0 <= lng <= bx1 and by0 <= lat <= by1 and point_in_geom(lng, lat, s["geometry"]):
                buckets[s["slug"]].append(lm)
                break

    borders_fc = {"type": "FeatureCollection", "features": []}
    index_list = []

    for s in states:
        slug, name, grp = s["slug"], s["name"], s["group"]
        chosen = select_diverse(buckets[slug], max_count=28)
        formatted = []
        for it in chosen:
            if it["built"] is not None:
                yr, yr_disp = it["built"], format_year_display(it["built"])
            else:
                yr, yr_disp = infer_year(it["description"], it["category"], is_us=True)
            is_ruin = bool(re.search(r"\b(ruin|ruins|former|demolished|ghost town)\b", it["description"] or "", re.I))
            status = "natural" if it["category"] == "natural" else ("ruin" if is_ruin else ("ancient" if it["category"] == "ancient" else "standing"))
            if status == "natural":
                yr_disp = "Natural Icon"
                yr = max(yr, 1950)
            desc = it["description"] or f"Notable landmark in {name}, United States"
            summary = f"{it['name']} — {desc[0].upper() + desc[1:]}."
            formatted.append({
                "id": f"us-{slug}-{slugify(it['name'])[:38]}",
                "name": it["name"],
                "built": yr,
                "yearDisplay": yr_disp,
                "ruinedYear": None,
                "status": status,
                "category": it["category"],
                "era": era_for_us(yr),
                "lat": it["lat"],
                "lng": it["lng"],
                "location": f"{name}, USA",
                "condition": desc[0].upper() + desc[1:],
                "summary": summary,
                "wikipediaUrl": it["wikipediaUrl"],
                "notability": int(it["sitelinks"]),
            })
        formatted.sort(key=lambda x: (x["built"], x["name"]))
        tagline = f"{grp} USA · {len(formatted)} Notable Landmarks"
        doc = {
            "slug": slug,
            "name": name,
            "nation": grp,
            "tagline": tagline,
            "description": f"Explore {len(formatted)} landmarks across {name}, United States, in 3D.",
            "bbox": s["bbox"],
            "camera": s["camera"],
            "eras": US_ERAS,
            "landmarks": formatted,
        }
        (reg_dir / f"{slug}.json").write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        borders_fc["features"].append({
            "type": "Feature",
            "properties": {"slug": slug, "name": name, "nation": grp, "count": len(formatted)},
            "geometry": s["geometry"],
        })
        index_list.append({"slug": slug, "name": name, "nation": grp, "tagline": tagline, "count": len(formatted)})

    (us_dir / "borders.geojson").write_text(json.dumps(borders_fc, separators=(",", ":")), encoding="utf-8")
    (us_dir / "regions_index.json").write_text(json.dumps({"regions": index_list}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tot = sum(x["count"] for x in index_list)
    print(f"US DONE: {len(index_list)} states/DC with {tot} total landmarks!", flush=True)


# ---- 3. Build World (All Countries by Continent) ----

WORLD_QUERIES = [
    (
        "ancient",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          ?item wdt:P1435 wd:Q9259 ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 10)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1600
        """,
    ),
    (
        "castle",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q23413 wd:Q16560 wd:Q57821 }
          ?item wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 22)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1800
        """,
    ),
    (
        "estate",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q2977 wd:Q32815 wd:Q44539 wd:Q160742 wd:Q16970 }
          ?item wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 28)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1800
        """,
    ),
    (
        "engineering",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q12280 wd:Q12570 wd:Q158555 wd:Q158626 wd:Q1302299 wd:Q158438 wd:Q537127 wd:Q158218 wd:Q1068842 wd:Q12518 wd:Q11303 wd:Q39715 wd:Q12323 }
          ?item wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 26)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1600
        """,
    ),
    (
        "modern",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q33506 wd:Q207694 wd:Q4989906 wd:Q483110 }
          ?item wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 30)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1600
        """,
    ),
    (
        "natural",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          VALUES ?cls { wd:Q46169 wd:Q8502 wd:Q34038 wd:Q8072 }
          ?item wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 28)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1600
        """,
    ),
    (
        "ancient",
        """
        SELECT ?item ?itemLabel ?itemDescription ?coord ?inception ?article ?sitelinks WHERE {
          ?item wdt:P31 wd:Q839954 ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks .
          FILTER(?sitelinks >= 22)
          ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
          OPTIONAL { ?item wdt:P571 ?inception . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        }
        ORDER BY DESC(?sitelinks)
        LIMIT 1200
        """,
    ),
]


def classify_unesco(desc, default_cat):
    low = (desc or "").lower()
    if any(w in low for w in ("national park", "mountain", "volcano", "reef", "island", "forest", "lake", "glacier", "canyon", "falls", "desert", "bay")):
        return "natural"
    if any(w in low for w in ("castle", "fortress", "citadel", "fort ", "wall", "kremlin")):
        return "castle"
    if any(w in low for w in ("bridge", "aqueduct", "canal", "lighthouse", "railway", "dam", "tower")):
        return "engineering"
    if any(w in low for w in ("cathedral", "church", "abbey", "monastery", "mosque", "temple", "palace", "basilica", "sanctuary")):
        return "estate"
    if any(w in low for w in ("museum", "opera", "modern", "stadium", "opera house")):
        return "modern"
    return default_cat


def build_world():
    print("\n=== Building World Countries (All 6 Continents) ===", flush=True)
    world_dir = DATA_DIR / "world"
    reg_dir = world_dir / "regions"
    reg_dir.mkdir(parents=True, exist_ok=True)

    raw = http_get_json(SOURCE_URL + COUNTRIES_FILE)
    valid_conts = {"Europe", "Asia", "Africa", "North America", "South America", "Oceania"}

    countries = []
    seen_slugs = set()
    for f in raw["features"]:
        props = f["properties"]
        cont = OCEAN_COUNTRIES.get(props.get("NAME"), props.get("CONTINENT", ""))
        if cont not in valid_conts:
            continue
        name = props.get("NAME") or props.get("ADMIN")
        if not name:
            continue
        slug = slugify(name)
        if not slug or slug in seen_slugs:
            continue
        seen_slugs.add(slug)
        geom = simplify_geom(f["geometry"], eps=0.05)
        bbox, cam = geom_bbox_and_camera(geom, is_world=True)
        # Special nice framing for transcontinental / wide countries
        if name == "United States of America":
            cam = {"center": [-98.5, 39.5], "zoom": 3.7, "pitch": 40, "bearing": 0}
        elif name == "Russia":
            cam = {"center": [60.0, 58.0], "zoom": 3.0, "pitch": 38, "bearing": 0}
        elif name == "France":
            cam = {"center": [2.2, 46.6], "zoom": 5.4, "pitch": 44, "bearing": 0}
        countries.append({
            "slug": slug,
            "name": name,
            "continent": cont,
            "bbox": bbox,
            "camera": cam,
            "geometry": round_geometry(f["geometry"]),
        })
    countries.sort(key=lambda c: c["name"])
    print(f"Prepared {len(countries)} world countries/territories.", flush=True)

    landmarks = run_sparql_batch(WORLD_QUERIES, "WORLD")
    buckets = defaultdict(list)
    for lm in landmarks:
        lng, lat = lm["lng"], lm["lat"]
        if not (-60 <= lat <= 82 and -180 <= lng <= 180):
            continue
        for c in countries:
            bx0, by0, bx1, by1 = c["bbox"]
            if bx0 <= lng <= bx1 and by0 <= lat <= by1 and point_in_geom(lng, lat, c["geometry"]):
                lm_copy = dict(lm)
                if lm_copy["category"] == "ancient":
                    lm_copy["category"] = classify_unesco(lm_copy["description"], "ancient")
                buckets[c["slug"]].append(lm_copy)
                break

    borders_fc = {"type": "FeatureCollection", "features": []}
    index_list = []

    for c in countries:
        slug, name, cont = c["slug"], c["name"], c["continent"]
        chosen = select_diverse(buckets[slug], max_count=22)
        formatted = []
        for it in chosen:
            if it["built"] is not None:
                yr, yr_disp = it["built"], format_year_display(it["built"])
            else:
                yr, yr_disp = infer_year(it["description"], it["category"], is_us=False)
            is_ruin = bool(re.search(r"\b(ruin|ruins|archaeological|destroyed|ancient city)\b", it["description"] or "", re.I))
            status = "natural" if it["category"] == "natural" else ("ruin" if is_ruin else ("ancient" if it["category"] == "ancient" else "standing"))
            if status == "natural":
                yr_disp = "Natural Icon"
                yr = max(yr, 1950)
            desc = it["description"] or f"Landmark in {name}"
            summary = f"{it['name']} — {desc[0].upper() + desc[1:]}."
            formatted.append({
                "id": f"w-{slug}-{slugify(it['name'])[:38]}",
                "name": it["name"],
                "built": yr,
                "yearDisplay": yr_disp,
                "ruinedYear": None,
                "status": status,
                "category": it["category"],
                "era": era_for_world(yr),
                "lat": it["lat"],
                "lng": it["lng"],
                "location": f"{name}, {cont}",
                "condition": desc[0].upper() + desc[1:],
                "summary": summary,
                "wikipediaUrl": it["wikipediaUrl"],
                "notability": int(it["sitelinks"]),
            })
        formatted.sort(key=lambda x: (x["built"], x["name"]))
        tagline = f"{cont} · {len(formatted)} Notable Landmarks"
        doc = {
            "slug": slug,
            "name": name,
            "nation": cont,
            "tagline": tagline,
            "description": f"Explore {len(formatted)} iconic landmarks in {name} ({cont}) in 3D.",
            "bbox": c["bbox"],
            "camera": c["camera"],
            "eras": WORLD_ERAS,
            "landmarks": formatted,
        }
        (reg_dir / f"{slug}.json").write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        borders_fc["features"].append({
            "type": "Feature",
            "properties": {"slug": slug, "name": name, "nation": cont, "count": len(formatted)},
            "geometry": c["geometry"],
        })
        if len(formatted) > 0:
            index_list.append({"slug": slug, "name": name, "nation": cont, "tagline": tagline, "count": len(formatted)})

    (world_dir / "borders.geojson").write_text(json.dumps(borders_fc, separators=(",", ":")), encoding="utf-8")
    (world_dir / "regions_index.json").write_text(json.dumps({"regions": index_list}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tot = sum(x["count"] for x in index_list)
    by_cont = defaultdict(int)
    for x in index_list:
        by_cont[x["nation"]] += x["count"]
    print(f"WORLD DONE: {len(index_list)} countries with {tot} total landmarks! By continent: {dict(by_cont)}", flush=True)


if __name__ == "__main__":
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    copy_existing_datasets()
    build_us()
    build_world()
    print("\nALL ATLAS DATASETS BUILT SUCCESSFULLY!", flush=True)
