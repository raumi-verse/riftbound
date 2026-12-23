"""How sync.py turns OpenRift's catalog into the page's cards: python3 -m unittest discover test"""
import contextlib
import io
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import sync  # noqa: E402

SET = {"id": "s1", "slug": "UNL", "name": "Unleashed", "releases": {"EN": {"releasedAt": "2026-05-08"}}}
CHANNELS = [{"id": "c0", "slug": "nexus", "label": "Nexus Night", "parentId": None},
            {"id": "c1", "slug": "nexus-unl", "label": "Unleashed", "parentId": "c0"}]


def card(name, types=("unit",), supers=(), tags=(), **kw):
    return {"name": name, "types": list(types), "superTypes": list(supers), "domains": ["fury"], "tags": list(tags), "energy": 2,
            "might": 3, "power": 1, "errata": [], "bans": [], **kw}


def printing(cid, code, finish="normal", markers=(), channels=(), img="i1", **kw):
    return {"cardId": cid, "shortCode": code, "setId": "s1", "rarity": "rare", "artVariant": "normal", "isSigned": False,
            "isOvernumbered": False, "markers": list(markers), "finish": finish, "images": [{"imageId": img}] if img else [],
            "artist": "A", "printedRulesText": "[Shield] _(+1 :rb_might: while I\u2019m a defender.)_", "printedEffectText": None,
            "flavorText": None, "language": "EN", "size": "standard", "distributionChannels": [{"channel": c} for c in channels], **kw}


def catalog(cards, prints):
    return {"sets": [SET], "distributionChannels": CHANNELS, "cards": cards, "printings": {str(i): p for i, p in enumerate(prints)}}


class Build(unittest.TestCase):
    def test_printings(self):
        cards, sets, _ = sync.build(catalog({"a": card("Kog\u2019Maw, Caustic")}, [
            printing("a", "UNL-001", "normal"), printing("a", "UNL-001", "foil"),                   # one printing, both finishes
            printing("a", "UNL-001", "foil", ["promo"], ["nexus-unl"], img="i2"),                  # the Nexus Night promo
            printing("a", "UNL-001", "metal", ["promo"], img=None)]))                              # metal, no picture of its own
        c = cards[0]
        self.assertEqual(c["name"], "Kog'Maw, Caustic")
        self.assertEqual(c["text"], "[Shield] (+1 :rb_might: while I'm a defender.)")
        self.assertEqual([(p["id"], p["set"], p.get("foil"), p["promo"]) for p in c["printings"]],
                         [("UNL-001", "UNL", None, False), ("UNL-001-Nexus", "UNL-NN", "only", True), ("UNL-001-Metal", "UNL", None, True)])
        self.assertEqual(c["printings"][2]["img"], c["printings"][0]["img"])  # borrowed from the plain one
        self.assertEqual(c["printings"][1]["kind"], "Nexus Night · Unleashed")
        self.assertEqual([s["id"] for s in sets], ["UNL", "UNL-NN"])

    def test_legend_name_and_ids_kept(self):
        old = {"cards": [{"id": "UNL-002", "name": "Jinx, Loose Cannon", "printings": [{"id": "UNL-002", "set": "UNL", "promo": False},
                                                                                       {"id": "UNL-002-Old", "set": "UNL-NN", "promo": True}]}]}
        cards, _, aliases = sync.build(catalog({"j": card("Jinx, Rebel", supers=("champion",), tags=("Jinx",)),
                                                "l": card("Loose Cannon, Starter", types=("legend",), supers=("champion",), tags=("Jinx",))},
                                               [printing("j", "UNL-001"), printing("l", "UNL-002"),
                                                printing("l", "UNL-002", "foil", ["promo"], ["nexus-unl"])]), old)
        legend = next(c for c in cards if c["type"] == "Legend")
        self.assertEqual((legend["id"], legend["name"], legend["champion"], legend["supertype"]), ("UNL-002", "Jinx, Loose Cannon", "Jinx", None))
        self.assertEqual(aliases, {"UNL-002-Old": "UNL-002-Nexus"})

    def test_a_code_only_another_language_has(self):
        """Its number finds it, also where an older alias had taken the number for something else."""
        old = {"cards": [], "aliases": {"UNL-009": "UNL-001"}}
        _, _, aliases = sync.build(catalog({"a": card("Kog\u2019Maw, Caustic")}, [
            printing("a", "UNL-001"), printing("a", "UNL-001", language="SC"),
            printing("a", "UNL-009", language="SC"), printing("a", "UNL-001", "foil", ["promo"], ["lunar-new-year"], language="SC")]), old)
        self.assertEqual(aliases, {"UNL-009": "UNL-009-zh"})

    def test_openrift_links(self):
        links = {}
        cards, _, _ = sync.build(catalog({"a": card("Kog’Maw, Caustic")}, [
            printing("a", "UNL-001", "normal"), printing("a", "UNL-001", "foil"),                     # 0 1
            printing("a", "UNL-001", "foil", ["promo"], ["nexus-unl"]),                               # 2
            printing("a", "UNL-001", "normal", language="SC"), printing("a", "UNL-001", "foil", language="SC"),  # 3 4
            printing("a", "UNL-001", "foil", ["promo"], ["lunar-new-year"], language="SC"),           # 5 Chinese-only promo
            printing("a", "UNL-001", "foil", language="TC"),                                          # 6 traditional
            printing("a", "UNL-001", "normal", size="oversized")]), links=links)                      # 7 not a card in a deck
        self.assertEqual(links["cards"], {"a": "UNL-001"})
        self.assertEqual(links["printings"], {"0": ["UNL-001", ""], "1": ["UNL-001", "foil"], "2": ["UNL-001-Nexus", "foil"],
                                              "3": ["UNL-001", "zh"], "4": ["UNL-001", "zh-foil"],
                                              "5": ["UNL-001-LunarNewYear-zh", "zh-foil"], "6": ["UNL-001", "tc-foil"]})
        self.assertEqual(links["approx"], [])

    def test_words_of_the_game(self):
        """Keywords and their reminders per language, and what champions are called there."""
        en = "[Shield 2] (+2 :rb_might: while I\u2019m a defender.)\nGive a unit [Tank]. _(It must be assigned combat damage first.)_"
        cat = catalog({"a": card("Jinx, Rebel", supers=("champion",), tags=("Jinx",))}, [
            printing("a", "UNL-001", printedRulesText=en, printedName="Jinx, Rebel"),
            printing("a", "UNL-001", "foil", printedRulesText=en, printedName="Jinx, Rebel"),
            printing("a", "UNL-001", language="SC", printedRulesText="[坚盾2]（防守时:rb_might:+2。）", printedName="金克丝，暴走萝莉")])
        cat["keywords"] = {"Shield": {"translations": {"SC": "坚盾"}}, "Tank": {"translations": {"SC": "壁垒"}}}
        w = sync.words(cat)
        self.assertEqual(w["en"]["kw"]["shield 2"], ["Shield", "+2 :rb_might: while I\u2019m a defender.", None])
        self.assertEqual(w["en"]["kw"]["tank"], ["Tank", None, "It must be assigned combat damage first."])
        self.assertEqual(w["zh"]["kw"]["shield 2"][:2], ["坚盾", "防守时:rb_might:+2。"])
        self.assertEqual(w["zh"]["champs"], {"Jinx": "金克丝"})

    def test_languages(self):
        cards, sets, _ = sync.build(catalog({"a": card("Kog’Maw, Caustic")}, [
            printing("a", "UNL-001"), printing("a", "UNL-001", "foil"),
            printing("a", "UNL-001", "normal", img="zh1", language="SC"), printing("a", "UNL-001", "foil", img=None, language="SC"),
            printing("a", "UNL-001", "normal", img=None, language="FR"),                              # French, no picture yet
            printing("a", "UNL-001", "foil", ["promo"], ["lunar-new-year"], img=None, language="SC"),  # Chinese-only promo
            printing("a", "UNL-001", "foil", language="TC", img="tc1")]))
        ps = cards[0]["printings"]
        self.assertEqual(cards[0]["id"], "UNL-001")
        self.assertEqual([(p["id"], p.get("lang"), p.get("langs")) for p in ps],
                         [("UNL-001", None, {"fr": None, "tc": "tc1", "zh": "zh1"}), ("UNL-001-LunarNewYear-zh", "zh", None)])
        self.assertTrue(ps[1]["img"].endswith("/zh1-full.webp"))  # the plain printing's Chinese picture
        self.assertEqual(ps[1]["foil"], "only")


MAPPINGS = """
export const SET_MAP: Record<string, number> = {
  OGN: 0,
  OGS: 1, // Proving Grounds
  LGC: 2,
};
export const VARIANT_MAP: Record<string, number> = {
  "": 0, // Base variant (no suffix)
  a: 1,
  s: 2,
  "*": 2, // Alternative signed notation
  b: 3,
};
"""


class CodeNumbers(unittest.TestCase):
    NOW = {"sets": ["OGN", "OGS", "LGC"], "variants": ["", "a", "s", "b"]}

    def test_read(self):
        self.assertEqual(sync.read_code_numbers(MAPPINGS), self.NOW)

    def test_new_ones_are_added(self):
        self.assertEqual(sync.code_numbers({"sets": ["OGN", "OGS"], "variants": ["", "a"]}, lambda: MAPPINGS), self.NOW)
        self.assertEqual(sync.code_numbers(None, lambda: MAPPINGS), self.NOW)

    def test_anything_odd_keeps_the_old_ones(self):
        def offline():
            raise OSError("offline")
        for fetch in (offline, lambda: "404: Not Found", lambda: MAPPINGS.replace("LGC: 2", "LGC: 7"),
                      lambda: MAPPINGS.replace("OGS: 1", "OGX: 1"), lambda: MAPPINGS.replace("  LGC: 2,\n", "")):
            with contextlib.redirect_stderr(io.StringIO()) as err:
                self.assertEqual(sync.code_numbers(self.NOW, fetch), self.NOW)
            self.assertIn("::warning::", err.getvalue())


if __name__ == "__main__":
    unittest.main()
