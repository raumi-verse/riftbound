"use strict";
// A deck being built: store records ("draft", deck id or "new-…") {legend, champion, cards: {card id: n},
// arts: {card id: {printing id: n}} (the copies in another printing than the card's own), artLang: {card id: language}
// (the pictures' language, the deck's alone: lists and codes don't hold it), name, notes, from},
// synced so the build goes on on another device. cards holds everything but the legend: the main deck (the chosen
// champion's copies too), battlefields and runes; side and sideArts are the same for the sideboard, maybe and maybeArts
// for the cards only considered (the deck keeps them from version to version, no list has them); champion says which
// card is the chosen champion; notes are for the version it becomes. from: the deck version it started from. Saving
// makes a deck version (LIB.save). No DOM (test/ runs it in node).
// Needs query.js, store.js, deck.js and library.js first.
// The functions on copies take a zone: "main" (cards, arts: the default), "side" (side, sideArts) or "maybe".

const ZONES = { main: ["cards", "arts"], side: ["side", "sideArts"], maybe: ["maybe", "maybeArts"] };
const RUNE_OF = new Map(CARDS.filter((c) => c.type === "Rune" && c.supertype === "Basic").map((c) => [c.domains[0], c]));
const DRAFT = {
  get: (id) => STORE.get("draft", id),
  all: () => STORE.all("draft").map(({ id, data }) => ({ id, ...data })),
  put: (id, d) => STORE.put("draft", id, d),
  drop: (id) => STORE.del("draft", id),

  // a new deck for a legend: its two domains' runes, 6 and 6
  fresh(legendId) {
    const l = CARD_BY_ID.get(legendId), cards = {}, doms = l?.domains || [];
    doms.forEach((d) => { const r = RUNE_OF.get(d); if (r) cards[r.id] = (cards[r.id] || 0) + (doms.length === 1 ? 12 : 6); });
    return { legend: legendId, champion: null, cards, arts: {}, side: {}, sideArts: {}, maybe: {}, maybeArts: {}, name: "", notes: "", from: null };
  },
  // a deck's current version, to change
  ofDeck(deckId) {
    const deck = LIB.deck(deckId), v = deck && LIB.version(deck.version), r = v ? readDeck(v.list) : null;
    const kept = { maybe: deck?.maybe || {}, maybeArts: deck?.maybeArts || {}, name: deck?.name || "", notes: "", from: v?.id || null };
    if (!r?.legend) return { ...DRAFT.fresh(deck?.legend), ...kept };
    const cards = {};
    for (const c of [r.champion, ...r.main, ...r.battlefields, ...r.runes].filter(Boolean)) cards[c.id] = (cards[c.id] || 0) + 1;
    const side = {};
    for (const c of r.side) side[c.id] = (side[c.id] || 0) + 1;
    const { [r.legend.id]: legendArt, ...arts } = r.arts;
    return { legend: r.legend.id, legendArt: legendArt ? Object.keys(legendArt)[0] : null, champion: r.champion?.id || null, cards, arts, side, sideArts: r.sideArts, artLang: deck.artLang || {}, ...kept };
  },

  // a draft from before drafts had a sideboard, or cards considered: its deck version's, its deck's
  withZones(d) {
    if (!d || (d.side && d.maybe)) return d;
    const v = d.from && LIB.version(d.from), deck = v && LIB.deck(v.deck), out = { ...d };
    if (!d.side) {
      const r = v ? readDeck(v.list) : null;
      Object.assign(out, { side: {}, sideArts: r?.sideArts || {} });
      for (const c of r?.side || []) out.side[c.id] = (out.side[c.id] || 0) + 1;
    }
    if (!d.maybe) Object.assign(out, { maybe: deck?.maybe || {}, maybeArts: deck?.maybeArts || {} });
    return out;
  },

  n: (d, id, zone = "main") => d[ZONES[zone][0]]?.[id] || 0,
  // how many more copies of a card go in: 3 of a name (main deck and sideboard together), 1 of each battlefield, 12
  // runes; a sideboard holds main deck cards only. How big a part of the deck may be doesn't count here: while building
  // the main deck, the battlefields and the sideboard can all be too many, to cut later (checkDeck says so).
  room(d, card, zone = "main") {
    if (card.type === "Legend" || (zone !== "main" && card.type === "Rune")) return 0;
    if (card.type === "Rune") return 12 - DRAFT.counts(d).runes;
    if (card.type === "Battlefield") return zone === "side" ? 0 : 1 - DRAFT.n(d, card.id, zone);
    if (zone === "maybe") return 3 - DRAFT.n(d, card.id, zone);
    return zone === "side" && !sideable(card) ? 0 : 3 - DRAFT.n(d, card.id) - DRAFT.n(d, card.id, "side");
  },
  // one more (or less) of a card; -> the draft changed, or the same one if the rules don't let it in. The first
  // champion unit of the legend's champion becomes the chosen champion.
  add(d, card, delta, zone = "main") {
    const n = DRAFT.n(d, card.id, zone), [CARDS_IN, ARTS_IN] = ZONES[zone];
    if (delta > 0 && DRAFT.room(d, card, zone) < delta) return d;
    if (delta < 0 && n + delta < 0) return d;
    const cards = { ...d[CARDS_IN], [card.id]: n + delta };
    if (!cards[card.id]) delete cards[card.id];
    // fewer copies: the card's own printing goes first, then the other printings, last named first
    let arts = d[ARTS_IN] || {};
    const mine = { ...(arts[card.id] || {}) };
    for (let over = DRAFT.altN(d, card.id, zone) - (cards[card.id] || 0); over > 0;) {
      const p = Object.keys(mine).pop(), cut = Math.min(over, mine[p]);
      mine[p] -= cut; over -= cut;
      if (!mine[p]) delete mine[p];
    }
    arts = { ...arts, [card.id]: mine };
    if (!Object.keys(mine).length) delete arts[card.id];
    if (zone !== "main") return { ...d, [CARDS_IN]: cards, [ARTS_IN]: arts };
    let champion = d.champion;
    if (champion && !cards[champion]) champion = null;
    if (!champion) champion = Object.keys(cards).find((id) => DRAFT.canChampion(d, CARD_BY_ID.get(id))) || null;
    return { ...d, cards, arts, champion };
  },
  // n copies from one zone to another, each in the printing it has; -> the draft changed as far as the rules let it
  move(d, card, from, to, n = 1) {
    for (; n > 0; n--) {
      // the copy add takes away: one of the card's own printing, else the last named other one
      const print = DRAFT.artN(d, card.id, card.id, from) > 0 ? null : Object.keys(d[ZONES[from][1]]?.[card.id] || {}).pop();
      const less = DRAFT.add(d, card, -1, from), next = less === d ? d : DRAFT.add(less, card, 1, to);
      if (next === less) return d;
      d = print ? DRAFT.moveArt(next, card.id, print, 1, to) : next;
    }
    return d;
  },
  // copies in other printings than the card's own
  altN: (d, id, zone = "main") => Object.values(d[ZONES[zone][1]]?.[id] || {}).reduce((s, n) => s + n, 0),
  artN: (d, id, print, zone = "main") => (print === id ? DRAFT.n(d, id, zone) - DRAFT.altN(d, id, zone) : d[ZONES[zone][1]]?.[id]?.[print] || 0),
  // one copy into (delta 1) or out of (-1) a printing, from or to the card's own printing; -> the same draft if it can't
  moveArt(d, id, print, delta, zone = "main") {
    const c = CARD_BY_ID.get(id), key = ZONES[zone][1];
    if (!c || print === id || !c.printings.some((p) => p.id === print)) return d;
    const have = DRAFT.artN(d, id, print, zone);
    if (delta > 0 && DRAFT.artN(d, id, id, zone) < delta) return d;
    if (delta < 0 && have + delta < 0) return d;
    const mine = { ...(d[key]?.[id] || {}), [print]: have + delta };
    if (!mine[print]) delete mine[print];
    const arts = { ...(d[key] || {}), [id]: mine };
    if (!Object.keys(mine).length) delete arts[id];
    return { ...d, [key]: arts };
  },
  // the language of a card's pictures in the deck
  setLang: (d, cardId, lang) => ({ ...d, artLang: { ...(d.artLang || {}), [cardId]: lang } }),
  // the printings worth choosing between: the card's own, then one of each other picture
  artPrints(card) {
    const own = card.printings.find((p) => p.id === card.id) || card.printings[0], seen = new Set([own?.img]);
    return [own, ...card.printings.filter((p) => p.img && !seen.has(p.img) && seen.add(p.img))].filter(Boolean);
  },
  canChampion: (d, c) => !!c && c.supertype === "Champion" && c.type !== "Legend" && c.champion === CARD_BY_ID.get(d.legend)?.champion,
  choose: (d, id) => (DRAFT.canChampion(d, CARD_BY_ID.get(id)) && d.cards[id] ? { ...d, champion: id } : d),

  // the draft as readDeck's deck: {legend, champion, main, battlefields, runes, side}
  deck(d) {
    const arts = { ...(d.arts || {}) };
    if (d.legendArt) arts[d.legend] = { [d.legendArt]: 1 };
    const out = { legend: CARD_BY_ID.get(d.legend) || null, champion: null, main: [], battlefields: [], runes: [], side: [], arts, sideArts: d.sideArts || {}, problems: [] };
    for (const [id, n] of Object.entries(d.cards)) {
      const c = CARD_BY_ID.get(id);
      if (!c) continue;
      for (let i = 0; i < n; i++) {
        if (c.type === "Rune") out.runes.push(c);
        else if (c.type === "Battlefield") out.battlefields.push(c);
        else if (id === d.champion && !out.champion) out.champion = c;
        else out.main.push(c);
      }
    }
    for (const [id, n] of Object.entries(d.side || {})) { const c = CARD_BY_ID.get(id); if (c) out.side.push(...Array(n).fill(c)); }
    return out;
  },
  text: (d) => deckText(DRAFT.deck(d)),
  // the deck as the rules see it: readDeck of its text, problems and all
  check: (d) => readDeck(DRAFT.text(d)),
  // main deck (the champion too), signatures, battlefields, runes, sideboard
  counts(d) {
    const k = DRAFT.deck(d), main = k.champion ? [k.champion, ...k.main] : k.main;
    return { main: main.length, signatures: main.filter((c) => c.supertype === "Signature").length, battlefields: k.battlefields.length, runes: k.runes.length, side: k.side.length };
  },
  // main deck cards by energy, 0 … 7+
  curve(d) {
    const k = DRAFT.deck(d), bars = Array(8).fill(0);
    for (const c of k.champion ? [k.champion, ...k.main] : k.main) bars[Math.min(7, c.energy ?? 0)]++;
    return bars;
  },
  // the legend's runes, to split between its domains: [[rune card, n]]
  runes: (d) => (CARD_BY_ID.get(d.legend)?.domains || []).map((dom) => RUNE_OF.get(dom)).filter(Boolean).map((r) => [r, DRAFT.n(d, r.id)]),
  // move one rune from one domain to the other
  shiftRune(d, toId) {
    const other = DRAFT.runes(d).find(([r, n]) => r.id !== toId && n > 0);
    if (!other) return d;
    return DRAFT.add(DRAFT.add(d, other[0], -1), CARD_BY_ID.get(toId), 1);
  },
  // what it changes in the version it started from (diffDecks); null for a new deck
  changes(d) { const v = d.from && LIB.version(d.from); return v ? diffDecks(v.list, DRAFT.text(d)) : null; },
  // search terms for what the deck may play
  query: (d) => { const l = CARD_BY_ID.get(d.legend); return l ? `for:"${l.name.toLowerCase()}" -t:legend` : ""; },
  // as a deck version: a new deck (with a name) or the deck's next version, with the note; the cards considered go to
  // the deck. -> deck id
  save(id, d) {
    const text = DRAFT.text(d);
    const deckId = id.startsWith("new-") ? null : id;
    const r = LIB.save(deckId, text, { ...(deckId ? {} : { name: d.name || CARD_BY_ID.get(d.legend)?.champion || "New deck" }), artLang: d.artLang || {}, ...(d.maybe ? { maybe: d.maybe, maybeArts: d.maybeArts || {} } : {}) }, d.notes);
    DRAFT.drop(id);
    return r.deck;
  },
};
