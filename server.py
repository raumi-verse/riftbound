#!/usr/bin/env python3
"""Sync server for the page's collection, decks and matches (and the Tabletop Simulator table).

    python3 server.py adduser NAME         # asks for a password (or reads one line from stdin when piped)
    python3 server.py passwd NAME
    python3 server.py nopasswd NAME        # passkey only (it must have one); passwd NAME gives it a password again
    python3 server.py revoke NAME          # ends every session and table token, unlinks the passkey, no password
    python3 server.py users
    python3 server.py serve [--port 8080] [--db rb.sqlite] [--proxy]

Standard library only. The server mostly doesn't understand the data: the page keeps typed records (kind, id, data)
and /sync swaps changes both ways, newest edit wins per record. Each user has their own records; accounts are made
here, or by the first passkey login of someone the OpenID provider (Pocket ID) lets in.

    POST /login   {name, password, label?}         -> {token, name}
    GET  /login/methods                            -> {passkey: bool}
    POST /oidc/start {challenge, return, link?}    -> {url}     the provider's login page; link: to the logged in account
    GET  /oidc/callback                            the provider sends the browser back here, it goes on to return#code=…
    POST /oidc/finish {code, verifier}             -> {token, name}
    POST /logout                                   (the token used)
    GET  /me                                       -> {name}
    POST /sync    {since, changes:[{kind, id, data, updated, deleted}]}  -> {changes, cursor, more}
    GET  /tokens  POST /tokens {label}  DELETE /tokens/<id>              tokens for the Tabletop Simulator table
    POST /tokens/code {label}                      -> {code, minutes}   short enough to type at the table, good once
    POST /tts/login {code}                         -> {token, decks: how many}   the table's token for such a code
    GET  /tts/decks                                -> [{n, id, name, legend, status, version}]  pinned first, no archived
    GET  /tts/deck/<n | id | name>                 -> {id, name, legend, version, code, ids, list, custom?, cards?}
    GET  /tts/cards                                -> [the user's own cards, as in custom]
    POST /tts/match {id, deck?, result, me, opp, log, …}  a game from the table (sent again: the same game), or from
                                                   Rift Atlas (source: "atlas", sent by the extension in atlas/)
    GET  /health

Pictures of the user's own cards (the page's custom.html). Anyone with the address can see one, as everybody at the
table loads it; the address is made from the picture itself, so it can't be guessed:
    POST /pics {data: base64 of a JPEG}            -> {id}
    POST /pics {id}                                -> {id}     one of somebody else's, kept for a card taken from them
    GET  /pics/<id>.jpg                            the picture, without a login

What those are drawn from (artwork, frames), for the user alone; never handed out as anything a browser would open:
    POST /files {data: base64}                     -> {id}
    GET  /files/<id>                               -> {data: base64}

Sharing. A link shows a deck or a collection to anybody who has it, as it is when it's opened, until it's stopped: a
deck's name, list and own cards, never its notes, tags or games; of a collection all the counts, or only the copies put
aside as spares. Something sent waits in the friend's records (kind "sent") until they add or dismiss it; their records
of the kind "block" (id: a name in small letters) keep senders out, who aren't told:
    GET  /shares                                   -> [{id, kind, ref, created}]     the user's links
    POST /shares {kind: "deck" | "coll", ref: deck id | "all" | "spares"}  -> {id}   the same link when asked again
    DELETE /shares/<id>
    GET  /shared/<id>                              without a login: {kind: "deck", name, list, code, n, date, cards, instead, origin}
                                                   or {kind: "coll", scope, counts: {printing: {n, x?}}}; logged in also
                                                   by: whose it is, mine: the user's own
    POST /send {to: name, kind, ref, note?}        -> {ok}

OpenRift (openrift.app) keeps the collection and the decks; the user's API key for it stays here, sealed:
    GET  /fonts                                    -> {fonts: [{family, weight, italic, data}]}, none unless in the group
    GET  /openrift                                 -> {key: bool, scopes?, added?, synced?}
    POST /openrift/key {key}   DELETE /openrift/key        checked against OpenRift before it's kept
    GET  /openrift/copies[?fresh=1]                -> {counts: {OpenRift printing id: n}, synced}  (refreshed by changes)
    POST /openrift/copies {copies: [{printingId, id?, collectionId?}], batchId?}  -> {added}
    POST /openrift/copies/remove {printingId, n}   -> {removed}   plain copies only (no notes, grade, loan, trade)
    GET  /openrift/decks   GET /openrift/decks/<id>                as OpenRift gives them

Tokens go in "Authorization: Bearer …". A table token ("tts") only opens /tts/… .
--proxy trusts the client address in CF-Connecting-IP / X-Forwarded-For (behind Caddy or a Cloudflare Tunnel).
Passkeys: RB_OIDC_ISSUER, RB_OIDC_CLIENT_ID, RB_OIDC_CLIENT_SECRET, RB_PUBLIC_URL (this server's address), and
RB_OIDC_INTERNAL (the provider's address from here, if not the issuer's). Without them there are only passwords.
Fonts for a group: files in RB_FONTS (else "fonts" beside the database), for the provider's group RB_FONT_GROUP ("fonts").
OpenRift keys: RB_SECRET (32+ characters, seals the keys; without it there are no OpenRift routes), RB_OPENRIFT (its
address, default https://openrift.app).
Allowed page origins: RB_ORIGINS (comma separated, default https://rb.raumi.dev), plus localhost and file:// pages.
"""
import argparse
import base64
import getpass
import hashlib
import hmac
import json
import os
import re
import secrets
import signal
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlencode, urlsplit

MAX_PIC, MOST_PICS = 1 << 20, 2000  # bytes of a picture, pictures of a user
MAX_FILE, MOST_FILES = 5 << 20, 300 << 20  # bytes of a file, of all of a user's
PIC_WEEK = 7 * 86400e3  # a picture or file no card uses goes after this long (its card may still be on its way here)
MAX_BODY = 8 << 20  # a full sync of years of matches stays far below this, and a file in base64 below it
PAGE = 2000  # records per /sync answer; the page asks again while "more"
KIND = re.compile(r"^[a-z]{1,16}$")
LOGIN_TRIES = (10, 600)  # failed logins per address per that many seconds
# A code for the table is typed by hand, so it's short: 32^6 of them (no 0 O 1 I), for ten minutes. CODE_TRIES are the
# codes tried in LOGIN_TRIES' time from one address (a table's players share the host's) and from all of them together.
CODE_CHARS, CODE_LEN, CODE_MINUTES, CODE_TRIES = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6, 10, (20, 300)
SCHEMA = """
create table if not exists users (id integer primary key, name text unique not null collate nocase,
    pw text not null, seq integer not null default 0, created integer not null);
create table if not exists tokens (id integer primary key, user integer not null references users(id) on delete cascade,
    hash text unique not null, scope text not null, label text not null default '',
    created integer not null, used integer not null);
create table if not exists records (user integer not null references users(id) on delete cascade,
    kind text not null, id text not null, data text, updated integer not null, deleted integer not null default 0,
    seq integer not null, primary key (user, kind, id));
create table if not exists identities (issuer text not null, sub text not null,
    user integer not null references users(id) on delete cascade, created integer not null, primary key (issuer, sub));
create table if not exists memberships (user integer primary key references users(id) on delete cascade,
    groups text not null, seen integer not null);
create index if not exists records_seq on records (user, seq);
create table if not exists openrift (user integer primary key references users(id) on delete cascade,
    key text not null, scopes text not null, created integer not null, since text, synced integer not null default 0);
create table if not exists openrift_copies (user integer not null references users(id) on delete cascade,
    id text not null, printing text not null, plain integer not null, primary key (user, id));
create table if not exists pics (id text not null, user integer not null references users(id) on delete cascade,
    data blob not null, created integer not null, primary key (id, user));
create table if not exists files (id text not null, user integer not null references users(id) on delete cascade,
    data blob not null, created integer not null, primary key (id, user));
create table if not exists shares (id text primary key, user integer not null references users(id) on delete cascade,
    kind text not null, ref text not null, created integer not null, unique (user, kind, ref));
"""


def now_ms():
    return int(time.time() * 1000)


# --- passwords and tokens ---------------------------------------------------------------------------------------

def hash_pw(pw, salt=None, n=1 << 14, r=8, p=1):
    salt = salt or secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=n, r=r, p=p, dklen=32)
    return f"scrypt${n}${r}${p}${salt.hex()}${h.hex()}"


def check_pw(pw, stored):
    try:
        _, n, r, p, salt, h = stored.split("$")
        return hmac.compare_digest(hash_pw(pw, bytes.fromhex(salt), int(n), int(r), int(p)).split("$")[-1], h)
    except ValueError:
        return False


def token_hash(t):
    return hashlib.sha256(t.encode()).hexdigest()


# --- database ---------------------------------------------------------------------------------------------------

class DB:
    """One connection per thread; writes in BEGIN IMMEDIATE so a user's seq counter never races."""

    def __init__(self, path):
        self.path = path
        self.local = threading.local()
        with self.conn() as c:
            c.executescript(SCHEMA)

    def conn(self):
        c = getattr(self.local, "c", None)
        if c is None:
            c = sqlite3.connect(self.path, timeout=30, isolation_level=None)
            c.row_factory = sqlite3.Row
            c.execute("pragma journal_mode=wal")
            c.execute("pragma foreign_keys=on")
            c.execute("pragma busy_timeout=30000")
            self.local.c = c
        return c

    def write(self):
        return Tx(self.conn())

    def one(self, sql, *a):
        return self.conn().execute(sql, a).fetchone()

    def all(self, sql, *a):
        return self.conn().execute(sql, a).fetchall()

    # users
    def add_user(self, name, pw):
        with self.write() as c:
            c.execute("insert into users (name, pw, created) values (?, ?, ?)", (name, hash_pw(pw), now_ms()))

    def set_password(self, name, pw):
        with self.write() as c:
            u = c.execute("select id from users where name = ?", (name,)).fetchone()
            if not u:
                return False
            c.execute("update users set pw = ? where id = ?", (hash_pw(pw), u["id"]))
            c.execute("delete from tokens where user = ? and scope = 'app'", (u["id"],))  # log out every device
            return True

    def linked(self, user):
        return self.one("select 1 from identities where user = ?", user) is not None

    def no_password(self, name):
        """-> None, or why not"""
        u = self.one("select id from users where name = ?", name)
        if not u:
            return f"no user {name}"
        if not self.linked(u["id"]):
            return f"{name} has no passkey yet (they add it in the page's account sheet)"
        with self.write() as c:
            c.execute("update users set pw = '' where id = ?", (u["id"],))

    def revoke(self, name):
        """Locked out everywhere; the records stay. The provider may still let them in there, but the name is taken."""
        with self.write() as c:
            u = c.execute("select id from users where name = ?", (name,)).fetchone()
            if not u:
                return False
            c.execute("delete from tokens where user = ?", (u["id"],))
            c.execute("delete from identities where user = ?", (u["id"],))
            c.execute("delete from memberships where user = ?", (u["id"],))
            c.execute("update users set pw = '' where id = ?", (u["id"],))
            return True

    def identity(self, issuer, sub, name, link=None):
        """The account of a passkey login. Only (issuer, sub) identifies anyone: names and emails can be changed at
        the provider. link: the logged in account this identity is added to."""
        with self.write() as c:
            row = c.execute("select u.id, u.name from identities i join users u on u.id = i.user where issuer = ? and sub = ?",
                            (issuer, sub)).fetchone()
            if row and link and row["id"] != link:
                raise HTTPError(409, f"this passkey already belongs to {row['name']}")
            if row:
                return row["id"], row["name"]
            if link:
                u = c.execute("select id, name from users where id = ?", (link,)).fetchone()
                if not u:
                    raise HTTPError(401, "not logged in")
                uid, name = u["id"], u["name"]
            else:
                name = re.sub(r"[^\w .-]", "", name).strip()[:40]
                if not name:
                    raise HTTPError(400, "the login has no username")
                if c.execute("select 1 from users where name = ?", (name,)).fetchone():
                    raise HTTPError(409, f"there is already an account {name}: log in with its password, then add the passkey there")
                uid = c.execute("insert into users (name, pw, created) values (?, '', ?)", (name, now_ms())).lastrowid
            c.execute("insert into identities (issuer, sub, user, created) values (?, ?, ?, ?)", (issuer, sub, uid, now_ms()))
            return uid, name

    # the provider's groups somebody was in at their last passkey login
    def set_groups(self, user, groups):
        with self.write() as c:
            c.execute("insert or replace into memberships (user, groups, seen) values (?, ?, ?)", (user, json.dumps(groups), now_ms()))

    def in_group(self, user, group):
        row = self.one("select groups from memberships where user = ?", user)
        return row is not None and group in json.loads(row["groups"])

    # tokens
    def new_token(self, user, scope, label):
        t = secrets.token_urlsafe(32)
        with self.write() as c:
            cur = c.execute("insert into tokens (user, hash, scope, label, created, used) values (?, ?, ?, ?, ?, ?)",
                            (user, token_hash(t), scope, label[:80], now_ms(), now_ms()))
        return t, cur.lastrowid

    def auth(self, t):
        row = self.one("select t.id, t.user, t.scope, t.used, u.name from tokens t join users u on u.id = t.user "
                       "where t.hash = ?", token_hash(t))
        if row and now_ms() - row["used"] > 3600_000:  # "last used" to the hour is plenty
            with self.write() as c:
                c.execute("update tokens set used = ? where id = ?", (now_ms(), row["id"]))
        return row

    # records
    def sync(self, user, since, changes):
        """Apply the changes (newest `updated` wins), then return what the device hasn't seen yet."""
        with self.write() as c:
            seq = c.execute("select seq from users where id = ?", (user,)).fetchone()["seq"]
            for ch in changes:
                old = c.execute("select updated from records where user = ? and kind = ? and id = ?",
                                (user, ch["kind"], ch["id"])).fetchone()
                if old and old["updated"] >= ch["updated"]:
                    continue
                seq += 1
                c.execute("insert into records (user, kind, id, data, updated, deleted, seq) values (?, ?, ?, ?, ?, ?, ?) "
                          "on conflict (user, kind, id) do update set data = excluded.data, updated = excluded.updated, "
                          "deleted = excluded.deleted, seq = excluded.seq",
                          (user, ch["kind"], ch["id"], None if ch["deleted"] else json.dumps(ch["data"], ensure_ascii=False),
                           ch["updated"], int(ch["deleted"]), seq))
            c.execute("update users set seq = ? where id = ?", (seq, user))
        if since > seq:  # the database came back from a backup: the device gets everything again
            since = 0
        rows = self.all("select kind, id, data, updated, deleted, seq from records where user = ? and seq > ? "
                        "order by seq limit ?", user, since, PAGE + 1)
        more = len(rows) > PAGE
        rows = rows[:PAGE]
        out = [{"kind": r["kind"], "id": r["id"], "updated": r["updated"], "deleted": bool(r["deleted"]),
                "data": None if r["deleted"] else json.loads(r["data"])} for r in rows]
        return {"changes": out, "cursor": rows[-1]["seq"] if rows else since, "more": more}


# --- what the Tabletop Simulator table (and the Rift Atlas extension) may read and write --------------------------
# The only server code that knows the page's records: decks (deck), their versions (deckver) and games (match).

TTS_MATCH_FIELDS = {"deck", "deckver", "result", "first", "me", "opp", "log", "turns", "oppLegend", "oppName", "oppList",
                    "date", "event", "game", "series", "color", "table"}


def live(db, user, kind):
    return {r["id"]: json.loads(r["data"]) for r in db.all("select id, data from records where user = ? and kind = ? and not deleted",
                                                           user, kind)}


def tts_decks(db, user):
    decks, vers = live(db, user, "deck"), live(db, user, "deckver")
    out = [{"id": i, "name": d.get("name", ""), "legend": d.get("legend"), "status": d.get("status", "active"),
            "version": vers.get(d.get("version"), {}).get("n")} for i, d in decks.items() if d.get("status") != "archived"]
    out.sort(key=lambda d: (d["status"] != "pinned", d["name"].lower()))
    for n, d in enumerate(out, 1):
        d["n"] = n
    return out


def own_tokens(deck, cards):
    """{the table's token: the user's own that comes instead of it in this deck}: the deck's choice, else what the tokens are set to."""
    token = lambda i: isinstance(i, str) and i in cards and cards[i].get("supertype") == "Token"  # noqa: E731
    out = {c["replaces"]: i for i, c in cards.items() if token(i) and not c.get("gone") and isinstance(c.get("replaces"), str) and c["replaces"]}
    chosen = deck.get("instead")
    for name, i in chosen.items() if isinstance(chosen, dict) else ():
        out.pop(name, None)
        if token(i):  # else it's the table's in this deck
            out[name] = i
    return out


def tts_deck(db, user, key):
    decks = tts_decks(db, user)
    k = key.strip().lower()
    hit = next((d for d in decks if d["id"] == key), None) or (decks[int(k) - 1] if k.isdigit() and 0 < int(k) <= len(decks) else None)
    if not hit:  # by name: exactly, then the start, then anywhere (archived decks too, by name)
        everything = [{"id": i, "name": d.get("name", ""), "legend": d.get("legend"), "status": d.get("status")}
                      for i, d in live(db, user, "deck").items()]
        for test in (lambda n: n == k, lambda n: n.startswith(k), lambda n: k in n):
            found = [d for d in everything if test(d["name"].lower())]
            if found:
                hit = found[0]
                break
    if not hit:
        raise HTTPError(404, f"no deck {key}")
    deck = live(db, user, "deck")[hit["id"]]
    v = live(db, user, "deckver").get(deck.get("version"))
    if not v:
        raise HTTPError(404, f"{deck.get('name')} has no list")
    out = {"id": hit["id"], "name": deck.get("name", ""), "legend": deck.get("legend"), "version": deck.get("version"),
           "n": v.get("n"), "code": v.get("code", ""), "ids": v.get("ids", ""), "list": v.get("list", "")}
    cards = live(db, user, "card")
    if not cards:
        return out
    main, side = v.get("ids", "").split(), v.get("side", "").split()
    mine = {i for i in main + side if i in cards}
    # the user's tokens too: any card may make one
    send = mine | {i for i, c in cards.items() if c.get("supertype") == "Token" and not c.get("gone")}
    instead = own_tokens(deck, cards)
    send |= set(instead.values())
    send |= {t for i in mine for t in cards[i].get("makes") or [] if t in cards}
    out["custom"] = []
    for i in sorted(send):
        c = tts_card(user, i, cards[i], cards)
        c.pop("replaces", None)  # in this deck; one for two of the table's is there twice
        out["custom"] += [{**c, "replaces": name} for name, own in instead.items() if own == i] or [c]
    if mine:  # no deck code can hold those: the deck card by card
        at = lambda i: tts_slug(user, i) if i in cards else i  # noqa: E731
        out["ids"] = " ".join(at(i) for i in main)
        out["legend"] = at(out["legend"]) if out["legend"] else None
        out["cards"] = {"main": [at(i) for i in main], "side": [at(i) for i in side], "champion": at(v["champ"]) if v.get("champ") else None}
    return out


# A card of the user's own as the table's cards.json has cards (riftbound-tts, build.py: its notes() says what each is for)
RARITY = {"Common": 1, "Uncommon": 2, "Rare": 3, "Epic": 4, "Showcase": 5}
DOMAINS = ["Fury", "Calm", "Mind", "Body", "Chaos", "Order"]
EQUIP = re.compile(r"\[(Equip|Quick-Draw)[\] ]|attach (this|me) to", re.I)


def tts_slug(user, i):
    """Its name at the table, where several players' cards meet."""
    return f"U{user}-{i}"


def tts_text(t):
    t = re.sub(r"\{([^{}\n]+)\}", r"\1", (t or "").replace("↵\n", "\n").replace("↵", "\n").replace("->", "→"))  # cardtext.js's marks
    t = re.sub(r"\[([^\[\]:]*[^\[\]: ]) ?((?::rb_\w+?: ?)+)\]", r"[\1] \2", t or "")  # [Equip :rb_energy_1:], as the table writes it: [Equip] [1]
    t = re.sub(r":rb_energy_(\d+):", r"[\1]", t)
    t = t.replace(":rb_might:", "[Might]").replace(":rb_exhaust:", "[Tap]").replace(":rb_rune_rainbow:", "[Rune]")
    return re.sub(r":rb_rune_(\w+):", lambda m: f"[{m[1].capitalize()}]", t)


def tts_card(user, i, c, cards):
    kind, sup, name = c.get("type") or "Unit", c.get("supertype"), c.get("name") or i
    typ = ("battlefield" if kind == "Battlefield" else "token" if sup == "Token" else "legend" if kind == "Legend"
           else "champion" if sup == "Champion" and kind == "Unit" else f"signature {kind.lower()}" if sup == "Signature" else kind.lower())
    n = {"slug": tts_slug(user, i), "type": typ, "rarity": RARITY.get(c.get("rarity"), 1), "isSignature": sup == "Signature", "set": "Custom",
         "color_identity": ",".join(d.lower() for d in DOMAINS if d in (c.get("domains") or [])) or "grey"}
    if kind == "Unit":
        n["might"] = str(c.get("might") or 0)
    if kind == "Gear":
        n["energy"] = str(c.get("energy") or 0)
        if c.get("might") or EQUIP.search(c.get("text") or ""):
            n["might_delta"] = str(c.get("might") or 0)
    if typ in ("legend", "champion"):
        n["signature_key"] = c.get("champion") or name.split(", ")[0]
    makes = [tts_slug(user, t) if t in cards else t for t in c.get("makes") or [] if isinstance(t, str) and t != i]
    if makes:
        n["spawn"] = ";".join(makes)
    pic = c.get("table") or c.get("pic") or ""
    instead = c.get("replaces") if sup == "Token" and not c.get("gone") and isinstance(c.get("replaces"), str) else None
    return {"slug": n["slug"], "name": name, "description": tts_text(c.get("text")), "notes": n, **({"replaces": instead} if instead else {}),
            "image": pic if pic.startswith("https://") else f"/pics/{pic}.jpg" if pic else None}


def tts_cards(db, user):
    cards = live(db, user, "card")
    return [tts_card(user, i, c, cards) for i, c in sorted(cards.items()) if not c.get("gone")]


# What others get to see of a deck or a collection: only what is named here
CARD_FIELDS = ("name", "type", "supertype", "champion", "domains", "energy", "might", "power", "rarity", "tags", "text", "flavour",
               "artist", "copyright", "code", "no", "makes", "pic", "table", "drawn", "remind", "tr")
MAX_LIST, MAX_NOTE, MOST_SENT = 20000, 500, 50  # characters of a list and a note, offers waiting for one user


def tongues(c):  # what a card says in other languages, each with its own picture
    return [t for t in c["tr"].values() if isinstance(t, dict)] if isinstance(c.get("tr"), dict) else []


def shared_card(user, i, c):
    out = {k: c[k] for k in CARD_FIELDS if k in c} | {"origin": tts_slug(user, i)}
    for k in ("pic", "table"):  # only pictures kept here: another server would learn who looks at the card
        if not re.fullmatch(r"[0-9a-f]{40}", str(out.get(k) or "")):
            out.pop(k, None)
    if tongues(c):
        out["tr"] = {l: {k: v for k, v in t.items() if k not in ("pic", "table") or re.fullmatch(r"[0-9a-f]{40}", str(v or ""))}
                     for l, t in c["tr"].items() if isinstance(t, dict)}
    else:
        out.pop("tr", None)
    if any(c.get(k) for k in ("frame", "art", "front")):  # those stay here: to the other it's a finished picture
        out["drawn"] = False
    return out


def shared_deck(db, user, i):
    deck = live(db, user, "deck").get(i)
    v = deck and live(db, user, "deckver").get(deck.get("version"))
    if not v or not isinstance(v.get("list"), str) or len(v["list"]) > MAX_LIST:
        raise HTTPError(404, "that deck isn't there any more")
    cards = live(db, user, "card")
    send = {c for c in f"{v.get('ids') or ''} {v.get('side') or ''}".split() if c in cards}
    # the user's tokens that come instead of the table's this deck makes (the page notes which); of the others nobody is told
    made = v.get("tokens") if isinstance(v.get("tokens"), list) else []
    instead = {name: i for name, i in own_tokens(deck, cards).items() if name in made}
    send |= set(instead.values())
    send |= {t for c in send for t in cards[c].get("makes") or [] if t in cards}
    return {"kind": "deck", "name": str(deck.get("name") or "")[:200], "list": v["list"], "code": v.get("code") or "", "n": v.get("n"),
            "date": v.get("created"), "origin": tts_slug(user, i),
            "cards": {c: shared_card(user, c, cards[c]) for c in sorted(send)}, "instead": instead}


def shared_coll(db, user, scope):
    whole = lambda v: isinstance(v, int) and not isinstance(v, bool) and v > 0  # noqa: E731
    counts = {}
    for i, r in live(db, user, "coll").items():
        x = {k: n for k, n in (r.get("x") or {}).items() if whole(n)}
        if whole(r.get("n")):
            counts[i] = {"n": r["n"], **({"x": x} if x else {})}
    if scope == "spares":  # no more of a version than there are, as the page counts them (ASIDE.v)
        have = counts
        counts = {}
        for i, r in live(db, user, "aside").items():
            of = have.get(i)
            if not of:
                continue
            x = of.get("x", {})
            left = {k: min(n, x.get(k, 0) if k else of["n"] - sum(x.values())) for k, n in r.items() if whole(n)}
            left = {k: n for k, n in left.items() if n > 0}
            if left:
                rest = {k: n for k, n in left.items() if k}
                counts[i] = {"n": sum(left.values()), **({"x": rest} if rest else {})}
    return {"kind": "coll", "scope": scope, "counts": counts}


def shared(db, user, kind, ref):
    return shared_deck(db, user, ref) if kind == "deck" else shared_coll(db, user, ref)


def tts_match(db, user, b):
    mid = b.get("id")
    if not isinstance(mid, str) or not 0 < len(mid) <= 128:
        raise HTTPError(400, "a game needs an id (the same one when sent again)")
    data = {k: v for k, v in b.items() if k in TTS_MATCH_FIELDS}
    if data.get("result") not in (None, "win", "loss", "draw"):
        raise HTTPError(400, "result is win, loss or draw")
    # a deck pasted at the table: the deck of yours with that code, if there is one (newest version wins)
    code = b.get("code")
    if not data.get("deck") and isinstance(code, str) and code.strip():
        for vid, v in sorted(live(db, user, "deckver").items(), key=lambda kv: kv[1].get("n", 0), reverse=True):
            if v.get("code") == code.strip() and v.get("deck") in live(db, user, "deck"):
                data["deck"], data["deckver"] = v["deck"], vid
                break
    if data.get("deck"):
        deck = live(db, user, "deck").get(data["deck"])
        if deck is None:
            data.pop("deck")
        elif not data.get("deckver"):
            data["deckver"] = deck.get("version")
    row = db.one("select data, updated, deleted from records where user = ? and kind = 'match' and id = ?", user, mid)
    old = json.loads(row["data"]) if row and not row["deleted"] else {}
    # what was written in the app stays: notes, tags
    source = "atlas" if b.get("source") == "atlas" else "tts"
    merged = {"tags": [], "notes": "", **old, **data, "source": source, "needsNotes": not (old.get("notes") or "").strip()}
    merged.setdefault("date", time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
    # newer than what's there, also within the same millisecond or after an edit from a clock running ahead
    updated = max(now_ms(), row["updated"] + 1 if row else 0)
    db.sync(user, 0, [{"kind": "match", "id": mid, "data": merged, "updated": updated, "deleted": False}])
    return {"ok": True, "id": mid}


class Tx:
    def __init__(self, c):
        self.c = c

    def __enter__(self):
        self.c.execute("begin immediate")
        return self.c

    def __exit__(self, exc, *_):
        self.c.execute("rollback" if exc else "commit")


# --- passkey login (OpenID Connect, authorization code with PKCE) ------------------------------------------------

def b64url(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def s256(verifier):
    return b64url(hashlib.sha256(verifier.encode()).digest())


class Once:
    """Values handed out once, for a while, kept in memory (a restart only means logging in again)."""

    def __init__(self, ttl, most=2000, key=lambda: secrets.token_urlsafe(32)):
        self.ttl, self.most, self.key, self.d, self.lock = ttl, most, key, {}, threading.Lock()

    def put(self, value):
        now = time.time()
        with self.lock:
            self.d = {i: x for i, x in self.d.items() if x[0] > now}
            if len(self.d) >= self.most:
                raise HTTPError(429, "too many logins at once, try again later")
            k = self.key()
            while k in self.d:  # a short one can come up twice
                k = self.key()
            self.d[k] = (now + self.ttl, value)
        return k

    def take(self, k):
        with self.lock:
            until, value = self.d.pop(k, (0, None))
        return value if until > time.time() else None


class OIDC:
    """The client's secret stays here. The page only gets a code at its return address, worth something only together
    with the verifier it kept, so neither a stolen code nor somebody else's login link gets anyone a session."""

    def __init__(self, issuer, client_id, secret, public, internal=None):
        self.issuer, self.client_id, self.secret = issuer.rstrip("/"), client_id, secret
        self.callback = public.rstrip("/") + "/oidc/callback"
        self.token_url = (internal or issuer).rstrip("/") + "/api/oidc/token"
        self.states, self.codes = Once(600), Once(60)

    @classmethod
    def from_env(cls, env=os.environ):
        v = [env.get(k, "").strip() for k in ("RB_OIDC_ISSUER", "RB_OIDC_CLIENT_ID", "RB_OIDC_CLIENT_SECRET", "RB_PUBLIC_URL")]
        return cls(*v, env.get("RB_OIDC_INTERNAL", "").strip() or None) if all(v) else None

    def start(self, challenge, ret, link):
        nonce, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(48)
        state = self.states.put({"challenge": challenge, "return": ret, "link": link, "nonce": nonce, "verifier": verifier})
        return f"{self.issuer}/authorize?" + urlencode({
            "response_type": "code", "client_id": self.client_id, "redirect_uri": self.callback, "scope": "openid profile groups",
            "state": state, "nonce": nonce, "code_challenge": s256(verifier), "code_challenge_method": "S256"})

    def claims(self, code, st):
        body = urlencode({"grant_type": "authorization_code", "code": code, "redirect_uri": self.callback, "client_id": self.client_id,
                          "client_secret": self.secret, "code_verifier": st["verifier"]}).encode()
        req = urllib.request.Request(self.token_url, data=body, headers={"Content-Type": "application/x-www-form-urlencoded",
                                                                          "Accept": "application/json", "User-Agent": "rb-sync"})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                c = json.loads(r.read(1 << 20))["id_token"].split(".")[1]
            c = json.loads(base64.urlsafe_b64decode(c + "=" * (-len(c) % 4)))
        except (OSError, ValueError, KeyError, IndexError, AttributeError, TypeError):
            raise HTTPError(502, "the login couldn't be checked, try again")
        # The token comes straight from the provider's token endpoint, over a network of just the two, so its signature
        # needs no checking (OpenID Connect Core 3.1.3.7); who it is from and for does.
        aud = c.get("aud") if isinstance(c, dict) else None
        ok = (isinstance(c, dict) and c.get("iss") == self.issuer
              and (aud == self.client_id or (isinstance(aud, list) and self.client_id in aud and c.get("azp", self.client_id) == self.client_id))
              and isinstance(c.get("exp"), (int, float)) and c["exp"] > time.time() - 30
              and isinstance(c.get("nonce"), str) and hmac.compare_digest(c["nonce"].encode(), st["nonce"].encode())
              and isinstance(c.get("sub"), str) and c["sub"])
        if not ok:
            raise HTTPError(401, "the login wasn't valid, try again")
        return c


# --- OpenRift: the collection and decks kept there, through its Developer API with the user's key ------------------
# Its terms: a User-Agent naming the project, 1000 requests an hour per key, and the account endpoints may change.

OPENRIFT_BUDGET = (900, 3600)  # requests per user per that many seconds, under OpenRift's 1000 an hour
OPENRIFT_FRESH = 30  # seconds the collection counts as current without asking OpenRift again
OPENRIFT_UA = "rb (rb.raumi.dev)"
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


class Sealed:
    """Secrets at rest with the standard library only: HMAC-SHA256 in counter mode as the stream, then a tag (HMAC-SHA256)
    over nonce and ciphertext. Both keys come from RB_SECRET, so the database alone gives nobody the OpenRift keys."""

    def __init__(self, secret):
        k = secret.encode()
        self.enc = hmac.new(k, b"rb sealed: stream", hashlib.sha256).digest()
        self.mac = hmac.new(k, b"rb sealed: tag", hashlib.sha256).digest()

    def _xor(self, nonce, data):
        stream = b"".join(hmac.new(self.enc, nonce + i.to_bytes(8, "big"), hashlib.sha256).digest() for i in range(len(data) // 32 + 1))
        return bytes(a ^ b for a, b in zip(data, stream))

    def seal(self, text):
        nonce = secrets.token_bytes(16)
        ct = self._xor(nonce, text.encode())
        return b64url(nonce + ct + hmac.new(self.mac, nonce + ct, hashlib.sha256).digest())

    def open(self, sealed):
        """-> the text; ValueError when it was changed or sealed with another secret"""
        raw = base64.urlsafe_b64decode(sealed + "=" * (-len(sealed) % 4))
        nonce, ct, tag = raw[:16], raw[16:-32], raw[-32:]
        if len(raw) < 48 or not hmac.compare_digest(tag, hmac.new(self.mac, nonce + ct, hashlib.sha256).digest()):
            raise ValueError("not sealed with this secret")
        return self._xor(nonce, ct).decode()


def plain_copy(c):
    """A copy nothing was written about: the one to give up when the page removes one."""
    return not any(c.get(k) for k in ("notesPublic", "notesPrivate", "grade", "grader", "onLoan", "reserved", "isAltered", "links"))


class OpenRift:
    """One user's OpenRift through their key: the copies mirrored here (only the ids, which printing, and whether plain),
    kept current by OpenRift's changes since the last read; decks passed through as they are."""

    def __init__(self, db, secret, base="https://openrift.app"):
        self.db, self.sealed, self.base = db, Sealed(secret), base.rstrip("/")
        self.used, self.locks, self.lock = {}, {}, threading.Lock()

    @classmethod
    def from_env(cls, db, env=os.environ):
        secret = env.get("RB_SECRET", "").strip()
        return cls(db, secret, env.get("RB_OPENRIFT", "").strip() or "https://openrift.app") if len(secret) >= 32 else None

    def user_lock(self, user):
        """One conversation with OpenRift per user at a time (a refresh and an add don't cross)"""
        with self.lock:
            return self.locks.setdefault(user, threading.RLock())

    def call(self, user, key, method, path, body=None, **query):
        now = time.time()
        with self.lock:
            used = [t for t in self.used.get(user, []) if t > now - OPENRIFT_BUDGET[1]]
            if len(used) >= OPENRIFT_BUDGET[0]:
                raise HTTPError(429, "rb has used this hour's requests to OpenRift, try again later")
            self.used[user] = used + [now]
        q = {k: v for k, v in query.items() if v is not None}
        req = urllib.request.Request(self.base + path + ("?" + urlencode(q) if q else ""), method=method,
                                     data=None if body is None else json.dumps(body).encode(),
                                     headers={"x-api-key": key, "User-Agent": OPENRIFT_UA, "Accept": "application/json",
                                              **({} if body is None else {"Content-Type": "application/json"})})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                raw = r.read(64 << 20)
            return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            with e:
                try:
                    msg = json.loads(e.read(1 << 16)).get("message")
                except (ValueError, AttributeError, OSError):
                    msg = None
            # never 401: the page would take it for its own session ending
            if e.code in (401, 403):
                raise HTTPError(409, "OpenRift refused the key: it may have expired, or it lacks that permission")
            if e.code == 429:
                raise HTTPError(429, "OpenRift says too many requests, try again later")
            if e.code in (400, 404, 409):
                raise HTTPError(e.code, f"OpenRift: {msg or e.reason}")
            raise HTTPError(502, "OpenRift isn't answering properly, try again later")
        except (OSError, ValueError):
            raise HTTPError(502, "OpenRift can't be reached, try again later")

    # the key
    def key(self, user):
        row = self.db.one("select key from openrift where user = ?", user)
        if not row:
            raise HTTPError(404, "no OpenRift key yet")
        try:
            return self.sealed.open(row["key"])
        except ValueError:
            raise HTTPError(409, "the OpenRift key kept here can't be read any more (RB_SECRET changed?): add it again")

    def status(self, user):
        row = self.db.one("select scopes, created, synced from openrift where user = ?", user)
        if not row:
            return {"key": False}
        return {"key": True, "scopes": json.loads(row["scopes"]), "added": row["created"], "synced": row["synced"] or None}

    def set_key(self, user, key):
        key = key.strip() if isinstance(key, str) else ""
        if not re.fullmatch(r"[\x21-\x7e]{16,256}", key):
            raise HTTPError(400, "that doesn't look like an OpenRift API key")
        scopes = {}
        for area, path, q in (("decks", "/api/v1/decks", {}), ("collection", "/api/v1/copies", {"limit": 1})):
            try:
                self.call(user, key, "GET", path, **q)
                scopes[area] = "read"
            except HTTPError as e:
                if e.status != 409:
                    raise
        if not scopes:
            raise HTTPError(400, "OpenRift refused that key")
        with self.user_lock(user), self.db.write() as c:
            c.execute("delete from openrift_copies where user = ?", (user,))
            c.execute("insert or replace into openrift (user, key, scopes, created, since, synced) values (?, ?, ?, ?, null, 0)",
                      (user, self.sealed.seal(key), json.dumps(scopes), now_ms()))
        return self.status(user)

    def drop_key(self, user):
        with self.user_lock(user), self.db.write() as c:
            c.execute("delete from openrift_copies where user = ?", (user,))
            c.execute("delete from openrift where user = ?", (user,))
        return {"key": False}

    # the collection
    def refresh(self, user, force=False):
        """Brings the mirrored copies up to date: everything the first time, after that what changed since."""
        with self.user_lock(user):
            row = self.db.one("select since, synced from openrift where user = ?", user)
            if not row:
                raise HTTPError(404, "no OpenRift key yet")
            if not force and row["since"] and now_ms() - row["synced"] < OPENRIFT_FRESH * 1000:
                return
            key, since = self.key(user), row["since"]
            full, cursor, delta, mark = since is None, None, None, None
            upserts, deletes = {}, set()
            while True:
                if full:
                    page = self.call(user, key, "GET", "/api/v1/copies", limit=5000, cursor=cursor)
                    mark = mark or page.get("syncedXid")  # the first page's: what changes during the read comes next time
                else:
                    page = self.call(user, key, "GET", "/api/v1/copies", limit=5000, since=since, deltaCursor=delta)
                    if "collectionIds" in page:  # too long ago for changes: OpenRift answers with everything
                        full, mark = True, page.get("syncedXid")
                        upserts.clear()
                        deletes.clear()
                for it in page.get("items") or []:
                    upserts[it["id"]] = it
                    deletes.discard(it["id"])
                for i in page.get("deletedIds") or []:
                    deletes.add(i)
                    upserts.pop(i, None)
                if full:
                    cursor = page.get("nextCursor")
                    if not cursor:
                        break
                else:
                    delta = page.get("nextDeltaCursor")
                    if not delta:
                        mark = page.get("syncedXid")
                        break
            with self.db.write() as c:
                if full:
                    c.execute("delete from openrift_copies where user = ?", (user,))
                c.executemany("delete from openrift_copies where user = ? and id = ?", [(user, i) for i in deletes])
                c.executemany("insert or replace into openrift_copies (user, id, printing, plain) values (?, ?, ?, ?)",
                              [(user, it["id"], it["printingId"], int(plain_copy(it))) for it in upserts.values()])
                c.execute("update openrift set since = ?, synced = ? where user = ?", (mark or since, now_ms(), user))

    def counts(self, user, force=False):
        self.refresh(user, force)
        rows = self.db.all("select printing, count(*) n from openrift_copies where user = ? group by printing", user)
        return {"counts": {r["printing"]: r["n"] for r in rows},
                "synced": self.db.one("select synced from openrift where user = ?", user)["synced"]}

    def add(self, user, b):
        copies = b.get("copies")
        if not isinstance(copies, list) or not 0 < len(copies) <= 500:
            raise HTTPError(400, "copies: 1 to 500 of them")
        out = []
        for x in copies:
            if not isinstance(x, dict):
                raise HTTPError(400, "bad copy")
            y = {}
            for k in ("printingId", "id", "collectionId"):
                if x.get(k) is None and k != "printingId":
                    continue
                if not isinstance(x.get(k), str) or not UUID.fullmatch(x[k]):
                    raise HTTPError(400, f"bad copy: {k}")
                y[k] = x[k]
            out.append(y)
        batch = b.get("batchId")
        body = {"copies": out, **({"batchId": batch} if isinstance(batch, str) and UUID.fullmatch(batch) else {})}
        with self.user_lock(user):
            items = (self.call(user, self.key(user), "POST", "/api/v1/copies", body) or {}).get("items") or []
            with self.db.write() as c:
                c.executemany("insert or replace into openrift_copies (user, id, printing, plain) values (?, ?, ?, ?)",
                              [(user, it["id"], it["printingId"], int(plain_copy(it))) for it in items])
        return {"added": len(items)}

    def remove(self, user, b):
        pid, n = b.get("printingId"), b.get("n", 1)
        if not isinstance(pid, str) or not UUID.fullmatch(pid):
            raise HTTPError(400, "bad printingId")
        if not isinstance(n, int) or isinstance(n, bool) or not 0 < n <= 500:
            raise HTTPError(400, "n: 1 to 500")
        with self.user_lock(user):
            self.refresh(user, force=True)  # never give up a copy on an old picture of the collection
            ids = [r["id"] for r in self.db.all("select id from openrift_copies where user = ? and printing = ? and plain "
                                                "order by rowid desc limit ?", user, pid, n)]
            if len(ids) < n:
                raise HTTPError(409, f"OpenRift has only {len(ids)} plain copies of that printing (copies with notes, a grade, "
                                     "on loan or reserved are changed on OpenRift)")
            self.call(user, self.key(user), "POST", "/api/v1/copies/dispose", {"copyIds": ids})
            with self.db.write() as c:
                c.executemany("delete from openrift_copies where user = ? and id = ?", [(user, i) for i in ids])
        return {"removed": n}

    # decks: as OpenRift gives them
    def decks(self, user):
        return self.call(user, self.key(user), "GET", "/api/v1/decks", includeArchived="true")

    def deck(self, user, deck_id):
        return self.call(user, self.key(user), "GET", f"/api/v1/decks/{deck_id}")


# --- HTTP -------------------------------------------------------------------------------------------------------

# --- fonts: for the members of one group -------------------------------------------------------------------------

class Fonts:
    """Fonts that aren't for everyone: the files in a folder, <family>-<weight>[i].otf (i: italic), for accounts whose
    passkey login said they are in the group. A change of groups counts from somebody's next passkey login."""
    NAME = re.compile(r"(.{1,60})-([1-9]00)(i?)\.(?:otf|ttf|woff2)")

    def __init__(self, db, folder, group):
        self.db, self.folder, self.group = db, folder, group

    @classmethod
    def from_env(cls, db, env=os.environ):
        folder = env.get("RB_FONTS", "").strip() or os.path.join(os.path.dirname(os.path.abspath(db.path)), "fonts")
        return cls(db, folder, env.get("RB_FONT_GROUP", "").strip() or "fonts")

    def all(self, user):
        out = []
        if self.db.in_group(user, self.group) and os.path.isdir(self.folder):
            for n in sorted(os.listdir(self.folder)):
                m = self.NAME.fullmatch(n)
                if m:
                    with open(os.path.join(self.folder, n), "rb") as f:
                        out.append({"family": m[1], "weight": int(m[2]), "italic": bool(m[3]), "data": base64.b64encode(f.read()).decode()})
        return {"fonts": out}


class HTTPError(Exception):
    def __init__(self, status, msg):
        super().__init__(msg)
        self.status = status


class Redirect(Exception):
    pass


class Picture:
    def __init__(self, data):
        self.data = data


def clean_change(ch, now):
    if not isinstance(ch, dict) or not isinstance(ch.get("kind"), str) or not KIND.match(ch["kind"]):
        raise HTTPError(400, "bad change: kind")
    if not isinstance(ch.get("id"), str) or not 0 < len(ch["id"]) <= 128:
        raise HTTPError(400, "bad change: id")
    upd = ch.get("updated")
    if not isinstance(upd, int) or isinstance(upd, bool) or upd < 0:
        raise HTTPError(400, "bad change: updated")
    deleted = bool(ch.get("deleted"))
    if not deleted and not isinstance(ch.get("data"), dict):
        raise HTTPError(400, "bad change: data")
    # a device whose clock runs ahead must not win every later edit forever
    return {"kind": ch["kind"], "id": ch["id"], "updated": min(upd, now + 60_000), "deleted": deleted, "data": ch.get("data")}


class App:
    def __init__(self, db, origins=("https://rb.raumi.dev",), proxy=False, oidc=None, openrift=None):
        self.db, self.origins, self.proxy, self.oidc, self.openrift = db, set(origins), proxy, oidc, openrift
        self.fonts = Fonts.from_env(db)
        self.fails, self.fails_lock = {}, threading.Lock()
        self.codes = Once(CODE_MINUTES * 60, key=lambda: "".join(secrets.choice(CODE_CHARS) for _ in range(CODE_LEN)))
        self.routes = []  # (method, regex, handler, scopes)
        self.route("GET", r"/health", self.health, None)
        self.route("POST", r"/login", self.login, None)
        self.route("GET", r"/login/methods", lambda req, tok: {"passkey": self.oidc is not None}, None)
        self.route("POST", r"/oidc/start", self.oidc_start, None)
        self.route("GET", r"/oidc/callback", self.oidc_callback, None)
        self.route("POST", r"/oidc/finish", self.oidc_finish, None)
        self.route("POST", r"/logout", self.logout, {"app", "tts"})
        self.route("GET", r"/me", self.me, {"app"})
        self.route("POST", r"/sync", self.do_sync, {"app"})
        self.route("GET", r"/tokens", self.tokens, {"app"})
        self.route("POST", r"/tokens", self.make_token, {"app"})
        self.route("POST", r"/tokens/code", self.make_code, {"app"})
        self.route("DELETE", r"/tokens/(\d+)", self.drop_token, {"app"})
        self.route("POST", r"/tts/login", self.code_login, None)
        self.route("GET", r"/tts/decks", lambda req, tok: tts_decks(self.db, tok["user"]), {"tts", "app"})
        self.route("GET", r"/tts/deck/(.+)", lambda req, tok, key: tts_deck(self.db, tok["user"], key), {"tts", "app"})
        self.route("GET", r"/tts/cards", lambda req, tok: tts_cards(self.db, tok["user"]), {"tts", "app"})
        self.route("POST", r"/pics", self.add_pic, {"app"})
        self.route("GET", r"/pics/([0-9a-f]{40})\.jpg", self.pic, None)
        self.route("POST", r"/files", self.add_file, {"app"})
        self.route("GET", r"/files/([0-9a-f]{40})", self.file, {"app"})
        self.route("GET", r"/fonts", lambda req, tok: self.fonts.all(tok["user"]), {"app"})
        self.route("GET", r"/shares", self.shares, {"app"})
        self.route("POST", r"/shares", self.add_share, {"app"})
        self.route("DELETE", r"/shares/([\w-]{1,64})", self.drop_share, {"app"})
        self.route("GET", r"/shared/([\w-]{1,64})", self.shared, None)
        self.route("POST", r"/send", self.send, {"app"})
        self.route("POST", r"/tts/match", lambda req, tok: tts_match(self.db, tok["user"], req.json()), {"tts", "app"})
        o = lambda: self.openrift or self.no_openrift()  # noqa: E731
        self.route("GET", r"/openrift", lambda req, tok: o().status(tok["user"]), {"app"})
        self.route("POST", r"/openrift/key", lambda req, tok: o().set_key(tok["user"], req.json().get("key")), {"app"})
        self.route("DELETE", r"/openrift/key", lambda req, tok: o().drop_key(tok["user"]), {"app"})
        self.route("GET", r"/openrift/copies", lambda req, tok: o().counts(tok["user"], "fresh=1" in urlsplit(req.path).query), {"app"})
        self.route("POST", r"/openrift/copies", lambda req, tok: o().add(tok["user"], req.json()), {"app"})
        self.route("POST", r"/openrift/copies/remove", lambda req, tok: o().remove(tok["user"], req.json()), {"app"})
        self.route("GET", r"/openrift/decks", lambda req, tok: o().decks(tok["user"]), {"app"})
        self.route("GET", r"/openrift/decks/([0-9a-f-]{36})", lambda req, tok, i: o().deck(tok["user"], i), {"app"})

    def no_openrift(self):
        raise HTTPError(503, "this server has no RB_SECRET, so it can't keep an OpenRift key")

    def route(self, method, path, fn, scopes):
        self.routes.append((method, re.compile(path + "$"), fn, scopes))

    def origin_ok(self, o):
        return o in self.origins or o == "null" or re.match(r"^http://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$", o or "")

    # handlers get (req, tok, *groups) and return a JSON-able value
    def health(self, req, tok):
        self.db.one("select 1")
        return {"ok": True}

    def limit(self, key, tries, text):
        """The times noted for key in the last LOGIN_TRIES[1] seconds, at most `tries`."""
        with self.fails_lock:
            recent = [t for t in self.fails.get(key, []) if t > time.time() - LOGIN_TRIES[1]]
            self.fails[key] = recent
            if len(recent) >= tries:
                raise HTTPError(429, text)

    def note(self, key):
        with self.fails_lock:
            self.fails.setdefault(key, []).append(time.time())

    def session(self, req):
        """The logged in account of a request that may come without one."""
        h = req.headers.get("Authorization", "")
        tok = self.db.auth(h[7:].strip()) if h.startswith("Bearer ") else None
        return tok if tok and tok["scope"] == "app" else None

    def oidc_start(self, req, tok):
        if not self.oidc:
            raise HTTPError(404, "this server has no passkey login")
        key = ("oidc", req.client_ip())
        self.limit(key, 30, "too many logins, try again later")
        self.note(key)
        b = req.json()
        challenge, ret, link = b.get("challenge"), b.get("return"), None
        if not isinstance(challenge, str) or not re.fullmatch(r"[\w-]{43}", challenge):
            raise HTTPError(400, "bad challenge")
        # back only to a login page of an allowed origin
        u = re.fullmatch(r"(https?://[^/?#@\\\s]+)(/[\w./-]*)?/login\.html", ret) if isinstance(ret, str) else None
        if not u or not self.origin_ok(u[1]):
            raise HTTPError(400, "can't return to that page")
        if b.get("link"):
            me = self.session(req)
            if not me:
                raise HTTPError(401, "not logged in")
            link = me["user"]
        return {"url": self.oidc.start(challenge, ret, link)}

    def oidc_callback(self, req, tok):
        q = {k: v[0] for k, v in parse_qs(urlsplit(req.path).query).items()}
        st = self.oidc.states.take(q.get("state", "")) if self.oidc else None
        if not st:
            raise HTTPError(400, "this login has expired: go back to the page and start again")
        try:
            if q.get("error") or not q.get("code"):
                raise HTTPError(401, "the login was cancelled")
            if q.get("iss", self.oidc.issuer) != self.oidc.issuer:
                raise HTTPError(401, "the login wasn't valid, try again")
            c = self.oidc.claims(q["code"], st)
            code = self.oidc.codes.put({"sub": c["sub"], "name": str(c.get("preferred_username") or c.get("name") or ""),
                                        "groups": [g for g in c.get("groups") or [] if isinstance(g, str)] if isinstance(c.get("groups"), list) else [],
                                        "challenge": st["challenge"], "link": st["link"]})
            frag = {"code": code}
        except HTTPError as e:
            frag = {"error": str(e)}
        raise Redirect(st["return"] + "#" + urlencode(frag))

    def oidc_finish(self, req, tok):
        b = req.json()
        code, verifier = b.get("code"), b.get("verifier")
        got = self.oidc.codes.take(code) if self.oidc and isinstance(code, str) else None
        if not got or not isinstance(verifier, str) or not hmac.compare_digest(s256(verifier), got["challenge"]):
            raise HTTPError(401, "this login has expired, try again")
        if got["link"]:  # only for the account that asked, still logged in: a link sent to somebody else adds nothing
            me = self.session(req)
            if not me or me["user"] != got["link"]:
                raise HTTPError(401, "log in again, then add the passkey")
        uid, name = self.db.identity(self.oidc.issuer, got["sub"], got["name"], got["link"])
        self.db.set_groups(uid, got["groups"])
        if got["link"]:
            return {"name": name, "linked": True}
        t, _ = self.db.new_token(uid, "app", str(b.get("label") or req.headers.get("User-Agent", ""))[:80])
        return {"token": t, "name": name}

    def login(self, req, tok):
        ip = req.client_ip()
        self.limit(ip, LOGIN_TRIES[0], "too many failed logins, try again later")
        b = req.json()
        name, pw = str(b.get("name", "")).strip(), str(b.get("password", ""))
        u = self.db.one("select id, name, pw from users where name = ?", name)
        if not u or not check_pw(pw, u["pw"]):
            self.note(ip)
            raise HTTPError(401, "wrong name or password")
        t, _ = self.db.new_token(u["id"], "app", str(b.get("label") or req.headers.get("User-Agent", ""))[:80])
        return {"token": t, "name": u["name"]}

    def logout(self, req, tok):
        with self.db.write() as c:
            c.execute("delete from tokens where id = ?", (tok["id"],))
        return {"ok": True}

    def me(self, req, tok):
        u = self.db.one("select pw != '' p from users where id = ?", tok["user"])
        return {"name": tok["name"], "passkey": self.db.linked(tok["user"]), "password": bool(u["p"])}

    def do_sync(self, req, tok):
        b = req.json()
        since = b.get("since", 0)
        if not isinstance(since, int) or isinstance(since, bool) or since < 0:
            raise HTTPError(400, "bad since")
        changes = b.get("changes", [])
        if not isinstance(changes, list):
            raise HTTPError(400, "bad changes")
        now = now_ms()
        return self.db.sync(tok["user"], since, [clean_change(c, now) for c in changes])

    def shares(self, req, tok):
        return [dict(r) for r in self.db.all("select id, kind, ref, created from shares where user = ? order by created", tok["user"])]

    def to_share(self, b, user):
        """The {kind, ref} of a request, if the user has that."""
        kind, ref = b.get("kind"), b.get("ref")
        if kind not in ("deck", "coll") or not isinstance(ref, str) or (kind == "coll" and ref not in ("all", "spares")):
            raise HTTPError(400, "kind is deck (ref: its id) or coll (ref: all or spares)")
        return kind, ref, shared(self.db, user, kind, ref)

    def link(self, user, kind, ref):
        with self.db.write() as c:
            c.execute("insert into shares (id, user, kind, ref, created) values (?, ?, ?, ?, ?) on conflict (user, kind, ref) do nothing",
                      (secrets.token_urlsafe(15), user, kind, ref, now_ms()))
            return c.execute("select id from shares where user = ? and kind = ? and ref = ?", (user, kind, ref)).fetchone()["id"]

    def add_share(self, req, tok):
        kind, ref, _ = self.to_share(req.json(), tok["user"])
        return {"id": self.link(tok["user"], kind, ref)}

    def drop_share(self, req, tok, i):
        with self.db.write() as c:
            c.execute("delete from shares where id = ? and user = ?", (i, tok["user"]))
        return {"ok": True}

    def shared(self, req, tok, i):
        s = self.db.one("select s.user, s.kind, s.ref, u.name from shares s join users u on u.id = s.user where s.id = ?", i)
        if not s:
            raise HTTPError(404, "this link doesn't work any more")
        out, h = shared(self.db, s["user"], s["kind"], s["ref"]), req.headers.get("Authorization", "")
        me = self.db.auth(h[7:].strip()) if h.startswith("Bearer ") else None  # a login that has ended is no reason to refuse
        if me and me["scope"] == "app":
            out["by"] = s["name"]
            if me["user"] == s["user"]:
                out["mine"] = s["ref"]
        return out

    def send(self, req, tok):
        b, user = req.json(), tok["user"]
        key = f"send {user}"
        self.limit(key, 30, "that's a lot at once, try again later")
        self.note(key)
        to = self.db.one("select id, name from users where name = ?", str(b.get("to") or "").strip())
        if not to:
            raise HTTPError(404, "there's no account with that name")
        if to["id"] == user:
            raise HTTPError(400, "that's you")
        kind, ref, what = self.to_share(b, user)
        if tok["name"].lower() in live(self.db, to["id"], "block"):
            return {"ok": True}
        if len(live(self.db, to["id"], "sent")) >= MOST_SENT:
            raise HTTPError(409, f"{to['name']} has too much waiting already")
        data = {"what": kind, "from": tok["name"], "note": str(b.get("note") or "").strip()[:MAX_NOTE], "created": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                **({"deck": what} if kind == "deck" else {"share": self.link(user, kind, ref), "scope": ref})}
        self.db.sync(to["id"], 0, [{"kind": "sent", "id": secrets.token_hex(8), "data": data, "updated": now_ms(), "deleted": False}])
        return {"ok": True}

    def add_pic(self, req, tok):
        b = req.json()
        try:
            if isinstance(b.get("id"), str):
                row = self.db.one("select data from pics where id = ? limit 1", b["id"])
                if not row:
                    raise HTTPError(404, "no such picture")
                data = row["data"]
            else:
                data = base64.b64decode(b.get("data") or "", validate=True)
        except (ValueError, TypeError):
            raise HTTPError(400, "data: a JPEG in base64")
        if not data.startswith(b"\xff\xd8\xff"):
            raise HTTPError(400, "not a JPEG")
        if len(data) > MAX_PIC:
            raise HTTPError(413, "the picture is too large")
        user, i = tok["user"], hashlib.sha256(data).hexdigest()[:40]
        with self.db.write() as c:
            # those no card uses any more
            used = {x.get(k) for c2 in live(self.db, user, "card").values() for x in (c2, *tongues(c2)) for k in ("pic", "table")}
            old = c.execute("select id from pics where user = ? and created < ?", (user, now_ms() - PIC_WEEK)).fetchall()
            c.executemany("delete from pics where user = ? and id = ?", [(user, r["id"]) for r in old if r["id"] not in used])
            if c.execute("select count(*) n from pics where user = ?", (user,)).fetchone()["n"] >= MOST_PICS:
                raise HTTPError(400, "too many pictures")
            c.execute("insert into pics (id, user, data, created) values (?, ?, ?, ?) on conflict (id, user) do update set created = excluded.created",
                      (i, user, data, now_ms()))
        return {"id": i}

    def pic(self, req, tok, i):
        row = self.db.one("select data from pics where id = ? limit 1", i)
        if not row:
            raise HTTPError(404, "no such picture")
        return Picture(row["data"])

    def add_file(self, req, tok):
        try:
            data = base64.b64decode(req.json().get("data") or "", validate=True)
        except (ValueError, TypeError):
            raise HTTPError(400, "data: a file in base64")
        if not data:
            raise HTTPError(400, "the file is empty")
        if len(data) > MAX_FILE:
            raise HTTPError(413, f"the file is too large: {MAX_FILE >> 20} MB at most")
        user, i = tok["user"], hashlib.sha256(data).hexdigest()[:40]
        with self.db.write() as c:
            used = {f["file"] for v in live(self.db, user, "card").values() for f in (v.get("art"), v.get("front")) if isinstance(f, dict) and f.get("file")}
            used |= {v.get("file") for v in live(self.db, user, "frame").values()}
            old = c.execute("select id from files where user = ? and created < ?", (user, now_ms() - PIC_WEEK)).fetchall()
            c.executemany("delete from files where user = ? and id = ?", [(user, r["id"]) for r in old if r["id"] not in used])
            if c.execute("select coalesce(sum(length(data)), 0) n from files where user = ? and id != ?", (user, i)).fetchone()["n"] + len(data) > MOST_FILES:
                raise HTTPError(400, "no room for more artwork and frames")
            c.execute("insert into files (id, user, data, created) values (?, ?, ?, ?) on conflict (id, user) do update set created = excluded.created",
                      (i, user, data, now_ms()))
        return {"id": i}

    def file(self, req, tok, i):
        row = self.db.one("select data from files where id = ? and user = ?", i, tok["user"])
        if not row:
            raise HTTPError(404, "no such file")
        return {"data": base64.b64encode(row["data"]).decode()}

    def tokens(self, req, tok):
        rows = self.db.all("select id, scope, label, created, used from tokens where user = ? order by created",
                           tok["user"])
        return [dict(r) | {"current": r["id"] == tok["id"]} for r in rows]

    def make_token(self, req, tok):
        b = req.json()
        t, i = self.db.new_token(tok["user"], "tts", str(b.get("label") or "Tabletop Simulator"))
        return {"token": t, "id": i}

    def make_code(self, req, tok):
        key = ("code", tok["user"])
        self.limit(key, 30, "that's a lot of codes, try again later")
        self.note(key)
        label = str(req.json().get("label") or "Tabletop Simulator")
        return {"code": self.codes.put({"user": tok["user"], "by": tok["id"], "label": label}), "minutes": CODE_MINUTES}

    def code_login(self, req, tok):
        ip = ("code", req.client_ip())
        for key, tries in zip((ip, "codes"), CODE_TRIES):
            self.limit(key, tries, "too many codes tried, try again later")
        self.note(ip)
        self.note("codes")
        code = req.json().get("code")
        got = self.codes.take(re.sub(r"[\s-]", "", code).upper()) if isinstance(code, str) else None
        # only while the login that made it lasts: logging out, a new password or "revoke" ends its codes too
        if not got or not self.db.one("select 1 from tokens where id = ? and user = ?", got["by"], got["user"]):
            raise HTTPError(401, "it's wrong, used or too old: make a new one")
        t, _ = self.db.new_token(got["user"], "tts", got["label"])
        return {"token": t, "decks": len(tts_decks(self.db, got["user"]))}

    def drop_token(self, req, tok, i):
        with self.db.write() as c:
            n = c.execute("delete from tokens where id = ? and user = ?", (int(i), tok["user"])).rowcount
        if not n:
            raise HTTPError(404, "no such token")
        return {"ok": True}

    def handle(self, req, method):
        path = urlsplit(req.path).path.rstrip("/") or "/"
        allowed = []
        for m, rx, fn, scopes in self.routes:
            g = rx.match(path)
            if not g:
                continue
            allowed.append(m)
            if m != method:
                continue
            tok = None
            if scopes is not None:
                h = req.headers.get("Authorization", "")
                tok = self.db.auth(h[7:].strip()) if h.startswith("Bearer ") else None
                if not tok:
                    raise HTTPError(401, "not logged in")
                if tok["scope"] not in scopes:
                    raise HTTPError(403, "this token can't do that")
            return fn(req, tok, *(unquote(x) for x in g.groups()))
        raise HTTPError(405 if allowed else 404, "method not allowed" if allowed else "not found")


class Handler(BaseHTTPRequestHandler):
    app: App = None
    server_version = "rb-sync/1"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *a):  # no request bodies or tokens in the log, just the line
        line = re.sub(r"\?\S*", "?…", fmt % a)  # nor login codes
        sys.stderr.write(f"{self.client_ip()} {line}\n")

    def client_ip(self):
        if self.app.proxy:
            ip = self.headers.get("CF-Connecting-IP") or (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
            if ip:
                return ip
        return self.client_address[0]

    # The tunnel sends everybody's requests over the same few connections: what an answer leaves unread of a request's
    # body would be taken for the start of the next one, whoever's that is. So it's read, or the connection ends there.
    unread = 0  # bytes of the body still to come; None: can't tell

    def parse_request(self):
        ok = super().parse_request()
        if ok:
            n = self.headers.get("Content-Length") or "0"
            self.unread = int(n) if re.fullmatch("[0-9]{1,15}", n) and not self.headers.get("Transfer-Encoding") else None
        return ok

    def send_response(self, *a):
        left, self.unread = self.unread, 0
        super().send_response(*a)
        if left is None or left > 1 << 16:
            self.send_header("Connection", "close")
        elif left:
            self.rfile.read(left)

    def json(self):
        n = self.unread
        if n is None:
            raise HTTPError(411, "send the body with its Content-Length")
        if n > MAX_BODY:
            raise HTTPError(413, "too large")
        self.unread = 0
        try:
            b = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            raise HTTPError(400, "not JSON")
        if not isinstance(b, dict):
            raise HTTPError(400, "expected an object")
        return b

    def cors(self):
        o = self.headers.get("Origin")
        if o and self.app.origin_ok(o):
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Vary", "Origin")

    def reply(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.cors()
        self.end_headers()
        self.wfile.write(data)

    def reply_picture(self, data):
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "public, max-age=31536000, immutable")  # another picture has another address
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(data)

    def run(self, method):
        try:
            r = self.app.handle(self, method)
            if isinstance(r, Picture):
                self.reply_picture(r.data)
            else:
                self.reply(200, r)
        except Redirect as e:
            self.send_response(303)
            self.send_header("Location", str(e))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Length", "0")
            self.end_headers()
        except HTTPError as e:
            self.reply(e.status, {"error": str(e)})
        except Exception as e:  # keep the connection answering; the details go to the log only
            self.log_error("error: %r", e)
            self.reply(500, {"error": "server error"})

    def do_GET(self):
        self.run("GET")

    def do_POST(self):
        self.run("POST")

    def do_DELETE(self):
        self.run("DELETE")

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Max-Age", "86400")
        self.send_header("Content-Length", "0")
        self.end_headers()


def make_server(db_path, host="0.0.0.0", port=8080, origins=None, proxy=False, oidc=None):
    origins = origins or [o.strip() for o in os.environ.get("RB_ORIGINS", "https://rb.raumi.dev").split(",") if o.strip()]
    db = DB(db_path)
    handler = type("H", (Handler,), {"app": App(db, origins, proxy, oidc, OpenRift.from_env(db))})
    srv = ThreadingHTTPServer((host, port), handler)
    srv.daemon_threads = True
    return srv


# --- command line -----------------------------------------------------------------------------------------------

def ask_password():
    if not sys.stdin.isatty():
        return sys.stdin.readline().rstrip("\n")
    pw = getpass.getpass("password: ")
    if pw != getpass.getpass("again: "):
        sys.exit("the passwords differ")
    return pw


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--db", default=os.environ.get("RB_DB", "rb.sqlite"))
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve")
    s.add_argument("--host", default="0.0.0.0")
    s.add_argument("--port", type=int, default=int(os.environ.get("RB_PORT", 8080)))
    s.add_argument("--proxy", action="store_true", default=os.environ.get("RB_PROXY") == "1")
    for c in ("adduser", "passwd", "nopasswd", "revoke"):
        sub.add_parser(c).add_argument("name")
    sub.add_parser("users")
    a = ap.parse_args()

    if a.cmd == "serve":
        srv = make_server(a.db, a.host, a.port, proxy=a.proxy, oidc=OIDC.from_env())
        print(f"rb sync on {a.host}:{srv.server_address[1]}, {a.db}", file=sys.stderr, flush=True)
        # in a container it's process 1, which ignores SIGTERM unless told: stop at once (docker stop, the backup)
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass
        return
    db = DB(a.db)
    if a.cmd == "users":
        for u in db.all("select name, created, (select count(*) from records r where r.user = users.id and not deleted) n "
                        "from users order by name"):
            print(f"{u['name']}\t{u['n']} records\tsince {time.strftime('%Y-%m-%d', time.localtime(u['created'] / 1000))}")
        return
    if a.cmd == "nopasswd":
        why = db.no_password(a.name)
        sys.exit(why) if why else print(f"{a.name} logs in with the passkey only")
        return
    if a.cmd == "revoke":
        if not db.revoke(a.name):
            sys.exit(f"no user {a.name}")
        print(f"{a.name} is logged out everywhere and can't log in; the records are kept")
        return
    pw = ask_password()
    if len(pw) < 8:
        sys.exit("use at least 8 characters")
    if a.cmd == "adduser":
        try:
            db.add_user(a.name, pw)
        except sqlite3.IntegrityError:
            sys.exit(f"{a.name} exists already (passwd changes the password)")
        print(f"added {a.name}")
    elif not db.set_password(a.name, pw):
        sys.exit(f"no user {a.name}")
    else:
        print(f"new password for {a.name}; their devices have to log in again")


if __name__ == "__main__":
    main()
