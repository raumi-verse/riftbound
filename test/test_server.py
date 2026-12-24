"""The sync server over real HTTP on a free port with a fresh database: python3 -m unittest discover test"""
import base64
import http.client
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402

server.Handler.log_message = lambda *a: None  # no request lines in the test output


class Server(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        db = str(Path(self.dir.name) / "rb.sqlite")
        server.DB(db).add_user("ann", "secret-ann")
        server.DB(db).add_user("bob", "secret-bob")
        self.srv = server.make_server(db, "127.0.0.1", 0, origins=["https://rb.raumi.dev"])
        self.url = f"http://127.0.0.1:{self.srv.server_address[1]}"
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
        self.dir.cleanup()

    def call(self, method, path, body=None, token=None, headers=None):
        h = {"Content-Type": "application/json", **(headers or {})}
        if token:
            h["Authorization"] = "Bearer " + token
        req = urllib.request.Request(self.url + path, method=method, headers=h,
                                     data=None if body is None else json.dumps(body).encode())
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.load(r) if r.status != 204 else None, r.headers
        except urllib.error.HTTPError as e:
            with e:
                return e.code, json.load(e), e.headers

    def login(self, name="ann", pw=None):
        s, b, _ = self.call("POST", "/login", {"name": name, "password": pw or f"secret-{name}"})
        self.assertEqual(s, 200, b)
        return b["token"]

    def sync(self, token, since=0, changes=()):
        s, b, _ = self.call("POST", "/sync", {"since": since, "changes": list(changes)}, token)
        self.assertEqual(s, 200, b)
        return b

    def test_health_and_login(self):
        self.assertEqual(self.call("GET", "/health")[0], 200)
        self.assertEqual(self.call("POST", "/login", {"name": "ann", "password": "nope"})[0], 401)
        self.assertEqual(self.call("POST", "/login", {"name": "nobody", "password": "x"})[0], 401)
        t = self.login("ANN", "secret-ann")  # names ignore case
        self.assertEqual(self.call("GET", "/me", token=t)[1], {"name": "ann", "passkey": False, "password": True})
        self.assertEqual(self.call("GET", "/me")[0], 401)
        self.assertEqual(self.call("GET", "/me", token="made-up")[0], 401)
        self.assertEqual(self.call("POST", "/logout", token=t)[0], 200)
        self.assertEqual(self.call("GET", "/me", token=t)[0], 401)

    def test_login_attempts_are_limited(self):
        for _ in range(server.LOGIN_TRIES[0]):
            self.assertEqual(self.call("POST", "/login", {"name": "ann", "password": "nope"})[0], 401)
        self.assertEqual(self.call("POST", "/login", {"name": "ann", "password": "secret-ann"})[0], 429)

    def test_sync_between_two_devices(self):
        phone, pc = self.login(), self.login()
        r = self.sync(phone, 0, [{"kind": "coll", "id": "OGN-001", "data": {"n": 3}, "updated": 100},
                                 {"kind": "deck", "id": "d1", "data": {"name": "Jinx"}, "updated": 100}])
        self.assertEqual(len(r["changes"]), 2)  # its own changes come back too, with the cursor after them
        got = self.sync(pc)
        self.assertEqual({(c["kind"], c["id"]) for c in got["changes"]}, {("coll", "OGN-001"), ("deck", "d1")})
        self.assertEqual(self.sync(pc, got["cursor"])["changes"], [])
        # the pc edits and deletes, the phone sees both
        self.sync(pc, got["cursor"], [{"kind": "coll", "id": "OGN-001", "data": {"n": 4}, "updated": 200},
                                      {"kind": "deck", "id": "d1", "deleted": True, "updated": 200}])
        back = {c["id"]: c for c in self.sync(phone, r["cursor"])["changes"]}
        self.assertEqual(back["OGN-001"]["data"], {"n": 4})
        self.assertTrue(back["d1"]["deleted"])
        self.assertIsNone(back["d1"]["data"])

    def test_newest_edit_wins(self):
        t = self.login()
        self.sync(t, 0, [{"kind": "coll", "id": "x", "data": {"n": 2}, "updated": 500}])
        self.sync(t, 0, [{"kind": "coll", "id": "x", "data": {"n": 9}, "updated": 400}])  # older, offline edit
        self.assertEqual(self.sync(t)["changes"][0]["data"], {"n": 2})
        far = server.now_ms() + 10**9  # a clock far ahead is capped, so a normal edit later still wins
        self.sync(t, 0, [{"kind": "coll", "id": "x", "data": {"n": 5}, "updated": far}])
        time.sleep(0.002)  # both are capped to a minute from now: not in the same millisecond
        self.sync(t, 0, [{"kind": "coll", "id": "x", "data": {"n": 6}, "updated": server.now_ms() + 120_000}])
        self.assertEqual(self.sync(t)["changes"][0]["data"], {"n": 6})

    def test_users_are_separate(self):
        a, b = self.login("ann"), self.login("bob")
        self.sync(a, 0, [{"kind": "coll", "id": "OGN-001", "data": {"n": 1}, "updated": 1}])
        self.assertEqual(self.sync(b)["changes"], [])
        self.sync(b, 0, [{"kind": "coll", "id": "OGN-001", "data": {"n": 7}, "updated": 1}])
        self.assertEqual(self.sync(a)["changes"][0]["data"], {"n": 1})

    def test_paging(self):
        t = self.login()
        n = server.PAGE + 5
        self.sync(t, 0, [{"kind": "coll", "id": f"c{i}", "data": {"n": 1}, "updated": 1} for i in range(n)])
        first = self.sync(t)
        self.assertTrue(first["more"])
        second = self.sync(t, first["cursor"])
        self.assertFalse(second["more"])
        self.assertEqual(len(first["changes"]) + len(second["changes"]), n)

    def test_restored_database_sends_everything(self):
        t = self.login()
        self.sync(t, 0, [{"kind": "coll", "id": "a", "data": {"n": 1}, "updated": 1}])
        self.assertEqual(len(self.sync(t, 999)["changes"]), 1)

    def test_bad_input(self):
        t = self.login()
        for ch in [{"kind": "Coll!", "id": "a", "data": {}, "updated": 1}, {"kind": "coll", "id": "", "data": {}, "updated": 1},
                   {"kind": "coll", "id": "a", "data": {}, "updated": "1"}, {"kind": "coll", "id": "a", "data": 3, "updated": 1}]:
            self.assertEqual(self.call("POST", "/sync", {"changes": [ch]}, t)[0], 400, ch)
        self.assertEqual(self.call("POST", "/sync", {"since": -1}, t)[0], 400)
        self.assertEqual(self.call("GET", "/nothing")[0], 404)
        self.assertEqual(self.call("DELETE", "/sync", token=t)[0], 405)

    def test_table_tokens(self):
        t = self.login()
        s, b, _ = self.call("POST", "/tokens", {"label": "my TTS"}, t)
        self.assertEqual(s, 200)
        tts = b["token"]
        self.assertEqual(self.call("POST", "/sync", {}, tts)[0], 403)  # a table token can't read the records
        self.assertEqual(self.call("GET", "/tokens", token=tts)[0], 403)
        listed = self.call("GET", "/tokens", token=t)[1]
        self.assertEqual({x["scope"] for x in listed}, {"app", "tts"})
        self.assertEqual([x["label"] for x in listed if x["scope"] == "tts"], ["my TTS"])
        bob = self.login("bob")
        self.assertEqual(self.call("DELETE", f"/tokens/{b['id']}", token=bob)[0], 404)  # not his
        self.assertEqual(self.call("DELETE", f"/tokens/{b['id']}", token=t)[0], 200)
        self.assertEqual(self.call("POST", "/logout", token=tts)[0], 401)

    def test_table_codes(self):
        t = self.login()
        make = lambda **b: self.call("POST", "/tokens/code", b, t)[1]["code"]  # noqa: E731
        enter = lambda code: self.call("POST", "/tts/login", {"code": code})  # noqa: E731
        s, b, _ = self.call("POST", "/tokens/code", {"label": "my TTS"}, t)
        self.assertEqual((s, b["minutes"]), (200, server.CODE_MINUTES))
        self.assertRegex(b["code"], "^[A-HJ-NP-Z2-9]{6}$")
        tables = lambda: [x["label"] for x in self.call("GET", "/tokens", token=t)[1] if x["scope"] == "tts"]  # noqa: E731
        self.assertEqual(tables(), [])  # nothing until it's used
        s, got, _ = enter(f" {b['code'][:3].lower()}-{b['code'][3:]} ")  # as somebody may type it
        self.assertEqual((s, got["decks"]), (200, 0))
        self.assertEqual(tables(), ["my TTS"])
        self.assertEqual(self.call("GET", "/tts/decks", token=got["token"])[0], 200)
        self.assertEqual(self.call("GET", "/tokens", token=got["token"])[0], 403)  # a table token like the others
        self.assertEqual(self.call("POST", "/tokens/code", {}, got["token"])[0], 403)  # which can't make more
        self.assertEqual(self.call("POST", "/tokens/code", {})[0], 401)
        self.assertEqual([enter(x)[0] for x in (b["code"], "", None, 7, ["x"])], [401] * 5)  # once only; not a code
        codes, late = self.srv.RequestHandlerClass.app.codes, make()
        codes.d[late] = (time.time() - 1, codes.d[late][1])
        self.assertEqual(enter(late)[0], 401)
        left = make()
        self.call("POST", "/logout", token=t)
        self.assertEqual(enter(left)[0], 401)  # ended with the login that made it

    def test_revoke_ends_codes(self):
        code = self.call("POST", "/tokens/code", {}, self.login())[1]["code"]
        server.DB(self.srv.RequestHandlerClass.app.db.path).revoke("ann")
        self.assertEqual(self.call("POST", "/tts/login", {"code": code})[0], 401)

    def test_guessing_codes_is_limited(self):
        t, one, all_ = self.login(), *server.CODE_TRIES
        code = self.call("POST", "/tokens/code", {}, t)[1]["code"]
        self.assertEqual({self.call("POST", "/tts/login", {"code": "0"})[0] for _ in range(one)}, {401})
        self.assertEqual(self.call("POST", "/tts/login", {"code": code})[0], 429)
        app = self.srv.RequestHandlerClass.app
        app.fails = {"codes": [time.time()] * all_}  # from many addresses
        self.assertEqual(self.call("POST", "/tts/login", {"code": code})[0], 429)
        app.fails = {}
        self.assertEqual(self.call("POST", "/tts/login", {"code": code})[0], 200)  # not used up by that
        self.assertEqual([self.call("POST", "/tokens/code", {}, t)[0] for _ in range(31)][-1], 429)

    def test_an_unread_body_isnt_the_next_request(self):
        """The tunnel sends everybody's requests over the same few connections."""
        def then_health(method, path, body, headers=None):
            c = http.client.HTTPConnection("127.0.0.1", self.srv.server_address[1], timeout=5)
            try:
                c.request(method, path, body, headers or {})
                r = c.getresponse()
                r.read()
                c.request("GET", "/health")  # on the same connection, or a new one if the server closed it
                h = c.getresponse()
                return r.status, h.status, json.loads(h.read())
            finally:
                c.close()
        well = (200, {"ok": True})
        smuggled = b"GET /login/methods HTTP/1.1\r\nHost: x\r\n\r\n"
        self.assertEqual(then_health("POST", "/sync", b"{}"), (401, *well))
        self.assertEqual(then_health("POST", "/tokens/code", smuggled), (401, *well))
        self.assertEqual(then_health("POST", "/nowhere", b"{}"), (404, *well))
        self.assertEqual(then_health("GET", "/login/methods", smuggled), (200, *well))
        self.assertEqual(then_health("OPTIONS", "/sync", b"{}"), (204, *well))
        self.assertEqual(then_health("POST", "/sync", b"x" * (1 << 17)), (401, *well))
        self.assertEqual(then_health("POST", "/login", iter([smuggled]), {"Transfer-Encoding": "chunked"}), (411, *well))
        self.srv.RequestHandlerClass.app.fails = {"codes": [time.time()] * server.CODE_TRIES[1]}
        self.assertEqual(then_health("POST", "/tts/login", b'{"code":"K7M2QX"}'), (429, *well))

    def test_new_password_logs_devices_out(self):
        t = self.login()
        db = server.DB(self.srv.RequestHandlerClass.app.db.path)
        self.assertTrue(db.set_password("ann", "another-one"))
        self.assertEqual(self.call("GET", "/me", token=t)[0], 401)
        self.login("ann", "another-one")

    def test_table_reads_decks_and_saves_games(self):
        app = self.login()
        tts = self.call("POST", "/tokens", {"label": "TTS"}, app)[1]["token"]
        self.sync(app, 0, [
            {"kind": "deck", "id": "d1", "data": {"name": "Jinx aggro", "status": "active", "legend": "OGN-251", "version": "v1"}, "updated": 1},
            {"kind": "deck", "id": "d2", "data": {"name": "Voli", "status": "pinned", "legend": "OGN-249", "version": "v2"}, "updated": 1},
            {"kind": "deck", "id": "d3", "data": {"name": "Old", "status": "archived", "version": None}, "updated": 1},
            {"kind": "deckver", "id": "v1", "data": {"deck": "d1", "n": 3, "code": "CEAAA", "ids": "OGN-251 OGN-030", "list": "Legend:\n1 Jinx"}, "updated": 1},
            {"kind": "deckver", "id": "v2", "data": {"deck": "d2", "n": 1, "code": "", "ids": "OGN-249", "list": "Legend:\n1 Volibear"}, "updated": 1},
        ])
        s, decks, _ = self.call("GET", "/tts/decks", token=tts)
        self.assertEqual(s, 200)
        self.assertEqual([(d["n"], d["name"], d["version"]) for d in decks], [(1, "Voli", 1), (2, "Jinx aggro", 3)])
        for key in ("2", "d1", "jinx", "JINX AGGRO", "aggro"):
            s, d, _ = self.call("GET", "/tts/deck/" + urllib.parse.quote(key), token=tts)
            self.assertEqual((s, d["id"], d["code"], d["n"]), (200, "d1", "CEAAA", 3), key)
        self.assertEqual(self.call("GET", "/tts/deck/nope", token=tts)[0], 404)
        self.assertEqual(self.call("GET", "/tts/deck/old", token=tts)[0], 404)  # found by name, but has no list
        self.assertEqual(self.call("GET", "/tts/decks", token=self.login("bob"))[1], [])  # another account

        game = {"id": "tts-abc", "deck": "d1", "result": "win", "first": True, "me": {"conquer": 5, "hold": 3, "extra": 0},
                "opp": {"conquer": 2, "hold": 2, "extra": 0}, "oppLegend": "OGN-249", "oppList": "1 Volibear", "hacked": 1}
        self.assertEqual(self.call("POST", "/tts/match", game, tts)[0], 200)
        m = {c["id"]: c["data"] for c in self.sync(app)["changes"] if c["kind"] == "match"}["tts-abc"]
        self.assertEqual((m["deckver"], m["source"], m["needsNotes"], m["result"]), ("v1", "tts", True, "win"))
        self.assertNotIn("hacked", m)
        # notes written in the app survive the table sending the game again
        self.sync(app, 0, [{"kind": "match", "id": "tts-abc", "data": {**m, "notes": "close one", "tags": ["bo3"]}, "updated": server.now_ms()}])
        self.call("POST", "/tts/match", {**game, "result": "loss"}, tts)
        m = {c["id"]: c["data"] for c in self.sync(app)["changes"] if c["kind"] == "match"}["tts-abc"]
        self.assertEqual((m["notes"], m["tags"], m["result"], m["needsNotes"]), ("close one", ["bo3"], "loss", False))
        # pasted at the table instead of "rb deck": found by its code
        self.call("POST", "/tts/match", {"id": "tts-pasted", "code": "CEAAA", "result": "win"}, tts)
        m = {c["id"]: c["data"] for c in self.sync(app)["changes"] if c["kind"] == "match"}["tts-pasted"]
        self.assertEqual((m.get("deck"), m.get("deckver")), ("d1", "v1"))
        self.assertNotIn("code", m)
        self.call("POST", "/tts/match", {"id": "tts-other", "code": "ZZZZ", "result": "win"}, tts)
        m = {c["id"]: c["data"] for c in self.sync(app)["changes"] if c["kind"] == "match"}["tts-other"]
        self.assertNotIn("deck", m)
        # sent again after an edit from a device whose clock runs ahead
        self.sync(app, 0, [{"kind": "match", "id": "tts-other", "data": m, "updated": server.now_ms() + 30_000}])
        self.call("POST", "/tts/match", {"id": "tts-other", "result": "loss"}, tts)
        self.assertEqual({c["id"]: c["data"] for c in self.sync(app)["changes"]}["tts-other"]["result"], "loss")
        # from the Rift Atlas extension; its deck may come later, and nothing else changes then
        self.call("POST", "/tts/match", {"id": "atlas-1", "source": "atlas", "result": "loss", "oppName": "Eve"}, tts)
        self.call("POST", "/tts/match", {"id": "atlas-1", "source": "atlas", "deck": "d2"}, tts)
        self.call("POST", "/tts/match", {"id": "tts-odd", "source": "app", "result": "win"}, tts)
        ms = {c["id"]: c["data"] for c in self.sync(app)["changes"] if c["kind"] == "match"}
        self.assertEqual([ms["atlas-1"].get(k) for k in ("source", "deck", "deckver", "result", "oppName")], ["atlas", "d2", "v2", "loss", "Eve"])
        self.assertEqual(ms["tts-odd"]["source"], "tts")
        self.assertEqual(self.call("POST", "/tts/match", {"result": "win"}, tts)[0], 400)
        self.assertEqual(self.call("POST", "/tts/match", {"id": "x", "result": "maybe"}, tts)[0], 400)

    def test_cors(self):
        _, _, h = self.call("GET", "/health", headers={"Origin": "https://rb.raumi.dev"})
        self.assertEqual(h["Access-Control-Allow-Origin"], "https://rb.raumi.dev")
        _, _, h = self.call("GET", "/health", headers={"Origin": "http://localhost:8000"})
        self.assertEqual(h["Access-Control-Allow-Origin"], "http://localhost:8000")
        _, _, h = self.call("GET", "/health", headers={"Origin": "https://evil.example"})
        self.assertIsNone(h["Access-Control-Allow-Origin"])
        req = urllib.request.Request(self.url + "/sync", method="OPTIONS", headers={"Origin": "https://rb.raumi.dev"})
        with urllib.request.urlopen(req) as r:
            self.assertEqual(r.status, 204)
            self.assertIn("Authorization", r.headers["Access-Control-Allow-Headers"])


JPEG = b"\xff\xd8\xff\xe0" + b"a card" * 50


class Sharing(unittest.TestCase):
    """Links to a deck or the collection, and sending them: what others see, and above all what they don't."""
    setUp, tearDown, call, login, sync = Server.setUp, Server.tearDown, Server.call, Server.login, Server.sync

    def put(self, token, *recs):
        self.sync(token, 0, [{"kind": k, "id": i, "data": d, "updated": server.now_ms(), "deleted": d is None} for k, i, d in recs])

    def other(self, name="cyd"):
        self.srv.RequestHandlerClass.app.db.add_user(name, "pw-of-" + name)
        return self.call("POST", "/login", {"name": name, "password": "pw-of-" + name})[1]["token"]

    def records(self, token, kind):
        return {c["id"]: c["data"] for c in self.sync(token, 0, [])["changes"] if c["kind"] == kind and not c["deleted"]}

    def deck(self, t):
        self.put(t, ("deck", "d1", {"name": "Bombs", "version": "v1", "legend": "CUS-001", "notes": "SECRET plan", "tags": ["SECRET"]}),
                 ("deckver", "v1", {"deck": "d1", "n": 1, "list": "1 Ziggs (CUS-001)", "code": "", "ids": "CUS-001 OGN-001", "side": "CUS-003", "created": "2026-12-01"}),
                 ("match", "m1", {"deck": "d1", "result": "loss", "notes": "SECRET"}),
                 ("card", "CUS-001", {"name": "Ziggs", "type": "Legend", "makes": ["CUS-002", "Buff"], "pic": "a" * 40, "replaces": "Recruit", "created": "SECRET"}),
                 ("card", "CUS-002", {"name": "Mine", "type": "Unit", "pic": "https://spy.test/x.png"}), ("card", "CUS-003", {"name": "Side", "type": "Spell", "code": "RUM", "no": "10/18", "copyright": "©2026 Someone"}),
                 ("card", "CUS-004", {"name": "SECRET unreleased", "type": "Spell"}))

    def test_a_link_to_a_deck(self):
        t = self.login()
        self.deck(t)
        self.assertEqual(self.call("POST", "/shares", {"kind": "deck", "ref": "d1"})[0], 401)
        i = self.call("POST", "/shares", {"kind": "deck", "ref": "d1"}, t)[1]["id"]
        self.assertGreaterEqual(len(i), 20)
        self.assertEqual(self.call("POST", "/shares", {"kind": "deck", "ref": "d1"}, t)[1]["id"], i)
        s, b, _ = self.call("GET", "/shared/" + i)  # without a login
        self.assertEqual((s, b["name"], b["list"], sorted(b["cards"])), (200, "Bombs", "1 Ziggs (CUS-001)", ["CUS-001", "CUS-002", "CUS-003"]))
        self.assertEqual((b["cards"]["CUS-003"]["code"], b["cards"]["CUS-003"]["no"]), ("RUM", "10/18"))
        self.assertEqual(b["cards"]["CUS-003"]["copyright"], "©2026 Someone")
        self.assertNotIn("SECRET", json.dumps(b))
        self.assertNotIn("by", b)
        self.assertEqual(b["cards"]["CUS-001"]["pic"], "a" * 40)
        self.assertNotIn("replaces", b["cards"]["CUS-001"])
        self.assertNotIn("pic", b["cards"]["CUS-002"])  # another server's picture would tell it who looks
        self.assertNotIn("mine", self.call("GET", "/shared/" + i, token=self.other())[1])
        self.assertEqual({k: self.call("GET", "/shared/" + i, token=t)[1][k] for k in ("by", "mine")}, {"by": "ann", "mine": "d1"})
        self.assertEqual(self.call("GET", "/shared/" + i, token="ended")[0], 200)
        # it follows the deck, and ends with it
        self.put(t, ("deckver", "v2", {"deck": "d1", "n": 2, "list": "1 New", "ids": ""}), ("deck", "d1", {"name": "Bombs 2", "version": "v2"}))
        self.assertEqual(self.call("GET", "/shared/" + i)[1]["list"], "1 New")
        self.put(t, ("deck", "d1", None))
        self.assertEqual(self.call("GET", "/shared/" + i)[0], 404)

    def test_a_deck_brings_the_tokens_that_come_instead(self):
        t = self.login()
        self.deck(t)
        token = {"type": "Unit", "supertype": "Token"}
        self.put(t, ("card", "CUS-005", {**token, "name": "Snow Poro", "replaces": "Recruit", "makes": ["CUS-006"]}), ("card", "CUS-006", {**token, "name": "Crumb"}),
                 ("card", "CUS-007", {**token, "name": "SECRET coin", "replaces": "Gold"}), ("card", "CUS-008", {**token, "name": "SECRET old", "replaces": "Recruit", "gone": True}),
                 ("card", "CUS-009", {**token, "name": "SECRET odd", "replaces": ["Recruit"]}))
        i = self.call("POST", "/shares", {"kind": "deck", "ref": "d1"}, t)[1]["id"]
        got = lambda: self.call("GET", "/shared/" + i)[1]["cards"]  # noqa: E731
        self.assertEqual(sorted(got()), ["CUS-001", "CUS-002", "CUS-003"])  # a version from before they're noted
        v = self.records(t, "deckver")["v1"]
        self.put(t, ("deckver", "v1", {**v, "tokens": ["Buff", "Recruit"]}))
        self.assertEqual(sorted(got()), ["CUS-001", "CUS-002", "CUS-003", "CUS-005", "CUS-006"])
        self.assertNotIn("replaces", got()["CUS-005"])
        shared = lambda: self.call("GET", "/shared/" + i)[1]  # noqa: E731
        self.assertEqual(shared()["instead"], {"Recruit": "CUS-005"})
        # the deck's own choice: another one, or the table's
        d = self.records(t, "deck")["d1"]
        self.put(t, ("deck", "d1", {**d, "instead": {"Recruit": "CUS-006", "Buff": "CUS-001", "Gold": "CUS-007"}}))
        self.assertEqual((shared()["instead"], sorted(got())), ({"Recruit": "CUS-006"}, ["CUS-001", "CUS-002", "CUS-003", "CUS-006"]))
        self.put(t, ("deck", "d1", {**d, "instead": {"Recruit": None}}))
        self.assertEqual((shared()["instead"], sorted(got())), ({}, ["CUS-001", "CUS-002", "CUS-003"]))
        self.put(t, ("deck", "d1", {**d, "instead": "x"}))
        self.assertEqual(shared()["instead"], {"Recruit": "CUS-005"})
        self.assertNotIn("SECRET", json.dumps(got()))
        for odd in ("Recruit", 5, {"Recruit": 1}):
            self.put(t, ("deckver", "v1", {**v, "tokens": odd}))
            self.assertEqual(sorted(got()), ["CUS-001", "CUS-002", "CUS-003"], odd)

    def test_links_are_the_users_own(self):
        t, cyd = self.login(), self.other()
        self.deck(t)
        i = self.call("POST", "/shares", {"kind": "deck", "ref": "d1"}, t)[1]["id"]
        self.assertEqual(self.call("POST", "/shares", {"kind": "deck", "ref": "d1"}, cyd)[0], 404)  # not a deck of cyd's
        self.assertEqual(self.call("GET", "/shares", token=cyd)[1], [])
        self.call("DELETE", "/shares/" + i, token=cyd)
        self.assertEqual(self.call("GET", "/shared/" + i)[0], 200)
        self.assertEqual([(x["id"], x["ref"]) for x in self.call("GET", "/shares", token=t)[1]], [(i, "d1")])
        self.call("DELETE", "/shares/" + i, token=t)
        self.assertEqual(self.call("GET", "/shared/" + i)[0], 404)
        self.assertEqual(self.call("GET", "/shared/x'%20or%201=1")[0], 404)
        for bad in ({"kind": "match", "ref": "m1"}, {"kind": "coll", "ref": "sold"}, {"kind": "deck"}, {"kind": "deck", "ref": ["d1"]}):
            self.assertEqual(self.call("POST", "/shares", bad, t)[0], 400, bad)

    def test_a_collection(self):
        t = self.login()
        self.put(t, ("coll", "OGN-001", {"n": 7, "x": {"zh": 2, "foil": 1}, "bought": "SECRET"}), ("coll", "OGN-002", {"n": 1}), ("coll", "OGN-003", {"n": 5}),
                 ("aside", "OGN-001", {"": 9, "zh": 1}), ("aside", "OGN-404", {"": 2}), ("aside", "OGN-003", {"foil": 1}))
        link = lambda ref: self.call("GET", "/shared/" + self.call("POST", "/shares", {"kind": "coll", "ref": ref}, t)[1]["id"])[1]  # noqa: E731
        self.assertEqual(link("all"), {"kind": "coll", "scope": "all", "counts": {"OGN-001": {"n": 7, "x": {"zh": 2, "foil": 1}}, "OGN-002": {"n": 1}, "OGN-003": {"n": 5}}})
        # only what's aside, no more of a version than there are, and not a word on the rest
        self.assertEqual(link("spares"), {"kind": "coll", "scope": "spares", "counts": {"OGN-001": {"n": 5, "x": {"zh": 1}}}})

    def test_sending(self):
        t, cyd = self.login(), self.other()
        self.deck(t)
        send = lambda token=t, **b: self.call("POST", "/send", {"kind": "deck", "ref": "d1", **b}, token)  # noqa: E731
        self.assertEqual([send(to="nobody")[0], send(to="ANN")[0], send(to="cyd", ref="d9")[0]], [404, 400, 404])
        self.assertEqual(self.records(cyd, "sent"), {})
        self.assertEqual(send(to="Cyd", note="try it " + "x" * 900)[0], 200)
        (i, o), = self.records(cyd, "sent").items()
        self.assertEqual((o["what"], o["from"], o["deck"]["name"], len(o["note"])), ("deck", "ann", "Bombs", server.MAX_NOTE))
        self.assertNotIn("SECRET", json.dumps(o))
        self.assertEqual(self.records(cyd, "deck"), {})  # nothing of cyd's changed
        self.assertEqual(send(to="cyd", kind="coll", ref="spares")[0], 200)
        o = next(x for x in self.records(cyd, "sent").values() if x["what"] == "coll")
        self.assertEqual(self.call("GET", "/shared/" + o["share"])[1]["scope"], "spares")
        # blocked: ann isn't told, cyd gets nothing
        self.put(cyd, *[("sent", k, None) for k in self.records(cyd, "sent")], ("block", "ann", {"name": "ann"}))
        self.assertEqual(send(to="cyd")[:2], (200, {"ok": True}))
        self.assertEqual(self.records(cyd, "sent"), {})

    def test_no_flood(self):
        t, cyd = self.login(), self.other()
        self.deck(t)
        self.put(cyd, *[("sent", f"s{n}", {"what": "deck"}) for n in range(server.MOST_SENT)])
        self.assertEqual(self.call("POST", "/send", {"to": "cyd", "kind": "deck", "ref": "d1"}, t)[0], 409)
        self.assertEqual([self.call("POST", "/send", {"to": "x", "kind": "deck", "ref": "d1"}, t)[0] for _ in range(30)][-1], 429)

    def test_keeping_a_picture(self):
        t, cyd = self.login(), self.other()
        i = self.call("POST", "/pics", {"data": base64.b64encode(JPEG).decode()}, t)[1]["id"]
        self.assertEqual(self.call("POST", "/pics", {"id": i}, cyd)[1], {"id": i})
        with self.srv.RequestHandlerClass.app.db.write() as c:
            c.execute("delete from pics where user = (select id from users where name = 'ann')")
        with urllib.request.urlopen(f"{self.url}/pics/{i}.jpg") as r:
            self.assertEqual(r.read(), JPEG)
        self.assertEqual(self.call("POST", "/pics", {"id": "0" * 40}, cyd)[0], 404)


class OwnCards(unittest.TestCase):
    """Cards made on custom.html: their pictures, and how the table gets them."""
    setUp, tearDown, call, login, sync = Server.setUp, Server.tearDown, Server.call, Server.login, Server.sync

    def pic(self, token, data=JPEG):
        return self.call("POST", "/pics", {"data": base64.b64encode(data).decode()}, token)

    def put(self, token, *recs):
        self.sync(token, 0, [{"kind": k, "id": i, "data": d, "updated": server.now_ms(), "deleted": False} for k, i, d in recs])

    def user(self, name):
        return self.srv.RequestHandlerClass.app.db.one("select id from users where name = ?", name)["id"]

    def test_pictures(self):
        t = self.login()
        self.assertEqual(self.call("POST", "/pics", {"data": "x"})[0], 401)
        s, b, _ = self.pic(t)
        self.assertEqual(s, 200, b)
        with urllib.request.urlopen(f"{self.url}/pics/{b['id']}.jpg?format=1") as r:  # as the table asks: no login
            self.assertEqual((r.read(), r.headers["Content-Type"]), (JPEG, "image/jpeg"))
            self.assertIn("immutable", r.headers["Cache-Control"])
        self.assertEqual(self.pic(t)[1], b)  # the same one again
        self.assertEqual(self.pic(t, b"<svg onload=x>")[0], 400)
        self.assertEqual(self.pic(t, JPEG + b"0" * server.MAX_PIC)[0], 413)
        self.assertEqual(self.call("GET", "/pics/" + "0" * 40 + ".jpg")[0], 404)

    def test_files_are_the_users_alone(self):
        t, put = self.login(), lambda token, data: self.call("POST", "/files", {"data": base64.b64encode(data).decode()}, token)
        svg = b"<svg onload='x'/>"
        s, b, _ = put(t, svg)
        self.assertEqual(s, 200, b)
        self.assertEqual(base64.b64decode(self.call("GET", f"/files/{b['id']}", token=t)[1]["data"]), svg)
        self.assertEqual(self.call("GET", f"/files/{b['id']}")[0], 401)
        self.srv.RequestHandlerClass.app.db.add_user("cyd", "secret-cyd")
        other = self.call("POST", "/login", {"name": "cyd", "password": "secret-cyd"})[1]["token"]
        self.assertEqual(self.call("GET", f"/files/{b['id']}", token=other)[0], 404)
        self.assertEqual(put(t, b"")[0], 400)
        self.assertEqual(put(t, b"0" * (server.MAX_FILE + 1))[0], 413)

    def test_files_nothing_uses_go(self):
        t, db = self.login(), self.srv.RequestHandlerClass.app.db
        put = lambda data: self.call("POST", "/files", {"data": base64.b64encode(data).decode()}, t)[1].get("id")
        art, front, frame, gone = (put(x) for x in (b"art", b"front", b"frame", b"gone"))
        self.put(t, ("card", "CUS-001", {"name": "A", "type": "Unit", "art": {"file": art}, "front": {"file": front}}), ("card", "CUS-002", {"name": "B", "art": None}), ("frame", "f1", {"name": "F", "file": frame}))
        with db.write() as c:
            c.execute("update files set created = 0")
        new = put(b"new")
        self.assertEqual({r["id"] for r in db.all("select id from files")}, {art, front, frame, new})
        self.assertNotIn(gone, {art, front, frame, new})

    def test_a_shared_card_is_a_finished_picture(self):
        self.assertTrue(server.shared_card(1, "CUS-001", {"name": "A", "drawn": True})["drawn"])
        self.assertFalse(server.shared_card(1, "CUS-001", {"name": "A", "drawn": True, "art": {"file": "x"}})["drawn"])

    def test_a_shared_card_keeps_its_languages(self):
        pic = "a" * 40
        got = server.shared_card(1, "CUS-001", {"name": "A", "remind": True, "tr": {"ja": {"name": "あ", "pic": pic, "table": None}, "ko": {"name": "가", "pic": "https://x.example/p.jpg"}, "odd": 3}})
        self.assertEqual(got["tr"], {"ja": {"name": "あ", "pic": pic}, "ko": {"name": "가"}})
        self.assertTrue(got["remind"])
        self.assertNotIn("tr", server.shared_card(1, "CUS-001", {"name": "A", "tr": "x"}))

    def test_pictures_no_card_uses_go(self):
        t, db = self.login(), self.srv.RequestHandlerClass.app.db
        kept, gone, tongue = (self.pic(t, JPEG + x)[1]["id"] for x in (b"1", b"2", b"ja"))
        self.put(t, ("card", "CUS-001", {"name": "A", "type": "Unit", "pic": kept, "tr": {"ja": {"name": "あ", "pic": tongue}, "odd": None}}))
        with db.write() as c:
            c.execute("update pics set created = 0")
        new = self.pic(t, JPEG + b"3")[1]["id"]
        self.assertEqual({r["id"] for r in db.all("select id from pics")}, {kept, tongue, new})
        self.assertNotIn(gone, {kept, new})

    def test_a_card_for_the_table(self):
        c = server.tts_card(7, "CUS-001", {
            "name": "Ziggs, Loud", "type": "Unit", "supertype": "Champion", "champion": "Ziggs", "domains": ["Chaos", "Fury"], "energy": 3, "might": 4,
            "text": "When I conquer, play a 1 :rb_might: Mine unit token. :rb_exhaust:, :rb_energy_1::rb_rune_chaos:: Go.", "makes": ["CUS-002", "Buff"], "pic": "ab"}, {"CUS-002": {}})
        self.assertEqual(c["slug"], "U7-CUS-001")
        self.assertEqual(c["description"], "When I conquer, play a 1 [Might] Mine unit token. [Tap], [1][Chaos]: Go.")
        self.assertEqual(c["image"], "/pics/ab.jpg")
        self.assertEqual(c["notes"], {"slug": "U7-CUS-001", "type": "champion", "rarity": 1, "isSignature": False, "set": "Custom", "color_identity": "fury,chaos",
                                      "might": "4", "signature_key": "Ziggs", "spawn": "U7-CUS-002;Buff"})
        self.assertEqual(server.tts_text("[Equip :rb_energy_1: :rb_rune_fury:] (:rb_energy_1:: Go.) [Assault 2] [Tank]"), "[Equip] [1] [Fury] ([1]: Go.) [Assault 2] [Tank]")
        self.assertEqual(server.tts_text("When I enter -> Kill a {gear}.↵\nDraw 1."), "When I enter → Kill a gear.\nDraw 1.")
        self.assertIn("might_delta", server.tts_card(7, "CUS-001", {"name": "X", "type": "Gear", "text": "[Equip :rb_energy_1:]"}, {})["notes"])
        kinds = lambda **d: server.tts_card(7, "CUS-001", {"name": "X", **d}, {})["notes"]  # noqa: E731
        self.assertEqual(kinds(type="Unit", supertype="Token", might=1)["type"], "token")
        self.assertEqual(kinds(type="Spell", supertype="Signature")["type"], "signature spell")
        self.assertEqual(kinds(type="Legend", name="Ziggs, Bomber")["signature_key"], "Ziggs")
        instead = lambda **d: server.tts_card(7, "CUS-001", {"name": "X", "type": "Unit", "replaces": "Recruit", **d}, {}).get("replaces")  # noqa: E731
        self.assertEqual([instead(supertype="Token"), instead(), instead(supertype="Token", gone=True)], ["Recruit", None, None])
        gear = kinds(type="Gear", energy=2, might=1, text="[Equip]")
        self.assertEqual((gear["energy"], gear["might_delta"], gear["color_identity"]), ("2", "1", "grey"))
        self.assertNotIn("might_delta", kinds(type="Gear", energy=2))

    def test_a_deck_chooses_its_tokens(self):
        t = self.login()
        token = {"type": "Unit", "supertype": "Token"}
        rec = lambda kind, i, d: {"kind": kind, "id": i, "data": d, "updated": server.now_ms(), "deleted": False}  # noqa: E731
        self.sync(t, 0, [rec("card", "CUS-001", {**token, "name": "A", "replaces": "Recruit"}), rec("card", "CUS-002", {**token, "name": "B"}),
                         rec("card", "CUS-003", {**token, "name": "Old", "replaces": "Gold", "gone": True}), rec("card", "CUS-004", {"name": "Spell", "type": "Spell"}),
                         rec("deckver", "v1", {"deck": "d", "n": 1, "ids": "OGN-001", "code": "X"})])
        for instead, want in ((None, {"Recruit": "A"}), ({"Recruit": "CUS-002"}, {"Recruit": "B"}), ({"Recruit": None}, {}), ({"Gold": "CUS-003"}, {"Recruit": "A", "Gold": "Old"}),
                              ({"Recruit": "CUS-002", "Sprite": "CUS-002"}, {"Recruit": "B", "Sprite": "B"}), ({"Recruit": "CUS-004"}, {}), ({"Recruit": ["CUS-002"]}, {}), ([1], {"Recruit": "A"})):
            self.sync(t, 0, [rec("deck", "d", {"name": "D", "version": "v1", "instead": instead})])
            d = self.call("GET", "/tts/deck/D", token=t)[1]
            self.assertEqual({c["replaces"]: c["name"] for c in d["custom"] if "replaces" in c}, want, instead)
            self.assertLessEqual({"A", "B"}, {c["name"] for c in d["custom"]})  # all of them, for "spawn <name>"
        self.assertEqual([c["name"] for c in self.call("GET", "/tts/cards", token=t)[1] if "replaces" in c], ["A"])

    def test_decks_with_them(self):
        t = self.login()
        self.assertEqual(self.call("GET", "/tts/cards", token=t)[1], [])
        self.put(t, ("deck", "d1", {"name": "Plain", "version": "v1", "legend": "OGN-251"}), ("deckver", "v1", {"deck": "d1", "n": 1, "code": "ABC", "ids": "OGN-251 OGN-001"}),
                 ("deck", "d2", {"name": "Mine", "version": "v2", "legend": "CUS-001"}),
                 ("deckver", "v2", {"deck": "d2", "n": 1, "code": "", "ids": "CUS-001 OGN-202 OGN-001", "side": "CUS-003 OGN-002", "champ": "OGN-202"}))
        self.assertNotIn("custom", self.call("GET", "/tts/deck/Plain", token=t)[1])
        self.put(t, ("card", "CUS-001", {"name": "Ziggs, Bomber", "type": "Legend"}), ("card", "CUS-002", {"name": "Mine", "type": "Unit", "supertype": "Token"}),
                 ("card", "CUS-003", {"name": "Fuse", "type": "Spell"}), ("card", "CUS-004", {"name": "Other", "type": "Spell"}),
                 ("card", "CUS-005", {"name": "Old", "type": "Unit", "supertype": "Token", "gone": True}))
        u = f"U{self.user('ann')}-"
        d = self.call("GET", "/tts/deck/Plain", token=t)[1]
        self.assertEqual(([c["slug"] for c in d["custom"]], d["code"], "cards" in d), ([u + "CUS-002"], "ABC", False))
        d = self.call("GET", "/tts/deck/Mine", token=t)[1]
        self.assertEqual([c["slug"] for c in d["custom"]], [u + "CUS-001", u + "CUS-002", u + "CUS-003"])
        self.assertEqual(d["cards"], {"main": [u + "CUS-001", "OGN-202", "OGN-001"], "side": [u + "CUS-003", "OGN-002"], "champion": "OGN-202"})
        self.assertEqual(d["legend"], u + "CUS-001")
        self.assertEqual([c["name"] for c in self.call("GET", "/tts/cards", token=t)[1]], ["Ziggs, Bomber", "Mine", "Fuse", "Other"])
        self.assertEqual(self.call("GET", "/tts/cards", token=self.login("bob"))[1], [])  # each their own


class FakeOpenRift(BaseHTTPRequestHandler):
    """OpenRift's copies and decks as the Developer API serves them: keys with scopes, pages of PAGE, changes since a
    watermark (xid), and a full read instead when that watermark is older than what it still keeps (pruned)."""
    KEYS = {"good-key-0123456789": {"decks", "collection"}, "decks-only-key-0123": {"decks"}}
    PAGE = 2
    copies, deleted, seen = {}, [], []  # id -> copy (with its xid); [(id, xid)]; (method, path, user agent)
    xid, pruned = 1, 0

    def answer(self, status, body=None):
        data = b"" if body is None else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def area_ok(self, area):
        scopes = self.KEYS.get(self.headers.get("x-api-key"))
        if scopes is None:
            self.answer(401, {"message": "Unauthorized"})
        elif area not in scopes:
            self.answer(403, {"message": "Forbidden"})
        return bool(scopes and area in scopes)

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        self.seen.append(("GET", self.path, self.headers.get("User-Agent")))
        cls = FakeOpenRift
        if u.path == "/api/v1/decks" and self.area_ok("decks"):
            return self.answer(200, {"items": [{"deck": {"id": "d1", "name": "Jinx"}}]})
        if u.path != "/api/v1/copies" or not self.area_ok("collection"):
            return None if u.path in ("/api/v1/decks", "/api/v1/copies") else self.answer(404, {"message": "Not found"})
        out = lambda c: {k: v for k, v in c.items() if k != "xid"}  # noqa: E731
        if "since" in q and int(q["since"]) > cls.pruned:
            at = int(q.get("deltaCursor") or 0)
            changed = sorted((c for c in cls.copies.values() if c["xid"] > int(q["since"])), key=lambda c: c["id"])
            gone = [i for i, x in cls.deleted if x > int(q["since"])]
            rows, dels = changed[at:at + cls.PAGE], gone[at:at + cls.PAGE]
            drained = at + cls.PAGE >= max(len(changed), len(gone))
            return self.answer(200, {"items": [out(c) for c in rows], "nextCursor": None, "deletedIds": dels,
                                     "nextDeltaCursor": None if drained else str(at + cls.PAGE), **({"syncedXid": str(cls.xid)} if drained else {})})
        at = int(q.get("cursor") or 0)
        every = sorted(cls.copies.values(), key=lambda c: c["id"])
        page = every[at:at + min(int(q.get("limit", 5000)), cls.PAGE)]
        return self.answer(200, {"items": [out(c) for c in page], "nextCursor": str(at + cls.PAGE) if at + cls.PAGE < len(every) else None,
                                 "syncedXid": str(cls.xid), **({} if "cursor" in q else {"collectionIds": ["c1"]})})

    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.seen.append(("POST", self.path, self.headers.get("User-Agent")))
        if not self.area_ok("collection"):
            return None
        if self.path == "/api/v1/copies":
            items = [FakeOpenRift.put(c.get("id") or f"00000000-0000-4000-8000-{len(FakeOpenRift.copies):012d}", c["printingId"]) for c in b["copies"]]
            return self.answer(200, {"items": items})
        if self.path == "/api/v1/copies/dispose":
            for i in b["copyIds"]:
                FakeOpenRift.drop(i)
            return self.answer(204)
        self.answer(404, {"message": "Not found"})

    @classmethod
    def put(cls, cid, printing, **kw):
        cls.xid += 1
        cls.copies[cid] = {"id": cid, "printingId": printing, "collectionId": "c1", "notesPrivate": None, "grade": None,
                           "onLoan": False, "reserved": False, "isAltered": False, "links": [], **kw, "xid": cls.xid}
        return {k: v for k, v in cls.copies[cid].items() if k != "xid"}

    @classmethod
    def drop(cls, cid):
        cls.xid += 1
        cls.copies.pop(cid)
        cls.deleted.append((cid, cls.xid))

    def log_message(self, *a):
        pass


P1, P2 = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
KEY = "good-key-0123456789"


class OpenRiftKeys(Server):
    def setUp(self):
        super().setUp()
        FakeOpenRift.copies, FakeOpenRift.deleted, FakeOpenRift.seen, FakeOpenRift.xid, FakeOpenRift.pruned = {}, [], [], 1, 0
        self.fake = HTTPServer(("127.0.0.1", 0), FakeOpenRift)
        threading.Thread(target=self.fake.serve_forever, daemon=True).start()
        self.app = self.srv.RequestHandlerClass.app
        self.app.openrift = server.OpenRift(self.app.db, "s" * 32, f"http://127.0.0.1:{self.fake.server_address[1]}")
        self.t = self.login()

    def tearDown(self):
        self.fake.shutdown()
        self.fake.server_close()
        super().tearDown()

    def counts(self, fresh=True):
        s, b, _ = self.call("GET", "/openrift/copies" + ("?fresh=1" if fresh else ""), token=self.t)
        self.assertEqual(s, 200, b)
        return b["counts"]

    def test_without_a_secret(self):
        self.app.openrift = None
        self.assertEqual(self.call("GET", "/openrift", token=self.t)[0], 503)

    def test_key_is_checked_and_sealed(self):
        self.assertEqual(self.call("GET", "/openrift", token=self.t)[1], {"key": False})
        self.assertEqual(self.call("GET", "/openrift/copies", token=self.t)[0], 404)
        self.assertEqual(self.call("POST", "/openrift/key", {"key": "short"}, self.t)[0], 400)
        s, b, _ = self.call("POST", "/openrift/key", {"key": "wrong-key-0123456789"}, self.t)
        self.assertEqual((s, b["error"]), (400, "OpenRift refused that key"))
        s, b, _ = self.call("POST", "/openrift/key", {"key": KEY}, self.t)
        self.assertEqual((s, b["key"], b["scopes"]), (200, True, {"decks": "read", "collection": "read"}))
        self.assertNotIn(KEY, json.dumps(self.call("GET", "/openrift", token=self.t)[1]))
        stored = self.app.db.one("select key from openrift")["key"]
        self.assertNotIn(KEY, stored)
        self.assertEqual(self.app.openrift.sealed.open(stored), KEY)
        with self.assertRaises(ValueError):
            server.Sealed("t" * 32).open(stored)  # another secret
        with self.assertRaises(ValueError):
            self.app.openrift.sealed.open(stored[:-2] + ("AA" if stored[-2:] != "AA" else "BB"))  # changed
        self.assertTrue(all(ua == "rb (rb.raumi.dev)" for *_, ua in FakeOpenRift.seen))
        bob = self.login("bob")
        self.assertEqual(self.call("GET", "/openrift", token=bob)[1], {"key": False})  # each their own
        self.assertEqual(self.call("DELETE", "/openrift/key", token=self.t)[1], {"key": False})
        self.assertIsNone(self.app.db.one("select 1 from openrift"))

    def test_a_key_for_decks_only(self):
        s, b, _ = self.call("POST", "/openrift/key", {"key": "decks-only-key-0123"}, self.t)
        self.assertEqual(b["scopes"], {"decks": "read"})
        s, b, _ = self.call("GET", "/openrift/copies", token=self.t)
        self.assertEqual(s, 409, b)  # never 401: that would log the page out
        self.assertEqual(self.call("GET", "/openrift/decks", token=self.t)[1]["items"][0]["deck"]["name"], "Jinx")

    def test_collection_follows_changes(self):
        for i in range(5):
            FakeOpenRift.put(f"00000000-0000-4000-8000-00000000000{i}", P1 if i < 3 else P2)
        self.call("POST", "/openrift/key", {"key": KEY}, self.t)
        self.assertEqual(self.counts(False), {P1: 3, P2: 2})  # three pages of two
        n = len(FakeOpenRift.seen)
        self.assertEqual(self.counts(False), {P1: 3, P2: 2})
        self.assertEqual(len(FakeOpenRift.seen), n)  # still fresh: OpenRift isn't asked
        FakeOpenRift.drop("00000000-0000-4000-8000-000000000000")
        FakeOpenRift.put("00000000-0000-4000-8000-000000000003", P1)  # moved to another printing
        FakeOpenRift.put("00000000-0000-4000-8000-000000000009", P2)
        self.assertEqual(self.counts(), {P1: 3, P2: 2})
        self.assertTrue(all("since=" in p for _, p, _ in FakeOpenRift.seen[n:]))  # only the changes
        FakeOpenRift.pruned = FakeOpenRift.xid  # the changes are gone: a full read, and nothing stale stays
        FakeOpenRift.drop("00000000-0000-4000-8000-000000000001")
        FakeOpenRift.pruned = FakeOpenRift.xid
        self.assertEqual(self.counts(), {P1: 2, P2: 2})

    def test_add_and_remove(self):
        FakeOpenRift.put("00000000-0000-4000-8000-0000000000aa", P1, notesPrivate="signed by the artist")
        self.call("POST", "/openrift/key", {"key": KEY}, self.t)
        mine = "33333333-3333-4333-8333-333333333333"
        s, b, _ = self.call("POST", "/openrift/copies", {"copies": [{"printingId": P1, "id": mine}, {"printingId": P1}]}, self.t)
        self.assertEqual((s, b), (200, {"added": 2}))
        self.assertEqual(self.counts(False), {P1: 3})
        self.assertEqual(self.call("POST", "/openrift/copies", {"copies": [{"printingId": "OGN-001"}]}, self.t)[0], 400)
        s, b, _ = self.call("POST", "/openrift/copies/remove", {"printingId": P1, "n": 3}, self.t)
        self.assertEqual(s, 409, b)  # the one with notes stays
        self.assertEqual(self.call("POST", "/openrift/copies/remove", {"printingId": P1, "n": 2}, self.t)[1], {"removed": 2})
        self.assertEqual(list(FakeOpenRift.copies), ["00000000-0000-4000-8000-0000000000aa"])
        self.assertEqual(self.counts(), {P1: 1})

    def test_hourly_budget(self):
        old = server.OPENRIFT_BUDGET
        server.OPENRIFT_BUDGET = (3, 3600)
        try:
            self.call("POST", "/openrift/key", {"key": KEY}, self.t)  # two requests
            self.counts()
            s, b, _ = self.call("GET", "/openrift/copies?fresh=1", token=self.t)
            self.assertEqual(s, 429, b)
        finally:
            server.OPENRIFT_BUDGET = old


class Provider(BaseHTTPRequestHandler):
    """A token endpoint: checks what the server sends for a code and answers with the claims the test put there."""
    codes, seen = {}, []

    def do_POST(self):
        q = dict(urllib.parse.parse_qsl(self.rfile.read(int(self.headers["Content-Length"])).decode()))
        self.seen.append((self.path, q))
        c = self.codes.pop(q["code"], None)
        good = c and q["client_secret"] == "shh" and server.s256(q["code_verifier"]) == c["challenge"]
        part = base64.urlsafe_b64encode(json.dumps(c["claims"]).encode()).rstrip(b"=").decode() if good else ""
        body = json.dumps({"id_token": f"e30.{part}.sig"} if good else {"error": "invalid_grant"}).encode()
        self.send_response(200 if good else 400)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None


ISSUER, BACK = "https://id.example", "https://rb.raumi.dev/login.html"


class Passkeys(Server):
    def setUp(self):
        super().setUp()
        self.idp = HTTPServer(("127.0.0.1", 0), Provider)
        threading.Thread(target=self.idp.serve_forever, daemon=True).start()
        self.app = self.srv.RequestHandlerClass.app
        self.app.oidc = server.OIDC(ISSUER, "rb", "shh", "https://api.example", f"http://127.0.0.1:{self.idp.server_address[1]}")

    def tearDown(self):
        self.idp.shutdown()
        self.idp.server_close()
        super().tearDown()

    def start(self, verifier="v" * 43, token=None, **kw):
        s, b, _ = self.call("POST", "/oidc/start", {"challenge": server.s256(verifier), "return": BACK, **kw}, token)
        return s, dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(b["url"]).query)) if s == 200 else b

    def callback(self, q):
        try:
            with urllib.request.build_opener(NoRedirect).open(f"{self.url}/oidc/callback?" + urllib.parse.urlencode(q)) as r:
                return r.status, {}
        except urllib.error.HTTPError as e:
            with e:
                loc = e.headers.get("Location") or ""
                if loc:
                    self.assertTrue(loc.startswith(BACK + "#"), loc)
                return e.code, dict(urllib.parse.parse_qsl(loc.partition("#")[2]))

    def provider(self, q, **claims):
        c = {"iss": ISSUER, "aud": "rb", "exp": time.time() + 60, "nonce": q["nonce"], "sub": "sub-1", "preferred_username": "cleo", **claims}
        code = f"c{len(Provider.seen)}-{q['state'][:8]}"
        Provider.codes[code] = {"claims": c, "challenge": q["code_challenge"]}
        return self.callback({"code": code, "state": q["state"]})

    def finish(self, frag, verifier="v" * 43, token=None):
        s, b, _ = self.call("POST", "/oidc/finish", {"code": frag.get("code"), "verifier": verifier}, token)
        return s, b

    def passkey(self, **claims):
        return self.finish(self.provider(self.start()[1], **claims)[1])

    def test_new_account_and_again(self):
        self.assertEqual(self.call("GET", "/login/methods")[1], {"passkey": True})
        _, q = self.start()
        self.assertEqual((q["redirect_uri"], q["code_challenge_method"], q["client_id"]), ("https://api.example/oidc/callback", "S256", "rb"))
        status, frag = self.provider(q)
        self.assertEqual(status, 303)
        s, b = self.finish(frag)
        self.assertEqual((s, b["name"]), (200, "cleo"))
        self.assertEqual(self.call("GET", "/me", token=b["token"])[1], {"name": "cleo", "passkey": True, "password": False})
        self.assertEqual(self.call("POST", "/login", {"name": "cleo", "password": ""})[0], 401)  # no password, not an empty one
        s, b = self.passkey(preferred_username="renamed")  # the same person, whatever the name is now
        self.assertEqual((s, b["name"]), (200, "cleo"))

    def test_fonts_are_for_one_group(self):
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder)
        for n in ("Arpona-700.otf", "Lorimer No 2-300i.otf", "notes.txt", ".Arpona-700.otf.part"):
            with open(os.path.join(folder, n), "wb") as f:
                f.write(b"font " + n.encode())
        self.app.fonts = server.Fonts(self.app.db, folder, "fonts")
        self.assertIn("groups", self.start()[1]["scope"].split())
        fonts = lambda t: self.call("GET", "/fonts", token=t)  # noqa: E731
        _, member = self.passkey(groups=["friends", "fonts"])
        got = fonts(member["token"])[1]["fonts"]
        self.assertEqual([(f["family"], f["weight"], f["italic"]) for f in got], [("Arpona", 700, False), ("Lorimer No 2", 300, True)])
        self.assertEqual(base64.b64decode(got[0]["data"]), b"font Arpona-700.otf")
        _, other = self.passkey(sub="sub-2", preferred_username="dan", groups=["friends"])
        self.assertEqual(fonts(other["token"])[1], {"fonts": []})
        for i, odd in enumerate((None, "fonts", {"fonts": 1}, [["fonts"]])):  # only a list of names counts
            _, b = self.passkey(sub=f"odd-{i}", preferred_username=f"odd{i}", groups=odd)
            self.assertEqual(fonts(b["token"])[1], {"fonts": []}, odd)
        self.assertEqual(fonts(None)[0], 401)
        self.assertEqual(self.call("GET", "/fonts", token=self.call("POST", "/login", {"name": "ann", "password": "secret-ann"})[1].get("token"))[1], {"fonts": []})
        self.passkey(groups=[])  # taken out of the group: from the next login on, on every device
        self.assertEqual(fonts(member["token"])[1], {"fonts": []})

    def test_codes_and_states_work_once(self):
        _, q = self.start()
        _, frag = self.provider(q)
        self.assertEqual(self.callback({"code": "x", "state": q["state"]})[0], 400)
        self.assertEqual(self.finish(frag)[0], 200)
        self.assertEqual(self.finish(frag)[0], 401)
        self.assertEqual(self.callback({"code": "x", "state": "made-up"})[0], 400)

    def test_wrong_verifier_burns_the_code(self):
        _, frag = self.provider(self.start()[1])
        self.assertEqual(self.finish(frag, "w" * 43)[0], 401)
        self.assertEqual(self.finish(frag)[0], 401)

    def test_expired(self):
        _, q = self.start()
        self.app.oidc.states.d = {k: (0, v) for k, (_, v) in self.app.oidc.states.d.items()}
        self.assertEqual(self.provider(q)[0], 400)
        _, frag = self.provider(self.start()[1])
        self.app.oidc.codes.d = {k: (0, v) for k, (_, v) in self.app.oidc.codes.d.items()}
        self.assertEqual(self.finish(frag)[0], 401)

    def test_bad_claims(self):
        for bad in ({"nonce": "other"}, {"nonce": None}, {"aud": "another-client"}, {"aud": ["x"]}, {"aud": ["rb", "x"], "azp": "x"},
                    {"iss": "https://evil.example"}, {"exp": time.time() - 999}, {"exp": None}, {"sub": ""}, {"sub": None}):
            status, frag = self.provider(self.start()[1], **bad)
            self.assertEqual((status, "code" in frag, "error" in frag), (303, False, True), bad)

    def test_provider_says_no(self):
        _, q = self.start()
        self.assertIn("error", self.callback({"error": "access_denied", "state": q["state"]})[1])
        _, q = self.start()
        self.assertIn("error", self.callback({"code": "unknown", "state": q["state"]})[1])
        _, q = self.start()
        self.assertIn("error", self.callback({"code": "x", "state": q["state"], "iss": "https://evil.example"})[1])

    def test_return_pages(self):
        for ok in (BACK, "https://rb.raumi.dev/a/login.html", "http://localhost:8000/login.html"):
            self.assertEqual(self.start(**{"return": ok})[0], 200, ok)
        for bad in ("https://evil.example/login.html", "https://rb.raumi.dev@evil.example/login.html", "https://rb.raumi.dev.evil.example/login.html",
                    "https://rb.raumi.dev/decks.html", BACK + "#x", BACK + "?x", "null", "javascript:alert(1)//login.html", None, 3,
                    "https://rb.raumi.dev\\@evil.example/login.html", BACK + "\n"):
            self.assertEqual(self.start(**{"return": bad})[0], 400, bad)
        self.assertEqual(self.call("POST", "/oidc/start", {"challenge": "short", "return": BACK})[0], 400)

    def test_taken_name_and_email_never_match(self):
        s, b = self.passkey(preferred_username="ANN", email="ann@example.org", email_verified=True)
        self.assertEqual(s, 409)
        self.assertNotIn("token", b)

    def test_linking_keeps_the_account(self):
        t = self.login()
        self.sync(t, 0, [{"kind": "coll", "id": "OGN-001", "data": {"n": 3}, "updated": 100}])
        tts = self.call("POST", "/tokens", {"label": "TTS"}, t)[1]["token"]
        self.assertEqual(self.start(link=True)[0], 401)
        self.assertEqual(self.start(link=True, token=tts)[0], 401)
        _, frag = self.provider(self.start(link=True, token=t)[1])
        self.assertEqual(self.finish(frag, token=t)[1], {"name": "ann", "linked": True})
        s, b = self.passkey()
        self.assertEqual((s, b["name"]), (200, "ann"))
        self.assertEqual(self.sync(b["token"])["changes"][0]["data"], {"n": 3})
        self.assertEqual(self.call("GET", "/tts/decks", token=tts)[0], 200)
        bob = self.login("bob")  # the same passkey can't go to a second account
        _, frag = self.provider(self.start(link=True, token=bob)[1])
        self.assertEqual(self.finish(frag, token=bob)[0], 409)

    def test_link_only_by_the_account_that_asked(self):
        t = self.login()
        for other in (None, self.login("bob")):
            _, frag = self.provider(self.start(link=True, token=t)[1])
            self.assertEqual(self.finish(frag, token=other)[0], 401)
        self.assertFalse(self.call("GET", "/me", token=t)[1]["passkey"])

    def test_nopasswd_and_revoke(self):
        db = self.app.db
        self.assertIn("no passkey", db.no_password("ann"))
        t = self.login()
        _, frag = self.provider(self.start(link=True, token=t)[1])
        self.finish(frag, token=t)
        self.assertIsNone(db.no_password("ann"))
        self.assertEqual(self.call("POST", "/login", {"name": "ann", "password": "secret-ann"})[0], 401)
        _, b = self.passkey()
        self.assertTrue(db.revoke("ann"))
        for x in (t, b["token"]):
            self.assertEqual(self.call("GET", "/me", token=x)[0], 401)
        self.assertEqual(self.passkey(preferred_username="ann")[0], 409)  # no way back by making the account anew
        db.set_password("ann", "back-again")
        self.login("ann", "back-again")

    def test_too_many_starts(self):
        for _ in range(30):
            self.assertEqual(self.start()[0], 200)
        self.assertEqual(self.start()[0], 429)

    def test_without_provider(self):
        self.app.oidc = None
        self.assertEqual(self.call("GET", "/login/methods")[1], {"passkey": False})
        self.assertEqual(self.start()[0], 404)
        self.assertEqual(self.callback({"state": "x"})[0], 400)
        self.assertEqual(self.finish({"code": "x"})[0], 401)
        self.assertIsNone(server.OIDC.from_env({}))

    def test_older_database(self):
        p = str(Path(self.dir.name) / "old.sqlite")
        db = server.DB(p)
        db.add_user("old", "secret-old")
        db.conn().execute("drop table identities")
        again = server.DB(p)
        self.assertFalse(again.linked(1))
        self.assertEqual(again.one("select name from users")["name"], "old")


if __name__ == "__main__":
    unittest.main()
