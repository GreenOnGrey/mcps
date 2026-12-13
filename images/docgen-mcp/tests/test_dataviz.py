"""Unit tests of the dataviz methods (FTR.NAB.CHAT-0003 qa DTV-01…DTV-14).

python -m unittest discover -s tests — Node.js and ECharts are checked by
test.sh; these tests cover the deterministic Python part.
"""

from __future__ import annotations

import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from docgen import dataviz


class PaletteTest(unittest.TestCase):
    def test_pair_and_verdict(self):
        r = dataviz.validate_palette(["#6d4aff", "#ffffff"])
        self.assertEqual(len(r["pairs"]), 1)
        self.assertGreater(r["pairs"][0]["contrast"], 4.5)
        self.assertTrue(r["pairs"][0]["pass"])

    def test_surface_default(self):
        r = dataviz.validate_palette(["#6d4aff", "#12a876"])
        self.assertEqual(r["surface"], "#ffffff")
        self.assertFalse(r["pairs"][0]["pass"])
        self.assertTrue(r["pairs"][0]["suggestion"])


class RecommendTest(unittest.TestCase):
    def test_time_series(self):
        r = dataviz.recommend_chart({"types": {"month": "date", "sales": "number"}, "ordered": True}, "trend")
        self.assertEqual(r["recommended"][0]["type"], "line")

    def test_part_to_whole(self):
        r = dataviz.recommend_chart({"types": {"segment": "text", "value": "number"},
                                     "cardinality": {"segment": 4}, "part_to_whole": True}, "structure")
        self.assertIn(r["recommended"][0]["type"], {"pie", "bar"})

    def test_unknown_intent(self):
        r = dataviz.recommend_chart({"types": {"x": "text"}}, "unknown")
        self.assertTrue(r["recommended"] or r["reason"])


class ProfileTest(unittest.TestCase):
    def test_csv(self):
        with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8") as f:
            f.write("a,b,c\n1,2,x\n2,4,y\n3,6,z\n")
            path = f.name
        try:
            r = dataviz.profile_data(path)
            self.assertEqual(r["rows"], 3)
            self.assertEqual(r["cols"], 3)
            self.assertEqual(r["columns"][0]["type"], "number")
            self.assertEqual(r["columns"][1]["nulls"], 0)
            self.assertTrue(any(c["a"] == "a" and c["b"] == "b" for c in r["correlations"]))
        finally:
            os.unlink(path)


if __name__ == "__main__":
    unittest.main()
