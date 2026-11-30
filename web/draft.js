"use strict";
// A deck being built: store records ("draft", deck id or "new-…") {legend, champion, cards: {card id: n}, name, from},
// synced so the build goes on on another device. cards holds everything but the legend: the main deck (the chosen
// champion's copies too), battlefields and runes; champion says which card is the chosen champion. from: the deck
// version it started from. Saving makes a deck version (LIB.save). No DOM (test/ runs it in node).
// Needs query.js, store.js, deck.js and library.js first.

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
    return { legend: legendId, champion: null, cards, name: "", from: null };
  },
  // a deck's current version, to change
  ofDeck(deckId) {
    const deck = LIB.deck(deckId), v = deck && LIB.version(deck.version), r = v ? readDeck(v.list) : null;
    if (!r?.legend) return { ...DRAFT.fresh(deck?.legend), name: deck?.name || "", from: v?.id || null };
    const cards = {};
    for (const c of [r.champion, ...r.main, ...r.battlefields, ...r.runes].filter(Boolean)) cards[c.id] = (cards[c.id] || 0) + 1;
    return { legend: r.legend.id, champion: r.champion?.id || null, cards, name: deck.name, from: v.id };
  },

  n: (d, id) => d.cards[id] || 0,
  // how many more of a card the rules let in: 3 of a name, 1 of each battlefield and 3 in all, 12 runes
  room(d, card) {
    const of = (t) => Object.entries(d.cards).filter(([id]) => CARD_BY_ID.get(id)?.type === t).reduce((s, [, n]) => s + n, 0);
    if (card.type === "Legend") return 0;
    if (card.type === "Rune") return 12 - of("Rune");
    if (card.type === "Battlefield") return Math.min(1 - DRAFT.n(d, card.id), 3 - of("Battlefield"));
    return 3 - DRAFT.n(d, card.id);
  },
  // one more (or less) of a card; -> the draft changed, or the same one if the rules don't let it in. The first
  // champion unit of the legend's champion becomes the chosen champion.
  add(d, card, delta) {
    const n = DRAFT.n(d, card.id);
    if (delta > 0 && DRAFT.room(d, card) < delta) return d;
    if (delta < 0 && n + delta < 0) return d;
    const cards = { ...d.cards, [card.id]: n + delta };
    if (!cards[card.id]) delete cards[card.id];
    let champion = d.champion;
    if (champion && !cards[champion]) champion = null;
    if (!champion) champion = Object.keys(cards).find((id) => DRAFT.canChampion(d, CARD_BY_ID.get(id))) || null;
    return { ...d, cards, champion };
  },
  canChampion: (d, c) => !!c && c.supertype === "Champion" && c.type !== "Legend" && c.champion === CARD_BY_ID.get(d.legend)?.champion,
  choose: (d, id) => (DRAFT.canChampion(d, CARD_BY_ID.get(id)) && d.cards[id] ? { ...d, champion: id } : d),

  // the draft as readDeck's deck: {legend, champion, main, battlefields, runes, side}
  deck(d) {
    const out = { legend: CARD_BY_ID.get(d.legend) || null, champion: null, main: [], battlefields: [], runes: [], side: [], problems: [] };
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
    return out;
  },
  text: (d) => deckText(DRAFT.deck(d)),
  // the deck as the rules see it: readDeck of its text, problems and all
  check: (d) => readDeck(DRAFT.text(d)),
  // main deck (the champion too), signatures, battlefields, runes
  counts(d) {
    const k = DRAFT.deck(d), main = k.champion ? [k.champion, ...k.main] : k.main;
    return { main: main.length, signatures: main.filter((c) => c.supertype === "Signature").length, battlefields: k.battlefields.length, runes: k.runes.length };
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
  // search terms for what the deck may play
  query: (d) => { const l = CARD_BY_ID.get(d.legend); return l ? `for:"${l.name.toLowerCase()}" -t:legend` : ""; },
  // as a deck version: a new deck (with a name) or the deck's next version. -> deck id
  save(id, d) {
    const text = DRAFT.text(d);
    const deckId = id.startsWith("new-") ? null : id;
    const r = LIB.save(deckId, text, deckId ? {} : { name: d.name || CARD_BY_ID.get(d.legend)?.champion || "New deck" });
    DRAFT.drop(id);
    return r.deck;
  },
};
