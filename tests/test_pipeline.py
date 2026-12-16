import bz2
import json
import tempfile
import unittest
from pathlib import Path

from pipeline.curate import curate_from_db, haversine_meters
from pipeline.ingest_wikidata import ingest_dump
from pipeline.join_pageviews import join_pageviews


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
                51.5055, -0.0754, "Q145", ["Q1302299"],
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


if __name__ == "__main__":
    unittest.main()
