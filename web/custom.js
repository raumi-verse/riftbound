"use strict";
// Your own cards, made on custom.html: records of your account, put among the cards when a page loads, so they can be
// found, built with and taken to the Tabletop Simulator table (server.py's /tts/…). They aren't in cards.js, and a search
// leaves them out unless it asks (is:custom) or Custom is on (query.js run). No DOM. Needs cards.js and store.js, before query.js.
//
//   card   "CUS-001": {name, type, supertype, champion, domains: [], energy, might (gear: what it gives), power, rarity,
//          tags: [], text, flavour, artist, copyright, code, no: its set's code and its number there as printed ("RUM", "10/18"), makes: [token names or ids of yours], replaces: the table's token
//          this one comes instead of, for you ("Recruit"), pic, table, drawn, gone, created}
//          remind: its keywords are explained on the card; tr: {ja: {name, text, flavour, tags, pic, table}} what it says in other languages (lang.js)
//          pic: the id of its picture on the server (POST /pics), or an address; table: a battlefield's, turned as the
//          table wants it; origin, mark: taken from somebody's shared deck (take); drawn: the picture was drawn from the values, not given; gone: taken out, kept for old decks

const CUSTOM = (() => {
  const SET = "CUS", IS_ID = /^CUS-\d+$/i;
  const server = () => {
    let at = null;
    try { at = JSON.parse(localStorage.getItem("rb-sync"))?.server; } catch { /* not logged in, or no storage */ }
    return (at || window.SETTINGS?.syncServer || "https://rb-api.raumi.dev").replace(/\/+$/, "");
  };
  const pic = (ref) => (!ref ? null : /^https?:/.test(ref) ? ref : `${server()}/pics/${ref}.jpg`);
  // a text without the marks of cardtext.js for targets and line breaks, to search
  const bare = (t) => (t || "").replace(/\{([^{}\n]+)\}/g, "$1").replace(/↵\n?/g, "\n").replace(/->/g, "→");
  // a record as cards.js has its cards
  function card(id, d) {
    const name = d.name || id, champion = d.champion || (d.type === "Legend" ? name.split(", ")[0] : null), unit = /Unit/.test(d.type), rarity = d.rarity || "Common";
    return {
      id, name, champion, role: !champion ? null : d.type === "Legend" ? 0 : d.supertype === "Champion" ? 1 : d.supertype === "Signature" ? 2 : 3,
      type: d.type || "Unit", supertype: d.supertype || null, domains: d.domains || [], energy: d.energy || 0, might: unit ? d.might || 0 : 0, power: d.power || 0, rarity,
      tags: [...new Set([...(d.tags || []), ...(champion ? [champion] : [])])], text: d.text || "", alltext: bare(d.text), flavour: d.flavour || null, banned: null,
      landscape: d.type === "Battlefield", custom: true, code: d.code || null, printed: [d.code, d.no].filter(Boolean).join(" • "), ...(d.gone ? { gone: true } : {}), ...(d.tr ? { tr: d.tr } : {}),
      printings: [{ id, set: SET, num: Number(id.split("-")[1]) || null, rarity, kind: "", alt: false, overnumbered: false, signature: false, promo: false,
        artist: d.artist || null, img: pic(d.pic), foil: "no", langs: Object.fromEntries(Object.entries(d.tr || {}).filter(([, t]) => t?.pic).map(([l, t]) => [l, pic(t.pic)])) }],
    };
  }
  const all = () => STORE.all("card").filter((r) => IS_ID.test(r.id)).map(({ id, data }) => ({ id, ...data })).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  // the next free number; of those taken out too, as decks may still name them
  const nextId = () => `${SET}-${String(Math.max(0, ...all().map((c) => Number(c.id.split("-")[1]))) + 1).padStart(3, "0")}`;
  // is it in a version of a deck, a deck being built, or a game?
  const used = (id) => {
    const has = (s) => ` ${s || ""} `.includes(` ${id} `);
    return STORE.all("deckver").some((v) => has(v.data.ids) || has(v.data.side)) || STORE.all("draft").some(({ data: d }) => d.legend === id || d.cards?.[id] || d.side?.[id])
      || STORE.all("match").some((m) => m.data.oppLegend === id) || STORE.get("game", "current")?.oppLegend === id;
  };
  const stamp = () => JSON.stringify(all());

  // among the page's cards; one named like a real card says it's yours, as lists go by name
  const mine = all();
  let loaded = stamp();
  if (mine.length && window.DATA) {
    const names = new Set(window.DATA.cards.map((c) => c.name.toLowerCase()));
    window.DATA.cards.push(...mine.map((r) => { const c = card(r.id, r); return names.has(c.name.toLowerCase()) ? { ...c, name: `${c.name} (custom)` } : c; }));
    window.DATA.sets.push({ id: SET, name: "Custom", date: "9999-12-31" });
  }

  // ---------- cards of somebody else's, that come with a deck they share (share.js) ----------
  // They have the other's ids, so they get ids of this page's before the deck's list is read.

  const KNOWN = { type: ["Unit", "Spell", "Gear", "Legend", "Battlefield", "Rune"], supertype: ["Champion", "Signature", "Token"],
    rarity: ["Common", "Uncommon", "Rare", "Epic", "Showcase", "Promo"], domains: ["Fury", "Calm", "Mind", "Body", "Chaos", "Order"] };
  const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
  // what it says in other languages, and its pictures there
  function tongues(tr) {
    const out = Object.entries(tr && typeof tr === "object" ? tr : {}).filter(([l, t]) => /^[a-z]{2}$/.test(l) && t && typeof t === "object").slice(0, 8).map(([l, t]) => [l, { name: str(t.name, 80), text: str(t.text, 3000), flavour: str(t.flavour, 500),
      tags: (Array.isArray(t.tags) ? t.tags : []).filter((x) => typeof x === "string").slice(0, 20).map((x) => x.slice(0, 80)), pic: /^[0-9a-f]{40}$/.test(t.pic) ? t.pic : null, table: /^[0-9a-f]{40}$/.test(t.table) ? t.table : null }]);
    return out.length ? { tr: Object.fromEntries(out) } : {};
  }
  // another's data, so nothing in it is taken as it comes
  function clean(d) {
    const num = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v)) || 0));
    const list = (v, max) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, max).map((x) => x.slice(0, 80)) : []);
    const known = (k, or) => (KNOWN[k].includes(d[k]) ? d[k] : or), instead = d.supertype === "Token" && TABLE_TOKENS.includes(d.replaces), ref = (v) => (/^[0-9a-f]{40}$/.test(v) ? v : null);
    return { name: str(d.name, 80).trim() || "A card", type: known("type", "Unit"), supertype: known("supertype", null), champion: str(d.champion, 80) || null,
      domains: list(d.domains, 6).filter((x) => KNOWN.domains.includes(x)), energy: num(d.energy, 99), might: num(d.might, 99), power: num(d.power, 9), rarity: known("rarity", "Common"),
      tags: list(d.tags, 20), text: str(d.text, 3000), flavour: str(d.flavour, 500) || null, artist: str(d.artist, 80) || null, copyright: str(d.copyright, 60) || null, code: str(d.code, 8) || null, no: str(d.no, 12) || null, makes: list(d.makes, 20), pic: ref(d.pic), table: ref(d.table), drawn: !!d.drawn, ...(instead ? { replaces: d.replaces } : {}), ...(d.remind ? { remind: true } : {}), ...tongues(d.tr) };
  }
  // what a card says and looks like, but not the tokens it makes, whose ids differ, or what it comes instead of: is it still as it was taken?
  const mark = (d) => { let h = 5381; for (const ch of JSON.stringify([d.name, d.type, d.supertype, d.champion, d.domains, d.energy, d.might, d.power, d.rarity, d.tags, d.text, d.flavour, d.artist, d.pic, d.table, ...(d.code || d.no ? [d.code, d.no] : []), ...(d.copyright ? ["©", d.copyright] : []), ...(d.tr ? ["tr", JSON.stringify(d.tr)] : [])].map((x) => x ?? null))) h = (h * 33 + ch.codePointAt(0)) % 9007199254740881; return h.toString(36); };
  // into the page's lookups (deck.js, collection.js, library.js, rulings.js: those it has)
  function enter(id, d, guest) {
    const c = { ...card(id, d), ...(guest ? { guest: true } : {}) }, was = CARD_BY_ID.get(id);
    if (was) return Object.assign(was, c);
    CARD_BY_ID.set(id, c); BY_PRINT.set(id, c); PRINT_ID.set(id, id); PRINTS.set(id, { card: c, p: c.printings[0] });
    if (typeof RULE_CARDS !== "undefined") RULE_CARDS.set(id, c);
    if (!guest) CARDS.push(c);
    return c;
  }
  const theirs = (cards) => Object.entries(cards && typeof cards === "object" ? cards : {}).filter(([id, d]) => IS_ID.test(id) && d && typeof d === "object").map(([id, d]) => [id.toUpperCase(), String(d.origin || id), clean(d)]);
  // a list with their ids in it, with this page's: one that isn't known becomes no card at all, not one of yours
  const renumber = (list, ids) => String(list || "").replace(/\bCUS-\d+\b/gi, (m) => ids[m.toUpperCase()] || `${SET}-0`);
  const guests = new Map(); // origin and mark -> id; far from the ids of yours
  // to look at a shared deck: its cards for this page only. -> its list, readable here
  function look({ list, cards }) {
    const ids = {};
    for (const [id, origin, d] of theirs(cards)) {
      const k = `${origin} ${mark(d)}`;
      if (!guests.has(k)) { guests.set(k, `${SET}-9${String(guests.size + 1).padStart(6, "0")}`); enter(guests.get(k), d, true); }
      ids[id] = guests.get(k);
    }
    return renumber(list, ids);
  }
  const instead = (token, but) => all().find((c) => c.replaces === token && !c.gone && c.id !== but); // yours that comes instead of it
  // the tokens of a shared deck that would come instead of the table's for you: [their name, the table's]
  const swaps = ({ cards }) => theirs(cards).filter(([, origin, d]) => d.replaces && !all().some((c) => c.origin === origin && "replaces" in c) && !instead(d.replaces)).map(([, , d]) => [d.name, d.replaces]);
  // to keep it: its cards become yours. One you took before is brought up to date, unless you changed it since.
  // -> {list, ids: those that were written}
  function take({ list, cards }) {
    const own = all(), ids = {}, written = [], had = {};
    let n = Number(nextId().split("-")[1]);
    for (const [id, origin] of theirs(cards)) {
      had[id] = own.find((c) => c.origin === origin);
      ids[id] = had[id]?.id || `${SET}-${String(n++).padStart(3, "0")}`;
    }
    taking = true;
    try {
      for (const [id, origin, d] of theirs(cards)) {
        const was = had[id], at = ids[id];
        if (was && mark(was) !== was.mark) { if (was.gone) STORE.put("card", at, { ...STORE.get("card", at), gone: false }); continue; }
        const taken = new Set(all().filter((c) => c.id !== at && !c.gone).map((c) => c.name.toLowerCase()));
        let name = d.name;
        for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${d.name} (${i})`;
        // instead of the table's token, unless one of yours does that, or you set this one otherwise
        const { replaces, ...says } = d, swap = was && "replaces" in was ? was.replaces : replaces, rival = swap && instead(swap, at);
        const rec = { ...says, name, ...(swap === undefined || rival ? {} : { replaces: swap }), makes: d.makes.map((t) => (IS_ID.test(t) ? ids[t.toUpperCase()] : t)).filter(Boolean), origin, created: was?.created || new Date().toISOString() };
        STORE.put("card", at, { ...rec, mark: mark(rec) });
        enter(at, rec, false);
        written.push(at);
      }
    } finally { taking = false; loaded = stamp(); }
    return { list: renumber(list, ids), ids: written };
  }
  let taking = false;
  return { SET, IS_ID, card, all, pic, nextId, used, look, take, swaps, any: mine.some((c) => !c.gone), changed: () => !taking && stamp() !== loaded };
})();
