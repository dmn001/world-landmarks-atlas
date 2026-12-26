import bz2
import json
import re
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

from app import ATLAS_CONFIG, SPLIT_ATLASES, app, get_regions_dir, load_all_landmarks, load_extra_tiles
from pipeline.config import CATEGORY_PRIORITY, P31_CATEGORY_MAP
from pipeline.curate import (
    curate_from_db,
    haversine_meters,
    is_institution_or_transport,
    is_ordinary_settlement,
    map_category,
    themes_for,
    is_intact_building,
)
from pipeline.export_atlas import export_atlas, point_in_geom
from pipeline.fill_coordinates import fill_coordinates, parse_coordinates
from pipeline.ingest_wikidata import ingest_dump, init_db, set_ingest_status
from pipeline.naming import other_names, place_name, place_text, summary, tidy_condition
from pipeline.join_pageviews import join_pageviews

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from build_photos import expand, photos_by_title, shorten, title_of, with_choices  # noqa: E402
from country_regions import COUNTRIES  # noqa: E402


# The 193 members of the United Nations, by their names in the web address
UN_MEMBERS = """
    afghanistan albania algeria andorra angola antigua-and-barb argentina armenia australia austria azerbaijan
    bahamas bahrain bangladesh barbados belarus belgium belize benin bhutan bolivia bosnia-and-herz botswana
    brazil brunei bulgaria burkina-faso burundi c-te-d-ivoire cabo-verde cambodia cameroon canada
    central-african-rep chad chile china colombia comoros congo costa-rica croatia cuba cyprus czechia
    dem-rep-congo denmark djibouti dominica dominican-rep ecuador egypt el-salvador eq-guinea eritrea estonia
    eswatini ethiopia fiji finland france gabon gambia georgia germany ghana greece grenada guatemala guinea
    guinea-bissau guyana haiti honduras hungary iceland india indonesia iran iraq ireland israel italy jamaica
    japan jordan kazakhstan kenya kiribati kuwait kyrgyzstan laos latvia lebanon lesotho liberia libya
    liechtenstein lithuania luxembourg madagascar malawi malaysia maldives mali malta marshall-is mauritania
    mauritius mexico micronesia moldova monaco mongolia montenegro morocco mozambique myanmar namibia nauru
    nepal netherlands new-zealand nicaragua niger nigeria north-korea north-macedonia norway oman pakistan palau
    panama papua-new-guinea paraguay peru philippines poland portugal qatar romania russia rwanda
    s-o-tom-and-principe s-sudan saint-lucia samoa san-marino saudi-arabia senegal serbia seychelles
    sierra-leone singapore slovakia slovenia solomon-is somalia south-africa south-korea spain sri-lanka
    st-kitts-and-nevis st-vin-and-gren sudan suriname sweden switzerland syria tajikistan tanzania thailand
    timor-leste togo tonga trinidad-and-tobago tunisia turkey turkmenistan tuvalu uganda ukraine
    united-arab-emirates united-kingdom united-states-of-america uruguay uzbekistan vanuatu venezuela vietnam
    yemen zambia zimbabwe
""".split()


def make_wd_item(
    qid: str,
    label: str,
    enwiki: str,
    sitelinks: int,
    lat: float | None,
    lng: float | None,
    country_qid: str,
    p31: list[str],
    inception: str | None = None,
    demolished: str | None = None,
    p1435: list[str] | None = None,
    desc: str = "",
) -> dict:
    claims: dict = {}
    if lat is not None and lng is not None:
        claims["P625"] = [{"mainsnak": {"snaktype": "value", "datavalue": {"value": {"latitude": lat, "longitude": lng}}}}]
    if country_qid:
        claims["P17"] = [{"mainsnak": {"snaktype": "value", "datavalue": {"value": {"id": country_qid}}}}]
    if p31:
        claims["P31"] = [{"mainsnak": {"snaktype": "value", "datavalue": {"value": {"id": q}}}} for q in p31]
    if inception:
        claims["P571"] = [{"mainsnak": {"snaktype": "value", "datavalue": {"value": {"time": inception}}}}]
    if demolished:
        claims["P576"] = [{"mainsnak": {"snaktype": "value", "datavalue": {"value": {"time": demolished}}}}]
    if p1435:
        claims["P1435"] = [{"mainsnak": {"snaktype": "value", "datavalue": {"value": {"id": q}}}} for q in p1435]

    sl = {"enwiki": {"site": "enwiki", "title": enwiki}}
    for i in range(1, sitelinks):
        sl[f"wiki{i}"] = {"site": f"wiki{i}", "title": label}

    return {
        "type": "item",
        "id": qid,
        "labels": {"en": {"language": "en", "value": label}},
        "descriptions": {"en": {"language": "en", "value": desc}},
        "claims": claims,
        "sitelinks": sl,
    }


class TestOfflinePipeline(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.root = Path(self.tmpdir.name)
        self.dump_path = self.root / "mini-wikidata.json.bz2"
        self.pv_path = self.root / "pageviews-sample.bz2"
        self.db_path = self.root / "landmarks.sqlite"

        items = [
            # 1. Iconic UNESCO castle
            make_wd_item(
                "Q1001", "Royal Castle", "Royal Castle", 40,
                51.5081, -0.0759, "Q145", ["Q23413"],
                inception="+1078-00-00T00:00:00Z", p1435=["Q9259"],
                desc="Historic royal fortress",
            ),
            # 2. Museum inside the same castle (~55m away -> should dedup under Q1001)
            make_wd_item(
                "Q1002", "Royal Castle Armoury Museum", "Royal Castle Armoury Museum", 12,
                51.5085, -0.0754, "Q145", ["Q33506"],
                inception="+1660-00-00T00:00:00Z",
                desc="Museum inside the castle",
            ),
            # 3. Distinct bridge ~450m away (should NOT dedup)
            make_wd_item(
                "Q1003", "Grand Bascule Bridge", "Grand Bascule Bridge", 50,
                51.5055, -0.0754, "Q145", ["Q911663"],
                inception="+1894-00-00T00:00:00Z",
                desc="Iconic bascule bridge",
            ),
            # 4. Demolished non-ruin building (P576 set, not a ruin -> hidden in travel, kept in historical)
            make_wd_item(
                "Q1004", "Crystal Exhibition Palace", "Crystal Exhibition Palace", 45,
                51.4225, -0.0750, "Q145", ["Q16560"],
                inception="+1851-00-00T00:00:00Z", demolished="+1936-00-00T00:00:00Z",
                desc="Destroyed glass exhibition hall",
            ),
            # 5. Demolished abbey ruin (P576 set, IS a ruin -> kept in BOTH travel and historical)
            make_wd_item(
                "Q1005", "Ancient Abbey Ruins", "Ancient Abbey Ruins", 25,
                54.1100, -1.5800, "Q145", ["Q160742", "Q109607"],
                inception="+1132-00-00T00:00:00Z", demolished="+1539-00-00T00:00:00Z",
                p1435=["Q9259"], desc="Ruined Cistercian abbey",
            ),
            # 6. Non-geolocated item (no P625 -> skipped at ingest)
            make_wd_item(
                "Q9999", "Abstract Concept", "Abstract Concept", 80,
                None, None, "Q145", ["Q23413"],
            ),
        ]

        with bz2.open(self.dump_path, "wb") as fh:
            fh.write(b"[\n")
            for idx, it in enumerate(items):
                suffix = b",\n" if idx < len(items) - 1 else b"\n"
                fh.write(json.dumps(it).encode("utf-8") + suffix)
            fh.write(b"]\n")

        pv_lines = [
            "en.wikipedia Royal_Castle 12345 desktop 250000 A1\n",
            "en Grand_Bascule_Bridge 180000 0\n",
            "en.wikipedia Unrelated_Article 99999 desktop 999999 A1\n",
        ]
        with bz2.open(self.pv_path, "wt", encoding="utf-8") as fh:
            fh.writelines(pv_lines)

    def tearDown(self):
        self.tmpdir.cleanup()

    def test_end_to_end_ingest_pageviews_dedup_and_modes(self):
        ingested = ingest_dump(self.dump_path, self.db_path, min_sitelinks=2)
        self.assertEqual(ingested, 5)  # Q9999 skipped (no P625)

        joined = join_pageviews(self.db_path, [self.pv_path])
        self.assertEqual(joined, 2)  # Unrelated_Article ignored

        # Verify distance assumptions
        self.assertLess(haversine_meters(51.5081, -0.0759, 51.5085, -0.0754), 150.0)
        self.assertGreater(haversine_meters(51.5081, -0.0759, 51.5055, -0.0754), 150.0)

        # Travel mode: Q1004 (demolished non-ruin) excluded; Q1002 merged into Q1001; Q1005 ruin kept
        travel = curate_from_db(self.db_path, mode="travel", top_n_per_country=10, dedup_meters=150.0)
        uk_travel = travel["Q145"]
        travel_qids = [x.qid for x in uk_travel]
        self.assertEqual(set(travel_qids), {"Q1001", "Q1003", "Q1005"})
        self.assertNotIn("Q1004", travel_qids)
        self.assertNotIn("Q1002", travel_qids)

        royal = next(x for x in uk_travel if x.qid == "Q1001")
        self.assertEqual(royal.pageviews, 250000)
        self.assertEqual(royal.merged_qids, ["Q1002"])
        self.assertTrue(royal.is_unesco)
        self.assertEqual(royal.rank_in_country, 1)  # UNESCO boost + 250k views

        # Historical mode: Q1004 (demolished non-ruin) IS preserved with demolished=1936
        hist = curate_from_db(self.db_path, mode="historical", top_n_per_country=10, dedup_meters=150.0)
        uk_hist = hist["Q145"]
        hist_qids = [x.qid for x in uk_hist]
        self.assertIn("Q1004", hist_qids)
        palace = next(x for x in uk_hist if x.qid == "Q1004")
        self.assertEqual(palace.demolished, 1936)
        self.assertEqual(palace.status, "ruined")

        # Top-N cap
        top2 = curate_from_db(self.db_path, mode="travel", top_n_per_country=2, dedup_meters=150.0)
        self.assertEqual(len(top2["Q145"]), 2)

    def test_unfinished_ingest_is_refused(self):
        ingest_dump(self.dump_path, self.db_path, min_sitelinks=2, limit=2)
        with self.assertRaisesRegex(RuntimeError, "limited"):
            curate_from_db(self.db_path)

        # A killed process leaves the status at "running".
        conn = init_db(self.db_path)
        set_ingest_status(conn, "running")
        with self.assertRaisesRegex(RuntimeError, "running"):
            curate_from_db(self.db_path)
        self.assertTrue(curate_from_db(self.db_path, allow_partial=True))

        # A database written before ingest_meta existed cannot be trusted either.
        conn.execute("DROP TABLE ingest_meta")
        conn.commit()
        conn.close()
        with self.assertRaisesRegex(RuntimeError, "unknown"):
            curate_from_db(self.db_path)

        ingest_dump(self.dump_path, self.db_path, min_sitelinks=2)
        self.assertIn("Q145", curate_from_db(self.db_path))

    def test_taxonomy_covers_famous_types_and_skips_ordinary_towns(self):
        self.assertLessEqual(set(P31_CATEGORY_MAP.values()), set(CATEGORY_PRIORITY))
        self.assertEqual(map_category(["Q56242215", "Q120560"], []), "estate")  # Notre-Dame de Paris
        self.assertEqual(map_category(["Q853854", "Q101401"], []), "engineering")  # Big Ben
        self.assertEqual(map_category(["Q1061151"], []), "natural")  # Mount Kilimanjaro
        self.assertEqual(map_category(["Q1139493"], []), "natural")  # Uluru
        self.assertEqual(map_category(["Q1784293", "Q42948"], []), "castle")  # Great Wall of China

        self.assertTrue(is_ordinary_settlement(["Q7930989", "Q57831"], []))  # Krasnodar
        self.assertTrue(is_ordinary_settlement(["Q1549591", "Q2319498"], ["Q8346700"]))  # Volgograd
        self.assertFalse(is_ordinary_settlement(["Q515"], ["Q9259"]))  # Verona
        self.assertFalse(is_ordinary_settlement(["Q515", "Q839954"], []))  # Angkor
        self.assertFalse(is_ordinary_settlement(["Q57831"], []))  # a fortress that is not a town

    def test_broad_types_keep_places_but_not_institutions(self):
        self.assertEqual(map_category(["Q3363974"], []), "modern")  # animal theme park, e.g. SeaWorld
        self.assertTrue(is_institution_or_transport(["Q1497364", "Q3918"], []))  # university campus
        self.assertFalse(is_institution_or_transport(["Q1497364"], []))
        self.assertFalse(is_institution_or_transport(["Q1497364", "Q23413", "Q3918"], []))  # also a castle
        self.assertFalse(is_institution_or_transport(["Q1497364", "Q3918"], ["Q9259"]))

    def test_landmarks_without_coordinates_are_recorded_and_filled(self):
        dump = self.root / "nocoords.json"
        park = make_wd_item("Q3001", "Alton Towers", "Alton Towers", 20, None, None, "Q145", ["Q194195"])
        book = make_wd_item("Q3002", "Some Book", "Some Book", 20, None, None, "Q145", ["Q571"])
        dump.write_text(json.dumps(park) + "\n" + json.dumps(book) + "\n", encoding="utf-8")
        db = self.root / "nocoords.sqlite"
        self.assertEqual(ingest_dump(dump, db), 0)  # skipped by default
        self.assertEqual(ingest_dump(dump, db, keep_missing_coords=True), 0)
        asked = []

        def fetch(titles):
            asked.extend(titles)
            return {"Alton Towers": (52.9874, -1.8865)}

        self.assertEqual(fill_coordinates(db, fetch=fetch), (1, 1))
        self.assertEqual(asked, ["Alton Towers"])
        self.assertEqual([lm.name for lm in curate_from_db(db)["Q145"]], ["Alton Towers"])
        self.assertEqual(fill_coordinates(db, fetch=fetch), (0, 0))  # nothing left to look up

    def test_wrong_wikidata_coordinates_are_corrected(self):
        dump = self.root / "library.json"
        library = make_wd_item("Q219555", "New York Public Library", "New York Public Library", 60, 40.712775, -74.005973, "Q30", ["Q194195"])
        dump.write_text(json.dumps(library) + "\n", encoding="utf-8")
        db = self.root / "library.sqlite"
        self.assertEqual(ingest_dump(dump, db), 1)
        self.assertEqual([(lm.lat, lm.lng) for lm in curate_from_db(db)["Q30"]], [(40.753056, -73.981944)])
        stored = [lm for lm in load_all_landmarks("us") if lm["name"] == "New York Public Library"]
        self.assertEqual([(lm["lat"], lm["lng"]) for lm in stored], [(40.753056, -73.981944)])

    def test_wikipedia_coordinates_follow_redirects_and_ignore_other_planets(self):
        data = {"query": {
            "redirects": [{"from": "Old Name", "to": "New Name"}],
            "pages": [
                {"title": "New Name", "coordinates": [{"lat": 1.0, "lon": 2.0, "primary": True, "globe": "earth"}]},
                {"title": "Crater", "coordinates": [{"lat": 3.0, "lon": 4.0, "primary": True, "globe": "mars"}]},
                {"title": "Nowhere"},
            ],
        }}
        self.assertEqual(parse_coordinates(data, ["Old Name", "Crater", "Nowhere"]), {"Old Name": (1.0, 2.0)})

    def test_archaeological_site_status_alone_does_not_ruin_a_castle(self):
        self.assertTrue(is_intact_building(["Q839954", "Q23413"], "castle in central London"))
        self.assertFalse(is_intact_building(["Q839954", "Q23413"], "ruined castle"))
        self.assertFalse(is_intact_building(["Q839954", "Q109607", "Q23413"], "castle"))
        self.assertFalse(is_intact_building(["Q839954"], "ancient city"))

    def test_themes_for_the_filter_buttons(self):
        cases = {
            "theme park": (("modern", ["Q194195"], [], 1980, False, 40), ["attraction"]),
            "Colosseum": (("ancient", ["Q7362268"], ["Q9259"], 80, True, 200), ["historic", "attraction"]),
            "mountain": (("natural", ["Q8502"], [], None, False, 150), ["nature"]),
            "listed national park": (("natural", ["Q46169"], ["Q9259"], 1872, False, 150), ["nature"]),
            "show cave": (("natural", ["Q35509", "Q2232001"], [], None, False, 40), ["attraction", "nature"]),
            "office tower": (("engineering", ["Q11303"], [], 1998, False, 35), []),
            "famous tower": (("engineering", ["Q11303"], [], 2010, False, 120), ["attraction"]),
            "old museum": (("modern", ["Q33506"], [], 1753, False, 50), ["historic", "attraction"]),
            "modern mosque": (("estate", ["Q32815"], [], 1995, False, 35), []),
            "undated church": (("estate", ["Q16970"], [], None, False, 35), ["historic"]),
            "concentration camp": (("modern", ["Q328468", "Q33506"], ["Q9259"], 1940, True, 150), ["historic"]),
        }
        for name, (args, expected) in cases.items():
            with self.subTest(name):
                self.assertEqual(themes_for(*args), expected)

    def test_misleading_demolition_dates_do_not_hide_famous_places(self):
        dump = self.root / "p576.json"
        items = [
            make_wd_item("Q12506", "Hagia Sophia", "Hagia Sophia", 152, 41.0083, 28.98, "Q43", ["Q32815"],
                         demolished="+0404-00-00T00:00:00Z"),
            make_wd_item("Q22647", "Troy", "Troy", 123, 39.9575, 26.2389, "Q43", ["Q148837"],
                         demolished="+0500-00-00T00:00:00Z", p1435=["Q9259"]),
            make_wd_item("Q1", "Razed Palace", "Razed Palace", 90, 40.0, 30.0, "Q43", ["Q16560"],
                         demolished="+1900-00-00T00:00:00Z"),
        ]
        dump.write_text("\n".join(json.dumps(it) for it in items), encoding="utf-8")
        ingest_dump(dump, self.db_path, min_sitelinks=2)
        found = {x.name: (x.status, x.demolished) for x in curate_from_db(self.db_path)["Q43"]}
        self.assertEqual(found, {"Hagia Sophia": ("standing", None), "Troy": ("ruined", 500)})

    def test_dedup_never_absorbs_famous_neighbours(self):
        dump = self.root / "athens.json"
        items = [
            make_wd_item("Q10288", "Parthenon", "Parthenon", 139, 37.971527, 23.726601, "Q41", ["Q267596"]),
            make_wd_item("Q131013", "Acropolis of Athens", "Acropolis of Athens", 97, 37.971667, 23.726111, "Q41", ["Q131668"]),
            make_wd_item("Q3", "Minor Shrine", "Minor Shrine", 12, 37.97208, 23.7265, "Q41", ["Q267596"]),
            # Under the sitelink limit, but UNESCO status and pageviews lift the score over the limit.
            make_wd_item("Q4", "Busy Baths", "Busy Baths", 20, 37.9716, 23.7262, "Q41", ["Q839954"], p1435=["Q9259"]),
        ]
        dump.write_text("\n".join(json.dumps(it) for it in items), encoding="utf-8")
        ingest_dump(dump, self.db_path, min_sitelinks=2)
        views = self.root / "views.txt"
        views.write_text("en Busy_Baths 100000 0\n", encoding="utf-8")
        join_pageviews(self.db_path, [views])
        names = [x.name for x in curate_from_db(self.db_path)["Q41"]]
        self.assertEqual(names, ["Parthenon", "Acropolis of Athens", "Busy Baths"])

    def test_keep_existing_export_only_adds_missing_landmarks(self):
        dump = self.root / "towns.json.bz2"
        town = make_wd_item("Q2001", "Fort Town", "Fort Town", 90, 52.0, -1.0, "Q145", ["Q515", "Q57831"])
        with bz2.open(self.dump_path) as src, bz2.open(dump, "wb") as dst:
            dst.write(src.read() + json.dumps(town).encode("utf-8") + b"\n")
            reef = make_wd_item("Q2002", "Offshore Reef", "Offshore Reef", 30, 58.0, -20.0, "Q145", ["Q11292"])
            dst.write(json.dumps(reef).encode("utf-8") + b"\n")
        ingest_dump(dump, self.db_path, min_sitelinks=2)

        def entry(name: str, notability: int) -> dict:
            url = f"https://en.wikipedia.org/wiki/{name.replace(' ', '_')}"
            return {"id": f"gb-{name}", "name": name, "built": 1900, "notability": notability, "wikipediaUrl": url}

        local, castle, fort_town = entry("Local Favourite", 3), entry("Royal Castle", 7), entry("Fort Town", 90)
        world = self.root / "data" / "world"
        (world / "regions").mkdir(parents=True)
        ring = [[-9, 49], [2, 49], [2, 61], [-9, 61], [-9, 49]]
        feature = {
            "properties": {"slug": "gb", "name": "Britain"},
            "geometry": {"type": "Polygon", "coordinates": [ring]},
        }
        (world / "borders.geojson").write_text(json.dumps({"features": [feature]}), encoding="utf-8")
        region = {"slug": "gb", "name": "Britain", "nation": "Europe", "landmarks": [local, castle, fort_town]}
        region_path = world / "regions" / "gb.json"
        region_path.write_text(json.dumps(region), encoding="utf-8")
        index = {"regions": [{"slug": "gb", "name": "Britain", "tagline": "", "count": 3}]}
        index_path = world / "regions_index.json"
        index_path.write_text(json.dumps(index), encoding="utf-8")

        report = export_atlas(self.db_path, self.root / "data", "world", keep_existing=True)

        landmarks = json.loads(region_path.read_text(encoding="utf-8"))["landmarks"]
        self.assertIn(local, landmarks)
        self.assertIn(castle, landmarks)  # unchanged, and not duplicated by the curated copy
        self.assertEqual(
            sorted(lm["name"] for lm in landmarks),
            ["Ancient Abbey Ruins", "Grand Bascule Bridge", "Local Favourite", "Offshore Reef", "Royal Castle"],
        )
        self.assertEqual([r["name"] for r in report["removed"]], ["Fort Town"])
        updated = json.loads(index_path.read_text(encoding="utf-8"))["regions"][0]
        self.assertEqual(updated["count"], 5)
        self.assertIn("5 Notable Landmarks", updated["tagline"])

        # A clean export replaces the region: top 1, plus everything above the score threshold.
        def clean_names(**options) -> list[str]:
            export_atlas(self.db_path, self.root / "data", "world", top_n_per_region=1, **options)
            return sorted(lm["name"] for lm in json.loads(region_path.read_text(encoding="utf-8"))["landmarks"])

        self.assertEqual(clean_names(), ["Royal Castle"])
        self.assertEqual(clean_names(always_include_score=45), ["Ancient Abbey Ruins", "Grand Bascule Bridge", "Royal Castle"])

        # Places below the cap go to extras.json instead, without repeating the main ones.
        self.assertEqual(clean_names(extras_min_score=20), ["Royal Castle"])
        extras = json.loads((world / "extras.json").read_text(encoding="utf-8"))
        rows = [dict(zip(extras["fields"], row)) for row in extras["places"]]
        self.assertIn("Grand Bascule Bridge", [r["name"] for r in rows])
        self.assertNotIn("Royal Castle", [r["name"] for r in rows])
        self.assertTrue(all(r["notability"] >= 20 and r["regionSlug"] == "gb" for r in rows))


class ServedExtrasTest(unittest.TestCase):
    def test_every_listed_tile_is_served_and_ids_are_unique(self):
        client = app.test_client()
        for atlas in ("world", "us", "uk", "china"):
            tiles = client.get(f"/api/atlas/{atlas}/meta").get_json()["extraTiles"]
            self.assertTrue(tiles)
            ids = [lm["id"] for lm in load_all_landmarks(atlas)]
            for key in tiles:
                doc = client.get(f"/api/atlas/{atlas}/extras/{key}").get_json()
                lat, lng = doc["fields"].index("lat"), doc["fields"].index("lng")
                x, y = (int(part) for part in key.split("_"))
                for row in doc["places"]:
                    self.assertTrue(x * 5 <= row[lng] + 180 <= (x + 1) * 5 and y * 5 <= row[lat] + 90 <= (y + 1) * 5)
                    ids.append(row[0])
            self.assertEqual(len(ids), len(set(ids)), atlas)
            meta = client.get(f"/api/atlas/{atlas}/meta").get_json()
            self.assertEqual(meta["totalLandmarks"], len(ids))
            overview = client.get(f"/api/atlas/{atlas}/region/{meta['allSlug']}").get_json()
            self.assertTrue(overview["tagline"].startswith(f"{len(ids):,} Landmarks"), overview["tagline"])
        self.assertEqual(client.get("/api/atlas/world/extras/99_99").status_code, 404)
        self.assertEqual(client.get("/api/atlas/vegas/meta").get_json()["extraTiles"], [])

    def test_every_landmark_era_has_a_filter(self) -> None:
        for atlas in ("world", "us", "uk", *SPLIT_ATLASES):
            files = list(get_regions_dir(atlas).glob("*.json"))
            self.assertTrue(files, atlas)
            for path in files:
                doc = json.loads(path.read_text(encoding="utf-8"))
                eras = {era["id"] for era in doc.get("eras", ATLAS_CONFIG[atlas]["eras"])}
                self.assertLessEqual({place["era"] for place in doc["landmarks"]}, eras, path.name)

    def test_other_names_are_in_the_search_index(self) -> None:
        rows = app.test_client().get("/api/atlas/search-index").get_json()
        found = {row[4]: row for row in rows if row[0] in ("spain", "italy")}
        self.assertEqual(found["Sagrada Família"][8:], [None, None, "Basilica and Expiatory Church of the Holy Family"])
        self.assertIn("San Siro", found["Giuseppe Meazza Stadium"][10])
        self.assertTrue(all(len(row) in (8, 10, 11) for row in rows))

    def test_country_and_state_borders_are_detailed(self) -> None:
        shapes = {}
        for atlas, count in (("world", 238), ("us", 51)):
            borders = app.test_client().get(f"/api/atlas/{atlas}/borders").get_json()["features"]
            self.assertEqual(len(borders), count)
            for name, point in (("Michigan", (-87, 43.5)), ("Superior", (-88, 47.8)), ("Victoria", (33, -1))):
                inside = [f["properties"]["name"] for f in borders if point_in_geom(*point, f["geometry"])]
                self.assertEqual(inside, [], f"Lake {name} belongs to no {atlas} region")
            shapes.update({f["properties"]["slug"]: f["geometry"] for f in borders})
        self.assertGreater(sum(len(ring) for polygon in shapes["delaware"]["coordinates"] for ring in polygon), 100)
        self.assertTrue(point_in_geom(14.5146, 35.8989, shapes["malta"]), "Valletta")
        self.assertGreater(sum(len(ring) for polygon in shapes["hong-kong"]["coordinates"] for ring in polygon), 300)
        for slug, geometry in shapes.items():
            for polygon in geometry["coordinates"]:
                self.assertTrue(all(len(ring) >= 4 and ring[0] == ring[-1] for ring in polygon), slug)

    def test_antarctica(self) -> None:
        client = app.test_client()
        meta = client.get("/api/atlas/world/meta").get_json()
        self.assertEqual(meta["regionCount"], 236, "Antarctica is not a country")
        self.assertEqual([g["count"] for g in meta["grouped"] if g["group"] == "Antarctica"], [1])
        self.assertNotIn("group-antarctica", [o["slug"] for o in meta["overviews"]], "the same as the region")
        places = {p["name"]: p for p in client.get("/api/atlas/world/region/antarctica").get_json()["landmarks"]}
        self.assertLessEqual({"South Pole", "Mount Erebus", "McMurdo Station", "Scott's Hut", "Don Juan Pond"}, set(places))
        self.assertTrue(all(-90 <= p["lat"] < -60 for p in places.values()))
        self.assertEqual(places["South Pole"]["lat"], -90, "the round map reaches it")
        elsewhere = [p["name"] for p in load_all_landmarks("world") if p["lat"] < -60 and p["regionSlug"] != "antarctica"]
        self.assertEqual(elsewhere, [], "filed under a country")
        self.assertEqual([key for key in meta["extraTiles"] if int(key.split("_")[1]) * 5 - 90 < -60], [])

    def test_every_country_of_the_united_nations_is_there(self) -> None:
        self.assertEqual(len(set(UN_MEMBERS)), 193)
        client = app.test_client()
        regions = {r["slug"]: r for g in client.get("/api/atlas/world/meta").get_json()["grouped"] for r in g["items"]}
        shapes = {f["properties"]["slug"] for f in client.get("/api/atlas/world/borders").get_json()["features"]}
        self.assertEqual([slug for slug in UN_MEMBERS if not regions.get(slug, {}).get("count") or slug not in shapes], [])

    def test_corrected_locations_are_in_every_atlas(self) -> None:
        fixes = json.loads(Path("data/location-fixes.json").read_text(encoding="utf-8"))
        right = {fix["article"]: fix["at"] for fix in fixes.values()}
        seen, wrong = set(), []
        for atlas in ATLAS_CONFIG.keys() - {"vegas"}:
            for place in [*load_all_landmarks(atlas), *(p for tile in load_extra_tiles(atlas)[1].values() for p in tile)]:
                url = place["wikipediaUrl"] if isinstance(place, dict) else place[load_extra_tiles(atlas)[0].index("wikipediaUrl")]
                at = [place["lat"], place["lng"]] if isinstance(place, dict) else [place[load_extra_tiles(atlas)[0].index(k)] for k in ("lat", "lng")]
                title = title_of(url) if url else None
                if title in right:
                    seen.add(title)
                    wrong += [(atlas, title)] * (at != right[title])
        self.assertEqual(wrong, [], "run scripts/apply_location_fixes.py")
        self.assertEqual(right.keys() - seen, set())
        self.assertEqual([fix["article"] for fix in fixes.values() if fix["at"] == fix["was"]], [])

    def test_gibraltar_is_not_in_spain(self) -> None:
        client = app.test_client()
        places = client.get("/api/atlas/world/region/gibraltar").get_json()["landmarks"]
        self.assertEqual(len(places), 20)
        self.assertEqual([p["name"] for p in places if "Gibraltar" not in p["condition"] or "Spain" in p["summary"]], [])
        shapes = {f["properties"]["slug"]: f["geometry"] for f in client.get("/api/atlas/world/borders").get_json()["features"]}
        self.assertEqual([p["name"] for p in places if not point_in_geom(p["lng"], p["lat"], shapes["gibraltar"])], [])
        self.assertEqual([p["name"] for p in places if point_in_geom(p["lng"], p["lat"], shapes["spain"])], [])
        self.assertTrue(point_in_geom(-5.3475, 36.1680, shapes["spain"]), "La Línea")
        for atlas in ("world", "spain"):
            ours = [p["name"] for p in load_all_landmarks(atlas) if "gibraltar" in p["id"] and p["regionSlug"] != "gibraltar"]
            fields, tiles = load_extra_tiles(atlas)
            rows = [dict(zip(fields, row)) for tile in tiles.values() for row in tile]
            self.assertEqual(ours + [r["name"] for r in rows if "in Gibraltar" in r["condition"]], [])

    def test_monaco_and_vatican_city_have_their_own_places(self) -> None:
        client = app.test_client()
        for slug, country, count, best in (
            ("monaco", "france", 24, ["Circuit de Monaco", "Monte Carlo Casino", "Prince's Palace of Monaco"]),
            ("vatican", "italy", 29, ["St. Peter's Basilica", "Sistine Chapel", "Vatican Museums", "Laocoön and His Sons"]),
        ):
            region = client.get(f"/api/atlas/world/region/{slug}").get_json()
            west, south, east, north = json.loads(Path(f"data/world/regions/{slug}.json").read_text(encoding="utf-8"))["bbox"]
            places = region["landmarks"]
            self.assertEqual(len(places), count)
            self.assertEqual([p["name"] for p in places if not (west < p["lng"] < east and south < p["lat"] < north)], [])
            self.assertEqual(set(best) - {p["name"] for p in places}, set())
            self.assertEqual([p["name"] for p in places if p["summary"].endswith(("Italy.", "France."))], [])
            moved = {p["wikipediaUrl"] for p in places}
            for atlas in ("world", country):
                fields, tiles = load_extra_tiles(atlas)
                rows = [dict(zip(fields, row)) for tile in tiles.values() for row in tile]
                others = [p for p in load_all_landmarks(atlas) if p["regionSlug"] != slug] + rows
                self.assertEqual([p["name"] for p in others if p["wikipediaUrl"] in moved], [], f"also in {atlas}")

    def test_places_are_in_their_own_country(self) -> None:
        fixes = json.loads(Path("data/country-fixes.json").read_text(encoding="utf-8"))
        fields, tiles = load_extra_tiles("world")
        rows = [dict(zip(fields, row)) for tile in tiles.values() for row in tile]
        home = {title_of(p["wikipediaUrl"]): p["regionSlug"] for p in [*load_all_landmarks("world"), *rows] if title_of(p["wikipediaUrl"]) in fixes}
        self.assertEqual({t: home.get(t) for t in fixes if home.get(t) != fixes[t]["to"]}, {}, "run scripts/apply_country_fixes.py")
        self.assertEqual((home["Fisht Olympic Stadium"], home["Schengen Castle"], home["Ruins of Saint Paul's"]), ("russia", "luxembourg", "macao"))
        for atlas in ATLAS_CONFIG.keys() - {"vegas", "world", "us", "uk"}:
            fields, tiles = load_extra_tiles(atlas)
            rows = [dict(zip(fields, row)) for tile in tiles.values() for row in tile]
            strangers = [t for p in [*load_all_landmarks(atlas), *rows] if (t := title_of(p["wikipediaUrl"])) in fixes and fixes[t]["from"] == atlas]
            self.assertEqual(strangers, [], atlas)

    def test_disputed_areas_follow_one_rule(self) -> None:
        """The position of the United Nations and most countries, for the outlines and the places alike"""
        client = app.test_client()
        shapes = {f["properties"]["slug"]: f["geometry"] for f in client.get("/api/atlas/world/borders").get_json()["features"]}
        for what, lng, lat, slug in (
            ("Crimea", 34.1, 44.95, "ukraine"), ("Golan Heights", 35.69, 32.99, "syria"), ("Old City of Jerusalem", 35.2345, 31.7767, "palestine"),
            ("West Jerusalem", 35.205, 31.777, "israel"), ("Hebron", 35.1, 31.53, "palestine"), ("Haifa", 35.0, 32.8, "israel"),
        ):
            homes = [name for name in ("ukraine", "russia", "syria", "israel", "palestine") if point_in_geom(lng, lat, shapes[name])]
            self.assertEqual(homes, [slug], f"{what}: run scripts/build_disputed_areas.py")
        fields, tiles = load_extra_tiles("world")
        rows = [dict(zip(fields, row)) for tile in tiles.values() for row in tile]
        places = {p["name"]: p for p in [*rows, *load_all_landmarks("world")] if p["regionSlug"] in ("ukraine", "russia", "syria", "israel", "palestine")}
        for name, slug in {"Livadia Palace": "ukraine", "Or Qapi": "ukraine", "Nimrod Fortress": "syria", "Yad Vashem": "israel", "Western Wall": "palestine", "Zion Gate": "palestine"}.items():
            self.assertEqual(places[name]["regionSlug"], slug, name)
        self.assertEqual(places["Knesset building"]["condition"], "Building in Jerusalem")
        self.assertNotIn("crimea-disputed", [r["slug"] for g in client.get("/api/atlas/russia/meta").get_json()["grouped"] for r in g["items"]])

    def test_disputed_areas_name_both_countries(self) -> None:
        client = app.test_client()
        areas = client.get("/static/disputed.json").get_json()["features"]
        self.assertEqual([a["properties"]["name"] for a in areas], ["Crimea", "Golan Heights", "East Jerusalem"])
        slugs = {r["slug"] for g in client.get("/api/atlas/world/meta").get_json()["grouped"] for r in g["items"]}
        for area in areas:
            about = area["properties"]
            self.assertEqual({about["home"], *about["also"]} - slugs, set())
            self.assertNotIn(about["home"], about["also"])
            self.assertTrue(about["note"].endswith("."))
            places = client.get(f"/api/atlas/world/region/{about['home']}").get_json()["landmarks"]
            self.assertTrue([p for p in places if point_in_geom(p["lng"], p["lat"], area["geometry"])], about["name"])

    def test_every_country_has_a_card(self) -> None:
        client = app.test_client()
        cards = client.get("/static/countries.json").get_json()
        slugs = {r["slug"] for g in client.get("/api/atlas/world/meta").get_json()["grouped"] for r in g["items"]}
        self.assertEqual(slugs - cards.keys(), set(), "run scripts/build_countries.py")
        for slug, card in cards.items():
            self.assertTrue(card["name"] and card["article"], slug)
            self.assertNotRegex(card["name"], r"^Q\d+$|\(", slug)
            if anthem := card.get("anthem"):
                self.assertTrue(anthem["url"].startswith("https://upload.wikimedia.org/") and "?" not in anthem["url"], slug)
                self.assertRegex(anthem["licence"], r"(?i)public domain|cc0|cc by", slug)
        members = [cards[slug] for slug in UN_MEMBERS]
        self.assertEqual([c["name"] for c in members if not all(c.get(key) for key in ("flag", "capital", "people", "area", "languages", "money"))], [])
        self.assertGreater(sum("anthem" in c for c in members), 180)
        self.assertEqual(max(members, key=lambda c: c["people"][0])["name"], "India")

    def test_las_vegas_has_stored_photos(self) -> None:
        client = app.test_client()
        photos = client.get("/api/atlas/vegas/photos/strip").get_json()
        self.assertEqual(len(photos), 48)
        self.assertEqual([place for place, photo in photos.items() if not photo], ["hard-rock-guitar"])
        self.assertEqual([p for p in photos.values() if p and not re.match(r"^(en/)?[0-9a-f]{2}/[^/]+$", p)], [])

    def test_small_countries_have_true_outlines(self) -> None:
        client = app.test_client()
        shapes = {f["properties"]["slug"]: f["geometry"] for f in client.get("/api/atlas/world/borders").get_json()["features"]}
        for slug, country in (("monaco", "france"), ("san-marino", "italy"), ("vatican", "italy")):
            places = client.get(f"/api/atlas/world/region/{slug}").get_json()["landmarks"]
            places = [p for p in places if p["name"] != "Chemin des Révoires"]  # lies on the border itself
            outside = [p["name"] for p in places if not point_in_geom(p["lng"], p["lat"], shapes[slug])]
            self.assertEqual(outside, [], f"{slug}: run scripts/build_small_outlines.py")
            self.assertEqual([p["name"] for p in places if point_in_geom(p["lng"], p["lat"], shapes[country])], [], f"{slug} is also in {country}")
        self.assertTrue(point_in_geom(7.4018, 43.7448, shapes["france"]), "La Turbie, above Monaco")
        better = json.loads(Path("data/small-outlines.geojson").read_text(encoding="utf-8"))["features"]
        points = lambda geometry: str(geometry["coordinates"]).count("[")  # noqa: E731
        self.assertEqual(len(better), 40)
        rough = [f["properties"]["slug"] for f in better if abs(points(shapes[f["properties"]["slug"]]) - points(f["geometry"])) > 3]
        self.assertEqual(rough, [], "run scripts/build_small_outlines.py")
        for lng, lat, slug, what in (
            (1.7335, 42.5425, "andorra", "Pas de la Casa"), (103.9915, 1.3644, "singapore", "Changi Airport"),
            (6.0, 49.505, "luxembourg", "Esch-sur-Alzette"), (14.5189, 35.8997, "malta", "Fort St Elmo"),
        ):
            self.assertTrue(point_in_geom(lng, lat, shapes[slug]), what)

    def test_every_region_has_a_size(self) -> None:
        client = app.test_client()
        for atlas in ATLAS_CONFIG.keys() - {"vegas"}:
            regions = [r for g in client.get(f"/api/atlas/{atlas}/meta").get_json()["grouped"] for r in g["items"]]
            self.assertEqual([r["name"] for r in regions if not r.get("area")], [], "run scripts/build_sizes.py")
        area = {r["slug"]: r["area"] for g in client.get("/api/atlas/world/meta").get_json()["grouped"] for r in g["items"]}
        self.assertEqual(sorted(area, key=area.get)[:3], ["vatican", "monaco", "gibraltar"])
        self.assertEqual(max(area, key=area.get), "russia")
        self.assertTrue(330_000 < area["germany"] < 370_000)

    def test_china_is_split_into_provinces(self) -> None:
        client = app.test_client()
        meta = client.get("/api/atlas/china/meta").get_json()
        self.assertEqual((meta["regionCount"], [g["count"] for g in meta["grouped"]]), (31, [5, 3, 7, 6, 5, 5]))
        for overview in meta["overviews"]:
            region = client.get(f"/api/atlas/china/region/{overview['slug']}").get_json()
            self.assertTrue(region["landmarks"], overview["slug"])
        places = {p["name"]: p for p in load_all_landmarks("china")}
        self.assertEqual(places["Potala Palace"]["regionName"], "Tibet")
        self.assertEqual(places["Forbidden City"]["regionName"], "Beijing")
        for name in ("K2", "Cho Oyu", "Mount Paektu"):
            self.assertIn(name, places, "on the border")
        self.assertNotIn("Grand Lisboa", places, "in Macau")
        borders = client.get("/api/atlas/china/borders").get_json()["features"]
        self.assertEqual({f["properties"]["slug"] for f in borders}, {r["slug"] for g in meta["grouped"] for r in g["items"]})
        for name, point in (("Hong Kong", (114.17, 22.3)), ("Taipei", (121.55, 25.04))):
            self.assertFalse([f for f in borders if point_in_geom(*point, f["geometry"])], name)

    def test_split_countries(self) -> None:
        client = app.test_client()
        self.assertEqual(sorted(COUNTRIES), SPLIT_ATLASES)
        worker = (ROOT / "src" / "index.ts")
        for source in [ROOT / "static" / "app.js", *([worker] if worker.exists() else [])]:
            listed = source.read_text(encoding="utf-8").split("SPLIT_COUNTRIES = ")[1].split(";")[0]
            for atlas in SPLIT_ATLASES:
                self.assertRegex(listed, rf'(?m)^\s*"?{atlas}"?[:,]', source.name)
        for atlas, country in COUNTRIES.items():
            meta = client.get(f"/api/atlas/{atlas}/meta").get_json()
            regions = {r["name"]: r["slug"] for g in meta["grouped"] for r in g["items"]}
            self.assertEqual(set(regions), {n for names in country["groups"].values() for n in names}, atlas)
            self.assertEqual(len(set(regions.values())), len(regions), atlas)
            self.assertEqual(meta["allSlug"], f"all-{atlas}")
            borders = client.get(f"/api/atlas/{atlas}/borders").get_json()["features"]
            self.assertEqual({f["properties"]["slug"] for f in borders}, set(regions.values()), atlas)
            for overview in meta["overviews"]:
                response = client.get(f"/api/atlas/{atlas}/region/{overview['slug']}")
                self.assertEqual(response.status_code, 200, overview["slug"])
        for atlas, name, region in (
            ("canada", "CN Tower", "Ontario"),
            ("india", "Taj Mahal", "Uttar Pradesh"),
            ("italy", "Colosseum", "Lazio"),
            ("france", "Eiffel Tower", "Île-de-France"),
            ("japan", "Himeji Castle", "Kansai"),
            ("russia", "St. Basil's Cathedral", "Moscow"),
        ):
            found = [p["regionName"] for p in load_all_landmarks(atlas) if p["name"] == name]
            self.assertEqual(found, [region], name)

    def test_search_lists_copied_places_once(self) -> None:
        rows = app.test_client().get("/api/atlas/search-index").get_json()
        self.assertEqual([r[0] for r in rows if r[4] == "Taj Mahal"], ["india"])
        self.assertEqual([r[0] for r in rows if r[4] == "Statue of Liberty"], ["us"])
        self.assertEqual([r[0] for r in rows if r[4] == "Stonehenge"], ["uk"])
        self.assertEqual([r[0] for r in rows if r[4] == "Tower of London"], ["uk"])

    def test_places_of_the_day(self) -> None:
        response = app.test_client().get("/static/days.json")
        rows = json.loads(response.data)
        response.close()
        leap_year = [(date(2024, 1, 1) + timedelta(days)).strftime("%m-%d") for days in range(366)]
        self.assertEqual([row["day"] for row in rows], leap_year)
        places = {x["id"]: (x["name"], x["regionSlug"]) for x in app.test_client().get("/api/atlas/world/region/all-world").get_json()["landmarks"]}
        self.assertEqual([row for row in rows if places.get(row["id"]) != (row["name"], row["region"])], [])
        self.assertTrue(all(row.get("text", ".").endswith(".") for row in rows))

    def test_quiz_capitals(self) -> None:
        response = app.test_client().get("/static/capitals.json")
        rows = json.loads(response.data)
        response.close()
        capitals = {row["country"]: row for row in rows}
        self.assertEqual(len(capitals), len(rows), "one for each country")
        expected = {
            "france": "Paris", "canada": "Ottawa", "australia": "Canberra", "brazil": "Brasília",
            "burundi": "Gitega", "tanzania": "Dodoma", "myanmar": "Naypyidaw", "c-te-d-ivoire": "Yamoussoukro",
            "nigeria": "Abuja", "kazakhstan": "Astana", "cyprus": "Nicosia", "south-africa": "Pretoria",
        }
        self.assertEqual({slug: capitals[slug]["name"] for slug in expected}, expected)
        borders = app.test_client().get("/api/atlas/world/borders").get_json()["features"]
        shapes = {f["properties"]["slug"]: f["geometry"] for f in borders}
        self.assertLessEqual(capitals.keys(), shapes.keys())
        level = {row["name"]: row["level"] for row in rows}
        self.assertEqual(set(level.values()), {1, 2, 3, 4, 5})
        self.assertEqual({level[name] for name in ("Paris", "Berlin", "London")}, {1})
        self.assertEqual({level[name] for name in ("Funafuti", "Moroni")}, {5})
        for slug in expected.keys() - {"cyprus"}:  # Nicosia lies on the dividing line
            self.assertTrue(point_in_geom(capitals[slug]["lng"], capitals[slug]["lat"], shapes[slug]), slug)


class NamingTest(unittest.TestCase):
    def test_names(self) -> None:
        wiki = "https://en.wikipedia.org/wiki/"
        self.assertEqual(place_name("Harmandir Sahib", wiki + "Golden_Temple"), "Golden Temple")
        self.assertEqual(other_names("Golden Temple", wiki + "Golden_Temple"), "Harmandir Sahib")
        self.assertEqual(place_name("Temple of Kukulcan", wiki + "El_Castillo,_Chichen_Itza"), "Temple of Kukulcan")
        self.assertEqual(other_names("Temple of Kukulcan", wiki + "El_Castillo,_Chichen_Itza"), "El Castillo, Chichen Itza")
        self.assertEqual(other_names("Mosque of Omar", wiki + "Mosque_of_Omar_(Jerusalem)"), "")

    def test_descriptions_name_the_region_once(self) -> None:
        for condition, region, atlas, expected in (
            ("Ancient city in northern Israel", "Israel", "world", "Ancient city in northern Israel"),
            ("Palace", "South Korea", "world", "Palace in South Korea"),
            ("Municipal building", "United States of America", "world", "Municipal building in the United States"),
            ("Dam in Ngawa, Sichuan,", "China", "world", "Dam in Ngawa, Sichuan, China"),
            ("Church building in Jerusalem, Israel", "Palestine", "world", "Church building in Jerusalem, Israel"),
            ("Lake in United States of America", "Oregon", "us", "Lake in Oregon, United States of America"),
            ("Church in Birmingham, UK", "West Midlands", "uk", "Church in Birmingham, West Midlands, UK"),
            ("Museum in China", "Sichuan", "china", "Museum in Sichuan, China"),
            ("Hotel in New York City", "New York", "us", "Hotel in New York City"),
            ("Stadium in in Prague, Czech Republic.", "Czechia", "world", "Stadium in Prague, Czech Republic"),
        ):
            text = place_text(condition, region, atlas)
            self.assertEqual(text, expected)
            self.assertEqual(place_text(text, region, atlas), text, "a second run changes nothing")
        self.assertEqual(tidy_condition("Park in Ohio, USA, USA, USA"), "Park in Ohio, USA")
        self.assertEqual(tidy_condition("Street in Luxembourg, Luxembourg"), "Street in Luxembourg, Luxembourg")
        self.assertEqual(summary("Fort", "Fort in the U.S."), "Fort — Fort in the U.S.")

    def test_photo_addresses(self) -> None:
        # The same examples are in test/photos.test.ts
        server, end = "https://thumb.wikimedia.org/wikipedia", "?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=thumbnail"
        for short, url in (
            ("fb/Monumento_1950.jpg", f"{server}/commons/thumb/f/fb/Monumento_1950.jpg/330px-Monumento_1950.jpg{end}"),
            ("en/0a/Logo.svg", f"{server}/en/thumb/0/0a/Logo.svg/330px-Logo.svg.png{end}"),
            ("https://example.org/a.jpg", "https://example.org/a.jpg"),
        ):
            self.assertEqual(shorten(url), short)
            self.assertEqual(expand(short), url)
        small = f"{server}/commons/6/65/Small.jpg{end}"
        self.assertEqual(shorten(small), small, "a small picture has no thumbnail address")
        self.assertEqual(shorten(None), "")

    def test_photos_follow_redirects(self) -> None:
        answer = {
            "normalized": [{"from": "ur", "to": "Ur"}],
            "redirects": [{"from": "Old name", "to": "New name"}],
            "pages": [{"title": "Ur"}, {"title": "New name", "thumbnail": {"source": "https://example.org/b.jpg"}}],
        }
        self.assertEqual(photos_by_title(["ur", "Old name", "Unanswered"], answer), {"ur": "", "Old name": "https://example.org/b.jpg"})
        self.assertEqual(title_of("https://en.wikipedia.org/wiki/Caf%C3%A9_X"), "Café X")
        self.assertIsNone(title_of("https://en.wikipedia.org/wiki/Special:Search?search=x"))

    def test_chosen_photos_are_in_use_and_can_be_put_back(self) -> None:
        photos = json.loads(Path("data/photos.json").read_text(encoding="utf-8"))["photos"]
        choices = json.loads(Path("data/photo-choices.json").read_text(encoding="utf-8"))
        self.assertEqual(with_choices(photos), photos, "run scripts/build_photos.py --apply-choices")
        self.assertEqual([title for title, choice in choices.items() if set(choice) != {"use", "was"}], [])
        former = with_choices(photos, "was")
        self.assertEqual(former["Eiffel Tower"], choices["Eiffel Tower"]["was"])
        self.assertEqual(with_choices(former), photos)

    def test_light_borders_have_the_same_countries(self) -> None:
        client = app.test_client()
        full, light = (client.get(f"/api/atlas/world/{name}").get_json()["features"] for name in ("borders", "borders-light"))
        self.assertEqual([f["properties"] for f in light], [f["properties"] for f in full])
        self.assertTrue(all(f["geometry"]["coordinates"] for f in light))
        shapes = {f["properties"]["slug"]: f["geometry"] for f in light}
        self.assertTrue(point_in_geom(2.35, 48.85, shapes["france"]))
        self.assertFalse(point_in_geom(2.35, 48.85, shapes["germany"]))

    def test_photos_are_served_with_the_places(self) -> None:
        client = app.test_client()
        ids = {lm["id"] for lm in client.get("/api/atlas/world/region/italy").get_json()["landmarks"]}
        photos = client.get("/api/atlas/world/photos/italy").get_json()
        self.assertTrue(photos)
        self.assertLessEqual(set(photos), ids)
        self.assertEqual(client.get("/api/atlas/world/photos/atlantis").status_code, 404)
        tile = client.get("/api/atlas/world/extras/38_26").get_json()
        self.assertEqual(len(tile["photos"]), len(tile["places"]))


if __name__ == "__main__":
    unittest.main()
