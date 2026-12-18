import unittest
from app import app


class TestWorldLandmarksAtlas(unittest.TestCase):
    def setUp(self):
        app.config["TESTING"] = True
        self.client = app.test_client()

    def test_index_page(self):
        res = self.client.get("/")
        self.assertEqual(res.status_code, 200)
        self.assertIn(b"3D World Landmarks Atlas", res.data)

    def test_atlas_meta(self):
        for atlas in ("world", "us", "uk", "vegas"):
            with self.subTest(atlas=atlas):
                res = self.client.get(f"/api/atlas/{atlas}/meta")
                self.assertEqual(res.status_code, 200)
                data = res.get_json()
                self.assertEqual(data["atlas"], atlas)
                self.assertGreater(data["totalLandmarks"], 0)

    def test_atlas_borders(self):
        for atlas in ("world", "us", "uk", "vegas"):
            with self.subTest(atlas=atlas):
                res = self.client.get(f"/api/atlas/{atlas}/borders")
                self.assertEqual(res.status_code, 200)
                data = res.get_json()
                self.assertEqual(data["type"], "FeatureCollection")

    def test_atlas_regions(self):
        cases = [
            ("world", "all-world"),
            ("world", "group-europe"),
            ("us", "all-us"),
            ("uk", "all-uk"),
            ("vegas", "strip"),
        ]
        for atlas, slug in cases:
            with self.subTest(atlas=atlas, slug=slug):
                res = self.client.get(f"/api/atlas/{atlas}/region/{slug}")
                self.assertEqual(res.status_code, 200)
                data = res.get_json()
                self.assertEqual(data["total"], len(data["landmarks"]))
                self.assertGreater(data["total"], 0)

    def test_extra_places_are_optional(self):
        for atlas in ("world", "us", "uk", "vegas"):
            with self.subTest(atlas=atlas):
                tiles = self.client.get(f"/api/atlas/{atlas}/meta").get_json()["extraTiles"]
                for key in tiles:
                    self.assertEqual(self.client.get(f"/api/atlas/{atlas}/extras/{key}").status_code, 200)
                self.assertEqual(self.client.get(f"/api/atlas/{atlas}/extras/99_99").status_code, 404)
        self.assertGreater(len(self.client.get("/api/atlas/search-index").get_json()), 0)

    def test_unknown_atlas_and_region_return_404(self):
        self.assertEqual(self.client.get("/api/atlas/mars/meta").status_code, 404)
        self.assertEqual(self.client.get("/api/atlas/world/region/atlantis").status_code, 404)


if __name__ == "__main__":
    unittest.main()
