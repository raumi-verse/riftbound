"use strict";
// Your decks, their versions and your matches, as records in the store. No DOM (test/ runs it in node).
// Needs query.js, store.js, deck.js and collection.js first.
//
//   deck    {name, status: "pinned"|"active"|"archived", notes, tags: [], legend: card id, version: deckver id, created,
//            instead: {the table's token: id of yours that comes instead of it in this deck, or null: the table's},
//            maybe: {card id: n}, maybeArts: cards considered for it, in no version's list (draft.js)}
//   deckver {deck, n, list (deckText), code (Piltover deck code or ""), ids (printing ids, one per copy: legend, champion,
//            main deck, battlefields, runes), side (the sideboard's), champ (the chosen champion's id), tokens (the
//            table's its cards make, by name: a shared deck brings your own that come instead of those), notes (what's new in
//            it and why), created}
//           never changed but for its notes; a deck's list changes by a new version
//   match   {deck, deckver, date, source: "app"|"tts"|"atlas", result: "win"|"loss"|"draw", first: true|false|null,
//            me: {conquer, hold, extra}, opp: {…}, log: [{turn, who: "me"|"opp", kind, delta}], oppLegend: card id,
//            oppName, oppList, event, game (1–3), series (id of its best of 3), tags: [], notes, needsNotes}

const STATUSES = ["pinned", "active", "archived"];
const SOURCES = { tts: "TTS", atlas: "Rift Atlas" }; // where a game came from, if not from here
const CARD_BY_ID = new Map(CARDS.map((c) => [c.id, c]));
// a card from its id or any printing's id (the table sends the printing it has, e.g. OGN-251a); its card id
const cardOf = (id) => (id && (CARD_BY_ID.get(id) || PRINTS.get(String(id).toUpperCase())?.card)) || null;
const cardIdOf = (id) => cardOf(id)?.id ?? id ?? null;

// the tokens the table has pictures of (riftbound-tts, cards.json), by the names it finds them by
const TABLE_TOKENS = ["Buff", "Empowered", "XP Tracker", "Recruit", "Gold", "Sprite", "Mech", "Bird", "Sand Soldier", "Reflection", "Tentacle", "Bomb", "Shadow Clone", "Baron Pit", "Brush"];
// how a card's text names one: most are "a Recruit unit token", three are never called that
const NAMES_TOKEN = TABLE_TOKENS.map((t) => [t, { Buff: /\bbuff/i, Empowered: /\bempower/i, "XP Tracker": /\bXP\b/ }[t] || new RegExp(`\\b${t}s?\\b[^.]*\\btokens?\\b`, "i")]);
// those the cards of a deck (readDeck's result) make
function tokensMade(d) {
  const cards = new Set([d.legend, d.champion, ...d.main, ...d.battlefields, ...d.side].filter(Boolean));
  return NAMES_TOKEN.filter(([t, re]) => [...cards].some((c) => re.test(c.alltext || c.text || "") || (c.custom && STORE.get("card", c.id)?.makes?.includes(t)))).map(([t]) => t);
}

// the language a deck shows a card in: the one picked for it there, else the one you have the printing in
const deckLang = (deck, cardId, print = cardId) => deck?.artLang?.[cardId] || showLang(print || cardId);

const LIB = {
  decks: () => STORE.all("deck").map(({ id, data }) => ({ id, ...data })),
  deck: (id) => { const d = STORE.get("deck", id); return d && { id, ...d }; },
  versions: (deck) => STORE.all("deckver").filter((v) => v.data.deck === deck).map(({ id, data }) => ({ id, ...data })).sort((a, b) => a.n - b.n),
  version: (id) => { const v = STORE.get("deckver", id); return v && { id, ...v }; },
  matches: (deck) => STORE.all("match").filter((m) => !deck || m.data.deck === deck).map(({ id, data }) => ({ id, ...data }))
    .sort((a, b) => (b.date || "").localeCompare(a.date || "")),

  // A pasted list or code becomes a deck (deckId null) or the deck's next version, with a note; the same cards again
  // make no new one (a note goes to the one there is). -> {deck, version, created: bool, parsed (readDeck's result)}
  save(deckId, text, fields = {}, notes = "") {
    const parsed = readDeck(text);
    const list = deckText(parsed);
    let code = "";
    try { code = parsed.legend ? encodeDeckCode(parsed) : ""; } catch { /* a card no code can hold */ }
    const k = deckCopies(parsed), ids = [...k.legend, ...k.champion, ...k.main, ...k.battlefields, ...k.runes].map(([, p]) => p).join(" ");
    const side = k.side.map(([, p]) => p).join(" "), champ = k.champion[0]?.[1] || null;
    const now = new Date().toISOString();
    let deck = deckId && LIB.deck(deckId);
    if (deck) {
      const cur = deck.version && LIB.version(deck.version);
      if (cur && sameDeck(cur.list, list)) {
        if (notes) LIB.noteVersion(cur.id, [cur.notes, notes].filter(Boolean).join("\n"));
        if (Object.keys(fields).length) STORE.put("deck", deck.id, { ...strip(deck), ...fields });
        return { deck: deck.id, version: cur.id, created: false, parsed };
      }
    } else {
      deckId = STORE.uid();
      deck = { id: deckId, name: fields.name || (parsed.legend ? parsed.legend.name : "New deck"), status: "active", notes: "", tags: [], created: now };
    }
    const n = Math.max(0, ...LIB.versions(deckId).map((v) => v.n)) + 1;
    const vid = STORE.uid();
    STORE.put("deckver", vid, { deck: deckId, n, list, code, ids, side, champ, tokens: tokensMade(parsed), ...(notes ? { notes } : {}), created: now });
    STORE.put("deck", deckId, { ...strip(deck), ...fields, legend: parsed.legend?.id ?? deck.legend ?? null, version: vid });
    return { deck: deckId, version: vid, created: true, parsed };
  },
  // the id of your token that comes instead of the table's of that name in a deck: its choice, else the one set to; or null
  tokenIn(deck, name) {
    const own = CUSTOM.all().filter((c) => c.supertype === "Token"), chosen = deck.instead || {};
    return (name in chosen ? own.find((c) => c.id === chosen[name]) : own.find((c) => c.replaces === name && !c.gone))?.id || null;
  },
  // a version from before they noted their tokens does so now
  noteTokens(id) {
    const v = LIB.version(LIB.deck(id)?.version);
    if (v && !v.tokens) STORE.put("deckver", v.id, { ...strip(v), tokens: tokensMade(readDeck(v.list)) });
  },
  noteVersion(id, notes) { const v = LIB.version(id); if (v && (v.notes || "") !== notes) STORE.put("deckver", id, { ...strip(v), notes }); },
  setDeck(id, fields) { const d = LIB.deck(id); if (d) STORE.put("deck", id, { ...strip(d), ...fields }); },
  // a deck goes with its versions; its matches stay (they show as "deleted deck")
  removeDeck(id) {
    for (const v of LIB.versions(id)) STORE.del("deckver", v.id);
    STORE.del("deck", id);
  },
  // the event is the pairing's: changed on one game of a best of 3, it changes on the others
  saveMatch(id, fields) {
    const others = id && "event" in fields ? LIB.pairing(id).filter((m) => m.id !== id && m.event !== fields.event) : [];
    id ||= STORE.uid();
    const old = STORE.get("match", id) || { source: "app", date: new Date().toISOString(), tags: [], notes: "" };
    STORE.put("match", id, { ...old, ...fields });
    for (const m of others) STORE.put("match", m.id, { ...strip(m), event: fields.event });
    return id;
  },
  // the games played against the same opponent in one go: a best of 3's games in order, or the game alone
  pairing(id) {
    const m = LIB.matches().find((x) => x.id === id);
    if (!m) return [];
    return seriesOf(LIB.matches(m.deck)).find((u) => u.id === id || u.games?.some((g) => g.id === id))?.games || [m];
  },
  removeMatch: (id) => STORE.del("match", id),
};
const strip = (o) => { const { id, ...rest } = o; return rest; };

// W / L / D, games and win rate (draws count as half)
function record(matches) {
  const r = { win: 0, loss: 0, draw: 0, n: 0 };
  for (const m of matches) if (r[m.result] != null) { r[m.result]++; r.n++; }
  r.pct = r.n ? (r.win + r.draw / 2) / r.n : null;
  return r;
}
// Best of 3: a series' games as one match. Games saved with the same series id (the Play page) go together; older
// games and the table's go together by their numbers: game 2 after game 1 (then 3), same deck and opponent, within
// 6 hours. -> newest first, a lone game as it is, a series as {id: "s:…", series: true, games (in order), result,
// wins: {me, opp}, date (of its last game), deck, deckver, oppLegend, oppName, event, first (of game 1), source}
function seriesOf(ms) {
  const units = [], open = [];
  const key = (m) => `${m.deck}|${cardIdOf(m.oppLegend) || ""}|${(m.oppName || "").toLowerCase()}`;
  for (const m of [...ms].sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.game || 0) - (b.game || 0))) {
    let u = m.series ? open.find((x) => x.sid === m.series) : null;
    if (!u && !m.series && m.game > 1) {
      u = open.findLast((x) => !x.sid && x.key === key(m) && x.games.at(-1).game === m.game - 1
        && new Date(m.date) - new Date(x.games.at(-1).date) < 6 * 3600e3);
    }
    if (u) u.games.push(m);
    else if (m.series || m.game) { u = { sid: m.series || null, key: key(m), games: [m] }; open.push(u); units.push(u); }
    else units.push(m);
  }
  return units.map((u) => {
    if (!u.games) return u;
    if (u.games.length === 1) return u.games[0];
    const g = u.games, wins = { me: g.filter((m) => m.result === "win").length, opp: g.filter((m) => m.result === "loss").length };
    const last = g.at(-1);
    return { id: `s:${g[0].id}`, series: true, games: g, wins, result: wins.me > wins.opp ? "win" : wins.opp > wins.me ? "loss" : "draw",
      date: last.date, deck: last.deck, deckver: last.deckver, oppLegend: g[0].oppLegend, oppName: g[0].oppName, event: g.find((m) => m.event)?.event || "",
      first: g[0].first, source: g[0].source, needsNotes: g.some((m) => m.needsNotes) };
  }).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

// matches split by a key, biggest first: by version, opposing legend, going first or second
function recordBy(matches, key) {
  const by = new Map();
  for (const m of matches) { const k = key(m); if (!by.has(k)) by.set(k, []); by.get(k).push(m); }
  return [...by].map(([k, ms]) => ({ key: k, ...record(ms) })).sort((a, b) => b.n - a.n);
}

// copies per card name in a version's list
function counts(list) {
  const d = readDeck(list), m = new Map();
  for (const c of [d.legend, d.champion, ...d.main, ...d.battlefields, ...d.runes, ...(d.side || [])].filter(Boolean)) m.set(c.name, (m.get(c.name) || 0) + 1);
  return m;
}
// what changed from list a to list b: [{name, delta}] (+ added, − removed), by name
function diffLists(a, b) {
  const ca = a ? counts(a) : new Map(), cb = counts(b), out = [];
  for (const name of new Set([...ca.keys(), ...cb.keys()])) {
    const delta = (cb.get(name) || 0) - (ca.get(name) || 0);
    if (delta) out.push({ name, delta });
  }
  return out.sort((x, y) => y.delta - x.delta || x.name.localeCompare(y.name));
}
// what changed from list a to list b, by card: [{card, before, after, delta, section, from, to}] where from and to
// are the printings ({printing id: n}) that only one side has: a changed art shows with delta 0. Section: where the
// card sits in b (else a): legend, champion, main, battlefields, runes, side. Biggest change first, then by curve.
function diffDecks(a, b) {
  const SECTIONS = ["legend", "champion", "main", "battlefields", "runes", "side"];
  const tally = (list) => {
    const m = new Map();
    if (!list) return m;
    const k = deckCopies(readDeck(list));
    for (const sec of SECTIONS) for (const [c, p] of k[sec]) {
      const key = `${sec === "side" ? "side" : "deck"}|${c.id}`, e = m.get(key) || { card: c, n: 0, prints: {}, section: sec };
      e.n++; e.prints[p] = (e.prints[p] || 0) + 1;
      m.set(key, e);
    }
    return m;
  };
  const ta = tally(a), tb = tally(b), out = [];
  for (const key of new Set([...ta.keys(), ...tb.keys()])) {
    const x = ta.get(key), y = tb.get(key), card = (y || x).card;
    const before = x?.n || 0, after = y?.n || 0, from = {}, to = {};
    for (const p of new Set([...Object.keys(x?.prints || {}), ...Object.keys(y?.prints || {})])) {
      const d = (y?.prints[p] || 0) - (x?.prints[p] || 0);
      if (d > 0) to[p] = d; else if (d < 0) from[p] = -d;
    }
    // a card moving from the main deck to chosen champion (or back) is no change
    if (before === after && !Object.keys(to).length) continue;
    out.push({ card, before, after, delta: after - before, section: (y || x).section, from, to });
  }
  return out.sort((p, q) => SECTIONS.indexOf(p.section === "side" ? "side" : "main") - SECTIONS.indexOf(q.section === "side" ? "side" : "main")
    || (q.delta > 0) - (p.delta > 0) || Math.abs(q.delta) - Math.abs(p.delta) || (p.card.energy ?? 99) - (q.card.energy ?? 99) || p.card.name.localeCompare(q.card.name));
}

// two lists of the same cards in the same printings, with the same chosen champion, in whatever order
function sameDeck(a, b) {
  if (a === b) return true;
  const x = readDeck(a), y = readDeck(b);
  return !x.unread.length && !y.unread.length && x.champion?.id === y.champion?.id && !diffDecks(a, b).length;
}

// ---------- how a deck's cards are shown, in the builder and on its page ----------
// Main deck cards in groups, each sorted; remembered in the browser. An entry is [card, copies, printing id (or none)].
const DECK_GROUPS = [["type", "By type"], ["energy", "By energy"], ["domain", "By domain"], ["", "No groups"]];
const DECK_SORTS = [["energy,name", "Energy"], ["-energy,name", "Energy ↓"], ["name", "Name"], ["-might,energy,name", "Might ↓"], ["domain,energy,name", "Domain"], ["-copies,energy,name", "Copies ↓"]];
const DECK_KEYS = { energy: ([c]) => c.energy ?? 99, name: ([c]) => c.name.toLowerCase(), might: ([c]) => c.might ?? -1, domain: ([c]) => domainKey(c), copies: ([, n]) => n,
  print: ([c, , p]) => (!p || p === c.id ? "" : p) };
const DECK_VIEW = {
  read(key, options) { try { const v = localStorage.getItem(`rb-deck-${key}`); return options.some(([o]) => o === v) ? v : options[0][0]; } catch { return options[0][0]; } },
  get group() { return DECK_VIEW.read("group", DECK_GROUPS); },
  get sort() { return DECK_VIEW.read("sort", DECK_SORTS); },
  set(key, v) { try { localStorage.setItem(`rb-deck-${key}`, v); } catch { /* */ } },
};
const sortDeck = (entries, sort = DECK_VIEW.sort) => [...entries].sort(sorter(`${sort},print`, [], DECK_KEYS));
// -> [{title, n, entries}], the groups in the game's order, empty ones left out; one without a title for no groups
function groupDeck(entries, group = DECK_VIEW.group, sort = DECK_VIEW.sort) {
  const types = ["Unit", "Spell", "Gear"], names = ["Units", "Spells", "Gear"], doms = (c) => c.domains || [];
  const of = {
    type: ([c]) => { const i = Math.max(0, types.indexOf(c.type)); return [i, names[i]]; },
    energy: ([c]) => { const e = Math.min(7, c.energy ?? 0); return [e, `Energy ${e === 7 ? "7+" : e}`]; },
    domain: ([c]) => [domainKey(c), doms(c).map((d) => d[0].toUpperCase() + d.slice(1)).join(" + ") || "Colorless"],
  }[group] || (() => [0, ""]);
  const by = new Map();
  for (const e of sortDeck(entries, sort)) { const [k, title] = of(e); if (!by.has(title)) by.set(title, { k, title, n: 0, entries: [] }); const g = by.get(title); g.n += e[1]; g.entries.push(e); }
  return [...by.values()].sort((a, b) => cmp(a.k, b.k));
}

// the cards of a list you have fewer copies of than it needs, any printing counting
function missing(list) {
  const d = readDeck(list), need = new Map();
  for (const c of [d.legend, d.champion, ...d.main, ...d.battlefields, ...d.runes, ...(d.side || [])].filter(Boolean)) need.set(c, (need.get(c) || 0) + 1);
  const out = [];
  for (const [card, n] of need) {
    if (card.custom) continue; // nobody sells those
    const have = card.printings.reduce((s, p) => s + COLL.n(p.id), 0);
    if (have < n) out.push({ card, need: n, have });
  }
  return out;
}
const scoreOf = (side) => side ? (side.conquer || 0) + (side.hold || 0) + (side.extra || 0) : 0;

// ---------- a game being played (Play page): one record, game/current ----------
// {deck, deckver, oppLegend, oppName, event, first, target, bo, game, series: [match ids], sid (series id, the
//  matches' series), wins: {me, opp},
//  turn, me: {conquer, hold, extra}, opp: {…}, log: [{turn, who, kind, delta}], started}
const GAME = {
  start(o) {
    const z = () => ({ conquer: 0, hold: 0, extra: 0 });
    return { deck: o.deck, deckver: o.deckver ?? LIB.deck(o.deck)?.version ?? null, oppLegend: o.oppLegend || null, oppName: o.oppName || "",
      event: o.event || "", first: o.first ?? null, target: o.target || 8, bo: o.bo || 1, game: o.game || 1, series: o.series || [],
      sid: o.sid || ((o.bo || 1) > 1 ? STORE.uid() : null),
      wins: o.wins || { me: 0, opp: 0 }, turn: 1, me: z(), opp: z(), log: [], started: new Date().toISOString() };
  },
  total: (g, who) => scoreOf(g[who]),
  // +1 (or −1) of a kind for one side; never below 0
  point(g, who, kind, delta = 1) {
    if (delta < 0 && !g[who][kind]) return g;
    return { ...g, [who]: { ...g[who], [kind]: g[who][kind] + delta }, log: [...g.log, { turn: g.turn, who, kind, delta }] };
  },
  undo(g) {
    const last = g.log.at(-1);
    if (!last) return g;
    if (last.kind === "turn") return { ...g, turn: Math.max(1, g.turn - 1), log: g.log.slice(0, -1) };
    return { ...g, [last.who]: { ...g[last.who], [last.kind]: g[last.who][last.kind] - last.delta }, log: g.log.slice(0, -1) };
  },
  nextTurn: (g) => ({ ...g, turn: g.turn + 1, log: [...g.log, { turn: g.turn, kind: "turn" }] }),
  // the points in the order they were made, each with the score after it: [{turn, who, kind, delta, me, opp}]
  history(g) {
    const n = { me: 0, opp: 0 };
    return (g.log || []).filter((l) => l.who in n).map((l) => { n[l.who] += l.delta; return { ...l, ...n }; });
  },
  // whose turn it is, if who went first is known: turns alternate, the first player has the odd ones
  mine: (g) => (g.first == null ? null : (g.turn % 2 === 1) === g.first),
  winner: (g) => (GAME.total(g, "me") >= g.target ? "me" : GAME.total(g, "opp") >= g.target ? "opp" : null),
  // the match record for this game
  toMatch(g, result, extra = {}) {
    return { deck: g.deck, deckver: g.deckver, date: new Date().toISOString(), source: "app", result, first: g.first,
      me: g.me, opp: g.opp, log: g.log.filter((l) => l.kind !== "turn"), turns: g.turn, oppLegend: g.oppLegend, oppName: g.oppName,
      event: g.event, game: g.bo > 1 ? g.game : null, ...(g.sid ? { series: g.sid } : {}), tags: [], notes: "", ...extra };
  },
  // after a game of a best of 3: the next one (the loser goes first) or null when the series is decided
  next(g, result, matchId) {
    const wins = { me: g.wins.me + (result === "win"), opp: g.wins.opp + (result === "loss") };
    const need = Math.ceil(g.bo / 2);
    if (g.bo === 1 || wins.me >= need || wins.opp >= need || g.game >= g.bo) return null;
    return GAME.start({ ...g, game: g.game + 1, series: [...g.series, matchId], wins, first: result === "draw" ? g.first : result === "loss" });
  },
};
