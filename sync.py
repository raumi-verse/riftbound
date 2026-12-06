#!/usr/bin/env python3
"""Pull every Riftbound card from OpenRift and write web/cards.js for the browser.

    python3 sync.py            # cards only, images are loaded from OpenRift
    python3 sync.py --images   # also keep every picture in web/img/ for offline use

OpenRift (openrift.app, free, no key) has every printing: the promos (Nexus Nights, regionals, bundles) with where
they came from, finishes, signed and over-numbered ones. One request for the whole catalog; the cards from the English printings, the other languages only for openrift.js.
A printing's id is its collector code ("OGN-007a"); a promo that shares its code with the plain card gets a suffix
("UNL-001-Nexus"), metal ones the finish too ("OGN-263-Prize-Metal"). Ids the page had before and that are gone now stay as
aliases (cards.js "aliases"), so collections and decks keep their cards.

The game's symbols (domains, might, exhaust, energy, types, rarities, keyword banners) are kept in web/icons/; only
missing ones are downloaded, from Piltover Archive's CDN.
"""
import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

OPENRIFT = "https://openrift.app"
CDN = "https://cdn.piltoverarchive.com"  # the symbols only
UA = {"User-Agent": "rb (rb.raumi.dev)"}  # OpenRift asks for the project and where to find it
WEB = Path(__file__).resolve().parent / "web"
DOMAINS = {"fury", "calm", "mind", "body", "chaos", "order"}
STD = {"normal", "foil"}  # finishes of one printing; metal ones are printings of their own


def get_json(url, tries=5):
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                return json.load(r)
        except Exception as e:
            if n == tries - 1:
                raise
            print(f"  retry {url}: {e}", file=sys.stderr)
            time.sleep(2 * (n + 1))


def fetch_catalog():
    return get_json(f"{OPENRIFT}/api/v1/catalog?langs=EN,SC,FR,KR,TC")  # English for the cards, the rest for openrift.js


def plain(s):
    """Straight quotes, and reminder text without its _italics_ marks: the page sets reminders itself."""
    s = unicodedata.normalize("NFKC", s or "").strip()
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"')
    return re.sub(r"(?<!\w)_(\(.*?\))_(?!\w)", r"\1", s, flags=re.S)


def champions(cards):
    """Champions are named by their champion units ("Jinx, Rebel"); a legend's champion is its tag."""
    champs = {c["name"].split(", ")[0] for c in cards if "champion" in c["superTypes"] and "legend" not in c["types"] and ", " in c["name"]}
    for c in cards:
        if "legend" in c["types"] and c["tags"] and not any(t in champs for t in c["tags"]):
            champs.add(c["tags"][-1])
    return champs


def champion_of(c, champs):
    tags = c["tags"] or []
    prefix = c["name"].split(", ")[0] if ", " in c["name"] else None
    if c["type"] == "Legend":
        return next((t for t in tags if t in champs), prefix)
    if prefix in champs:
        return prefix
    return next((t for t in tags if t in champs), None)


def channel_chain(slug, channels):
    """["Nexus Night", "Unleashed"]: a distribution channel and its parents, outermost first, without "Tournament"."""
    out, c = [], channels.get(slug)
    while c:
        out.append(c["label"])
        c = channels.get(c.get("parentId"))
    return [x for x in reversed(out) if x != "Tournament"]


def suffix_of(slug):
    """A promo's id suffix from where it came from: nexus-unl -> Nexus, …-prize-wall -> Prize."""
    if slug.startswith("nexus-"):
        return "Nexus"
    if slug.startswith("worlds-"):
        return "Worlds"
    for end, word in (("prize-wall", "Prize"), ("best-of", "BestOf"), ("-1st", "First"), ("-top8", "Top8"), ("participation", "Participation")):
        if slug.endswith(end):
            return word
    return "".join(w.capitalize() for w in slug.split("-"))


FINISH_WORD = {"metal": "Metal", "metal-deluxe": "MetalDeluxe", "shatter-foil": "Shatter"}
SET_OF_CHANNEL = {"worlds-2025": "WRLD25"}


# OpenRift's languages as the page's versions (collection.js LANGS); the user's Chinese cards are simplified, so
# traditional ones (TC) are counted as zh too, but only approximately (see build's links)
LANG_VER = {"EN": "", "SC": "zh", "FR": "fr", "KR": "ko"}


def build(catalog, old=None, links=None):
    """OpenRift's catalog (and the cards.js before, for its ids) -> (cards, sets, aliases) in the page's format.

    links, a dict, is filled with how OpenRift's own ids find the page's (for openrift.js):
      cards:     OpenRift card id -> the page's card id
      printings: OpenRift printing id -> [the page's printing id, version ("", "foil", "zh", "zh-foil", …)]
      approx:    OpenRift printing ids counted as something close: a printing the page doesn't have (a Chinese-only
                 promo, a traditional Chinese one) under the card's plain printing. Read only, never written to.
    """
    old = old or {}
    if links is not None:
        links.update(cards={}, printings={}, approx=[])
    uuid = {id(p): pid for pid, p in catalog["printings"].items()}
    sets = {s["id"]: s for s in catalog["sets"]}
    channels = {c["slug"]: c for c in catalog["distributionChannels"]}
    channels.update({c["id"]: c for c in catalog["distributionChannels"]})
    set_date = {s["slug"]: (s["releases"].get("EN") or min(s["releases"].values(), key=lambda r: r["releasedAt"], default={})).get("releasedAt", "9999")[:10]
                for s in catalog["sets"]}
    cards_in = catalog["cards"]
    champs = champions(list(cards_in.values()))
    old_cards = {c["id"]: c for c in old.get("cards", [])}

    by_card, foreign = defaultdict(list), defaultdict(list)
    for p in catalog["printings"].values():
        if p.get("size", "standard") != "standard":
            continue
        (by_card if p["language"] == "EN" else foreign)[p["cardId"]].append(p)

    def group_key(p):
        chans = tuple(sorted(x["channel"] for x in p["distributionChannels"]))
        finish = "std" if p["finish"] in STD else p["finish"]
        return (p["shortCode"], tuple(sorted(map(str, p["markers"]))), chans, p["artVariant"], p["isSigned"], p["isOvernumbered"], finish)

    def version(p, lang=None):
        lang = LANG_VER.get(p["language"], "zh") if lang is None else lang
        return "-".join(x for x in [lang, "foil" if p["finish"] == "foil" else ""] if x)

    def image(p, size="full"):
        return f"{OPENRIFT}/media/cards/{p['images'][0]['imageId']}-{size}.webp" if p.get("images") else None

    cards, used_sets = [], {}
    for cid, prints in by_card.items():
        c = cards_in[cid]
        # one printing per physical card: foil and normal of it together; metal finishes, stamps and sources apart
        groups = defaultdict(list)
        for p in prints:
            groups[group_key(p)].append(p)

        def rank(key):
            code, markers, chans, art, signed, over, finish = key
            setslug = sets[groups[key][0]["setId"]]["slug"]
            return (bool(markers) or bool(chans), finish != "std", art != "normal", signed, over, set_date.get(setslug, "9999"), code)

        keys = sorted(groups, key=rank)
        # ids: the plain one keeps the code, the others get a suffix
        ids, taken = {}, set()
        by_code = defaultdict(list)
        for k in keys:
            by_code[k[0]].append(k)
        for code, ks in by_code.items():
            for i, k in enumerate(ks):
                _, markers, chans, art, signed, over, finish = k
                base = code if re.search(r"-\w*\d", code) else f"{code}-{re.sub(r'[^A-Za-z0-9]+', '', c['name'])}"  # tokens: "OGN"
                words = [] if i == 0 else ([suffix_of(chans[0])] if chans else []) + ([FINISH_WORD.get(finish, finish.title())] if finish != "std" else [])
                pid = cand = "-".join([base, *words])
                n = 2
                while cand in taken:
                    cand, n = f"{pid}-{n}", n + 1
                taken.add(cand)
                ids[k] = cand

        types = [("Card" if t == "other" else t.capitalize()) for t in c["types"]]
        ctype = " ".join(types)
        supertype = None if "legend" in c["types"] else (c["superTypes"][0].capitalize() if c["superTypes"] else None)
        printings = []
        plain_img = {}
        for k in keys:
            ps = groups[k]
            img = next((image(p) for p in ps if p.get("images")), None)
            if img and k[-1] == "std":
                plain_img.setdefault(k[0], img)
        for k in keys:
            code, markers, chans, art, signed, over, finish = k
            ps = groups[k]
            p0 = ps[0]
            setslug = sets[p0["setId"]]["slug"]
            pset = next((f"{ch.split('-')[1].upper()}-NN" for ch in chans if ch.startswith("nexus-")), None) or next((SET_OF_CHANNEL[ch] for ch in chans if ch in SET_OF_CHANNEL), setslug)
            if pset not in used_sets:
                if pset.endswith("-NN"):
                    parent = next((x for x in catalog["sets"] if x["slug"] == pset[:-3]), sets[p0["setId"]])
                    used_sets[pset] = {"id": pset, "name": f"{parent['name']} | Nexus Night", "date": set_date.get(parent["slug"], "9999")}
                elif pset in SET_OF_CHANNEL.values():
                    used_sets[pset] = {"id": pset, "name": channels[chans[0]]["label"], "date": set_date.get(setslug, "9999")}
                else:
                    used_sets[pset] = {"id": pset, "name": sets[p0["setId"]]["name"], "date": set_date.get(setslug, "9999")}
            finishes = {p["finish"] for p in ps}
            kind = [{"altart": "Alt Art", "ultimate": "Ultimate"}.get(art, "")]
            kind += ["Overnumbered" if over else "", "Signed" if signed else "", {"metal": "Metal", "metal-deluxe": "Metal Deluxe", "shatter-foil": "Shatter Foil"}.get(finish, "")]
            if chans:
                kind.append(" · ".join(channel_chain(chans[0], channels)))
            m = re.search(r"-[A-Z]*(\d+)", code)
            printings.append({
                "id": ids[k],
                "set": pset,
                "num": int(m.group(1)) if m and not re.search(r"-[A-Z]+\d", code) else None,
                "rarity": p0["rarity"].capitalize(),
                "kind": " · ".join(x for x in kind if x),
                "alt": art != "normal",
                "overnumbered": over,
                "signature": signed,
                "promo": bool(markers) or bool(chans),
                "artist": next((p["artist"] for p in ps if p.get("artist")), "") or "",
                "img": next((image(p) for p in ps if p.get("images")), None) or plain_img.get(code),
                # exists only as foil, or not as foil; nothing: both (or not known)
                **({"foil": "only"} if finishes == {"foil"} else {"foil": "no"} if finishes == {"normal"} else {}),
            })
        # the card's id: the one it had, else its plain printing
        new_ids = [p["id"] for p in printings]
        card_id = next((i for i in new_ids if i in old_cards), new_ids[0])
        if links is not None:
            links["cards"][cid] = card_id
            for k in keys:
                for p in groups[k]:
                    links["printings"][uuid[id(p)]] = [ids[k], version(p)]
            for p in foreign[cid]:
                k = group_key(p)
                exact = k in ids and p["language"] in LANG_VER
                links["printings"][uuid[id(p)]] = [ids[k] if exact else ids[keys[0]], version(p, None if p["language"] in LANG_VER else "zh" if p["language"] == "TC" else "")]
                if not exact:
                    links["approx"].append(uuid[id(p)])
        base = groups[keys[0]][0]
        errata = c["errata"][0] if c.get("errata") else None
        text = plain(errata["correctedRulesText"] if errata and errata.get("correctedRulesText") else base.get("printedRulesText"))
        effect = plain(errata["correctedEffectText"] if errata and errata.get("correctedEffectText") else base.get("printedEffectText"))
        ban = next((b["bannedAt"] for b in c.get("bans") or [] if b.get("formatId") == "standard"), None)
        tags = [plain(t) for t in c["tags"] or []]
        champ = champion_of({"name": c["name"], "tags": c["tags"], "type": "Legend" if "legend" in c["types"] else ctype}, champs)
        champ = plain(champ) if champ else None
        name = plain(c["name"])
        if "legend" in c["types"] and champ and not name.startswith(f"{champ}, "):  # OpenRift names a legend by its title alone
            name = f"{champ}, {name.removesuffix(', Starter')}"
        role = None
        if champ:
            role = 0 if "legend" in c["types"] else 1 if supertype == "Champion" else 2 if supertype == "Signature" else 3
        cards.append({
            "id": card_id,
            "name": name,
            "champion": champ,
            "role": role,
            "type": ctype,
            "supertype": supertype,
            "domains": [d.capitalize() for d in c["domains"] if d != "colorless"],
            "energy": c["energy"] or 0,  # 0 where a card has none, as the page always had it
            "might": c["might"] or 0,
            "power": c["power"] or 0,
            "rarity": base["rarity"].capitalize(),
            "tags": tags,
            "text": text,
            "alltext": "\n".join(filter(None, [text, effect])),
            "flavour": plain(base.get("flavorText")) or None,
            "banned": ban,
            **({"errata": errata.get("source") or "Errata"} if errata else {}),
            "landscape": "battlefield" in c["types"],
            "printings": printings,
        })
    cards.sort(key=lambda c: c["id"])
    sets_out = sorted(used_sets.values(), key=lambda s: (s["date"], s["id"]))
    return cards, sets_out, aliases_for(cards, old)


def aliases_for(cards, old):
    """Ids the page had that are gone now -> the printing (or card) they are now: the same card by name, the printing
    whose id starts the same way, a promo for a promo, the same set. Older aliases stay, pointed at what exists."""
    new = {p["id"]: (c, p) for c in cards for p in c["printings"]}
    by_name = {c["name"]: c for c in cards}
    out = {}
    for oc in old.get("cards", []):
        c = by_name.get(oc["name"])
        for op in [*oc["printings"], {"id": oc["id"], "set": None, "promo": False}]:
            if op["id"] in new or op["id"] in out or not c:
                continue
            num = re.match(r"[A-Z0-9]+-[A-Z]*(\d+)", op["id"])

            def score(p):
                m = re.match(r"[A-Z0-9]+-[A-Z]*(\d+)", p["id"])
                return (bool(num and m and m.group(1) == num.group(1)), p["promo"] == op.get("promo"), p["set"] == op.get("set"), -len(p["id"]))
            out[op["id"]] = max(c["printings"], key=score)["id"]
    for k, v in (old.get("aliases") or {}).items():
        if k not in new and k not in out:
            out[k] = out.get(v, v) if v in new or v in out else v
    return {k: v for k, v in sorted(out.items()) if v in new}


def download(url, f):
    if f.exists():
        return True
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
            data = r.read()
    except Exception as e:
        if getattr(e, "code", None) != 404:  # a keyword without its own numbered banner is expected
            print(f"  {url}: {e}", file=sys.stderr)
        return False
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(data)
    return True


def save_icons(cards):
    """The symbols into web/icons/; returns {keyword: icon path} for the keyword banners that exist,
    "assault 2" and "assault" separately (the page falls back to the plain banner plus the number)."""
    out = WEB / "icons"
    for name in [*sorted(DOMAINS), "might", "tap", "rune"]:
        download(f"{CDN}/icons/{name}.webp", out / f"{name}.webp")
    download(f"{CDN}/icons/neutral.svg", out / "colorless.svg")
    energies = {int(m) for c in cards for m in re.findall(r":rb_energy_(\d+):", c["alltext"])}
    energies |= {c["energy"] for c in cards if c["energy"] is not None}
    for n in sorted(energies):
        download(f"{CDN}/icons/{n}.svg", out / f"{n}.svg")
    for t in {c["type"] for c in cards}:
        download(f"{CDN}/types/{urllib.parse.quote(t.lower())}.webp", out / f"type-{t.lower().replace(' ', '-')}.webp")
    for r in {p["rarity"] for c in cards for p in c["printings"]}:
        download(f"{CDN}/rarities/{r.lower()}.webp", out / f"rarity-{r.lower()}.webp")
    kws = {}
    for c in cards:
        for m in re.finditer(r"\[([A-Za-z][A-Za-z -]*?)( \d+)?\]", c["alltext"]):
            for k in filter(None, [m.group(1) + (m.group(2) or ""), m.group(1)]):
                k = k.lower()
                if k in kws:
                    continue
                f = out / "kw" / (re.sub(r"\W+", "-", k) + ".svg")
                remote = "Reaction" if k == "reaction" else urllib.parse.quote(k.upper())
                kws[k] = f"icons/kw/{f.name}" if download(f"{CDN}/description_keywords/{remote}.svg", f) else None
    return {k: v for k, v in sorted(kws.items()) if v}


def save_images(cards):
    out = WEB / "img"
    out.mkdir(exist_ok=True)
    for c in cards:
        for p in c["printings"]:
            if not p["img"]:
                continue
            f = out / (re.sub(r"[^\w.-]", "_", p["id"]) + Path(p["img"]).suffix)
            if not f.exists():
                try:
                    with urllib.request.urlopen(urllib.request.Request(p["img"], headers=UA), timeout=30) as r:
                        f.write_bytes(r.read())
                except Exception as e:
                    print(f"  image {p['id']}: {e}", file=sys.stderr)
                    continue
            p["img"] = "img/" + f.name


def save_links(links):
    """web/openrift.js: OpenRift's ids -> the page's (build's links), for the collection and decks kept on OpenRift.
    Its own file: only the pages that talk to OpenRift load it, and cards.js stays the size it was."""
    out = WEB / "openrift.js"
    text = "window.OPENRIFT = " + json.dumps({**links, "approx": sorted(links["approx"])}, ensure_ascii=False, sort_keys=True) + ";\n"
    if not out.exists() or out.read_text() != text:
        out.write_text(text)


def main():
    print("fetching the catalog from OpenRift…", file=sys.stderr)
    out = WEB / "cards.js"
    old = json.loads(out.read_text().removeprefix("window.DATA = ").rstrip().rstrip(";")) if out.exists() else {}
    catalog = fetch_catalog()
    links = {}
    cards, sets, aliases = build(catalog, old, links)
    variants = [p for c in cards for p in c["printings"]]
    keywords = save_icons(cards)
    if "--images" in sys.argv:
        print("saving images…", file=sys.stderr)
        save_images(cards)
    save_links(links)
    if old:  # same cards as last time: leave the file (and its date) alone, so git sees no change
        if old["cards"] == cards and old["sets"] == sets and old.get("keywords") == keywords and old.get("aliases", {}) == aliases:
            print(f"{len(variants)} printings, no changes", file=sys.stderr)
            return
    data = {"synced": datetime.now(timezone.utc).isoformat(timespec="seconds"), "source": "OpenRift (openrift.app)", "sets": sets,
            "keywords": keywords, "aliases": aliases, "cards": cards}
    out.write_text("window.DATA = " + json.dumps(data, ensure_ascii=False) + ";\n")
    champs = {c["champion"] for c in cards if c["champion"]}
    print(f"{len(variants)} printings -> {len(cards)} cards, {len(champs)} champions -> web/cards.js", file=sys.stderr)


if __name__ == "__main__":
    main()
