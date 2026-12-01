"""How sync.py turns OpenRift's catalog into the page's cards: python3 -m unittest discover test"""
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


if __name__ == "__main__":
    unittest.main()
