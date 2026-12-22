// Decks, versions and matches in the store: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const ctx = vm.createContext({ console });
ctx.window = ctx;
for (const f of ["web/settings.js", "web/cards.js", "web/query.js", "web/store.js", "web/deck.js", "web/collection.js", "web/library.js"]) vm.runInContext(readFileSync(new URL(f, root), "utf8"), ctx, { filename: f });
const G = (n) => vm.runInContext(n, ctx);
const LIB = G("LIB"), record = G("record"), recordBy = G("recordBy"), diffLists = G("diffLists"), missing = G("missing"), COLL = G("COLL");
const plain = (x) => JSON.parse(JSON.stringify(x));

const base = "Legend:\n1 Jinx, Loose Cannon\nChampion:\n1 Jinx, Demolitionist\nMainDeck:\n2 Jinx, Demolitionist\n3 Blazing Scorcher\nRunes:\n6 Fury Rune\n6 Chaos Rune";

test("a deck and its versions", () => {
  const a = LIB.save(null, base);
  assert.ok(a.created);
  const d = LIB.deck(a.deck);
  assert.equal(d.name, "Jinx, Loose Cannon");
  assert.equal(d.status, "active");
  assert.equal(d.legend, "OGN-251");
  const v1 = LIB.version(d.version);
  assert.equal(v1.n, 1);
  assert.match(v1.code, /^[A-Z2-7]+$/);
  assert.equal(v1.ids.split(" ").length, 1 + 1 + 2 + 3 + 12);
  // the same list: no new version, but the fields change
  const same = LIB.save(a.deck, base, { name: "Jinx aggro" });
  assert.equal(same.created, false);
  assert.equal(LIB.deck(a.deck).name, "Jinx aggro");
  // a changed list: version 2
  const b = LIB.save(a.deck, base.replace("3 Blazing Scorcher", "2 Blazing Scorcher\n1 Get Excited!"));
  assert.ok(b.created);
  assert.deepEqual(plain(LIB.versions(a.deck).map((v) => v.n)), [1, 2]);
  assert.deepEqual(plain(diffLists(v1.list, LIB.version(b.version).list)), [{ name: "Get Excited!", delta: 1 }, { name: "Blazing Scorcher", delta: -1 }]);
  LIB.setDeck(a.deck, { status: "pinned" });
  assert.equal(LIB.deck(a.deck).status, "pinned");
  assert.equal(LIB.deck(a.deck).name, "Jinx aggro");
  LIB.removeDeck(a.deck);
  assert.equal(LIB.deck(a.deck), null);
  assert.deepEqual(plain(LIB.versions(a.deck)), []);
});

test("matches and records", () => {
  const { deck, version } = LIB.save(null, base);
  const m1 = LIB.saveMatch(null, { deck, deckver: version, result: "win", first: true, oppLegend: "OGN-249", date: "2026-11-01T10:00:00Z" });
  LIB.saveMatch(null, { deck, deckver: version, result: "loss", first: false, oppLegend: "OGN-249", date: "2026-11-02T10:00:00Z" });
  LIB.saveMatch(null, { deck, deckver: version, result: "draw", first: true, oppLegend: "OGN-251", date: "2026-11-03T10:00:00Z" });
  const ms = LIB.matches(deck);
  assert.equal(ms[0].result, "draw"); // newest first
  const r = plain(record(ms));
  assert.deepEqual([r.win, r.loss, r.draw, r.n], [1, 1, 1, 3]);
  assert.equal(r.pct, 0.5);
  assert.deepEqual(plain(recordBy(ms, (m) => m.oppLegend)).map((x) => [x.key, x.n]), [["OGN-249", 2], ["OGN-251", 1]]);
  LIB.saveMatch(m1, { notes: "they flooded" });
  assert.equal(G("STORE").get("match", m1).notes, "they flooded");
  assert.equal(G("STORE").get("match", m1).result, "win"); // the rest kept
});

test("cardIdOf: a legend from the table as any printing", () => {
  const cardIdOf = G("cardIdOf");
  assert.equal(cardIdOf("OGN-251"), "OGN-251");
  assert.equal(cardIdOf("ogn-030a"), "OGN-030");
  assert.equal(cardIdOf(null), null);
  assert.equal(cardIdOf("XYZ-1"), "XYZ-1");
});

test("missing cards against the collection, any printing counting", () => {
  COLL.set("OGN-030a", 2); // two Jinx, Demolitionist in the alt art
  COLL.set("OGN-007", 6);
  const m = Object.fromEntries(missing(base).map((x) => [x.card.name, [x.need, x.have]]));
  assert.deepEqual(m["Jinx, Demolitionist"], [3, 2]);
  assert.equal(m["Fury Rune"], undefined);
  assert.deepEqual(m["Chaos Rune"], [6, 0]);
});

test("a game: points by kind, undo, turns, winner, best of 3", () => {
  const GAME = G("GAME");
  const { deck } = LIB.save(null, base);
  let g = GAME.start({ deck, first: true, target: 3, bo: 3 });
  assert.equal(GAME.mine(g), true);
  g = GAME.point(g, "me", "conquer");
  g = GAME.point(g, "opp", "hold");
  g = GAME.nextTurn(g);
  assert.equal(GAME.mine(g), false);
  g = GAME.point(g, "me", "hold");
  g = GAME.point(g, "opp", "extra", -1); // nothing to take away
  assert.equal(GAME.total(g, "me"), 2);
  g = GAME.point(g, "me", "extra");
  assert.equal(GAME.winner(g), "me");
  assert.deepEqual(plain(GAME.history(g)).map((p) => [p.turn, p.who, p.kind, p.me, p.opp]), [[1, "me", "conquer", 1, 0], [1, "opp", "hold", 1, 1], [2, "me", "hold", 2, 1], [2, "me", "extra", 3, 1]]);
  g = GAME.undo(g);
  assert.equal(GAME.winner(g), null);
  g = GAME.undo(g); g = GAME.undo(g); // the hold, then the turn
  assert.equal(g.turn, 1);
  assert.deepEqual(plain(g.me), { conquer: 1, hold: 0, extra: 0 });
  const m = plain(GAME.toMatch(g, "loss"));
  assert.equal(m.deck, deck);
  assert.equal(m.game, 1);
  assert.deepEqual(m.log.map((l) => l.kind), ["conquer", "hold"]);
  // lost game 1: game 2, I go first; won game 2 and 3: done
  const g2 = GAME.next(g, "loss", "m1");
  assert.equal(g2.game, 2);
  assert.equal(g2.first, true);
  assert.deepEqual(plain(g2.wins), { me: 0, opp: 1 });
  assert.equal(GAME.total(g2, "me"), 0);
  const g3 = GAME.next(g2, "win", "m2");
  assert.equal(g3.game, 3);
  assert.equal(g3.first, false);
  assert.equal(GAME.next(g3, "win", "m3"), null);
  assert.equal(GAME.next(GAME.start({ deck, bo: 1 }), "win", "x"), null);
});

test("printings: alt art copies survive a list, a deck code and a version", () => {
  const readDeck = G("readDeck"), deckText = G("deckText"), encodeDeckCode = G("encodeDeckCode");
  const list = "Legend:\n1 Jinx, Loose Cannon (OGN-301)\nChampion:\n1 Jinx, Demolitionist\nMainDeck:\n2 Jinx, Demolitionist\n3 Blazing Scorcher\nRunes:\n4 Fury Rune\n2 Fury Rune (OGN-007a)\n6 Chaos Rune";
  const d = readDeck(list);
  assert.deepEqual(plain(d.arts), { "OGN-251": { "OGN-301": 1 }, "OGN-007": { "OGN-007a": 2 } });
  assert.equal(d.runes.length, 12);
  const text = deckText(d);
  assert.match(text, /^1 Jinx, Loose Cannon \(OGN-301\)$/m);
  assert.match(text, /^4 Fury Rune\n2 Fury Rune \(OGN-007a\)$/m);
  assert.deepEqual(plain(readDeck(text).arts), plain(d.arts));
  // through a Piltover deck code and back
  const back = readDeck(encodeDeckCode(d));
  assert.deepEqual(plain(back.arts), plain(d.arts));
  const lines = (t) => t.split("\n").sort();
  assert.deepEqual(lines(deckText(back)), lines(text));
  // a version keeps the printing of each copy
  const v = LIB.version(LIB.deck(LIB.save(null, list).deck).version);
  const ids = v.ids.split(" ");
  assert.equal(ids[0], "OGN-301");
  assert.equal(ids.filter((x) => x === "OGN-007a").length, 2);
  assert.ok(diffLists(base, list).length === 0, "the same cards by name");
});

test("a banned card is named as banned", () => {
  const readDeck = G("readDeck"), CARDS = G("CARDS");
  const b = CARDS.find((c) => c.banned && c.type !== "Legend" && c.domains.every((x) => ["Fury", "Chaos"].includes(x)));
  const d = readDeck(`${base}\n1 ${b.name}`.replace("Runes:", `MainDeck:\n1 ${b.name}\nRunes:`));
  assert.ok(d.problems.includes(`${b.name} is banned`), d.problems.join("; "));
});

test("diffDecks: copies by card, and a changed art with no change in count", () => {
  const diffDecks = G("diffDecks");
  const a = "Legend:\n1 Jinx, Loose Cannon\nChampion:\n1 Jinx, Demolitionist\nMainDeck:\n2 Jinx, Demolitionist\n3 Blazing Scorcher\nRunes:\n6 Fury Rune\n6 Chaos Rune";
  const b = "Legend:\n1 Jinx, Loose Cannon\nChampion:\n1 Jinx, Demolitionist\nMainDeck:\n2 Jinx, Demolitionist\n1 Blazing Scorcher\n2 Get Excited!\nRunes:\n4 Fury Rune\n2 Fury Rune (OGN-007a)\n6 Chaos Rune";
  const d = plain(diffDecks(a, b)).map((x) => [x.card.name, x.before, x.after, x.to]);
  assert.deepEqual(d, [["Get Excited!", 0, 2, { "OGN-008": 2 }], ["Blazing Scorcher", 3, 1, {}], ["Fury Rune", 6, 6, { "OGN-007a": 2 }]]);
  assert.deepEqual(plain(diffDecks(a, a)), []);
});

test("seriesOf: a best of 3 is one match, by series id or by game numbers", () => {
  const seriesOf = G("seriesOf");
  const at = (h) => new Date(Date.UTC(2026, 10, 1, h)).toISOString();
  const ms = [
    { id: "a", deck: "d", oppLegend: "OGN-251", game: 1, result: "loss", date: at(10) },
    { id: "b", deck: "d", oppLegend: "OGN-251", game: 2, result: "win", date: at(11) },
    { id: "c", deck: "d", oppLegend: "OGN-251", game: 3, result: "win", date: at(12) },
    { id: "x", deck: "d", oppLegend: "OGN-251", result: "loss", date: at(13) }, // a best of 1
    { id: "p", deck: "d", oppLegend: "OGN-001", series: "s1", game: 1, result: "loss", date: at(14) },
    { id: "q", deck: "d", oppLegend: "OGN-001", series: "s1", game: 2, result: "loss", date: at(15) },
    { id: "z", deck: "d", oppLegend: "OGN-251", game: 2, result: "win", date: at(20) }, // too late for the first series
  ];
  const u = plain(seriesOf(ms));
  assert.deepEqual(u.map((x) => [x.id, x.series ? x.games.map((g) => g.id).join("") : "", x.result]),
    [["z", "", "win"], ["s:p", "pq", "loss"], ["x", "", "loss"], ["s:a", "abc", "win"]]);
  assert.deepEqual(u[3].wins, { me: 2, opp: 1 });
  const r = record(seriesOf(ms));
  assert.deepEqual([r.win, r.loss], [2, 2]);
});

test("the event is the pairing's: changed on one game of a best of 3, it changes on all", () => {
  const at = (h) => new Date(Date.UTC(2026, 11, 1, h)).toISOString();
  const a = LIB.saveMatch(null, { deck: "ev", oppLegend: "OGN-251", series: "sev", game: 1, result: "win", event: "Nexus Night", date: at(10) });
  const b = LIB.saveMatch(null, { deck: "ev", oppLegend: "OGN-251", series: "sev", game: 2, result: "win", event: "Nexus Night", date: at(11) });
  const c = LIB.saveMatch(null, { deck: "ev", oppLegend: "OGN-251", game: 1, result: "loss", event: "Nexus Night", date: at(12) }); // a lone game after
  const lone = LIB.saveMatch(null, { deck: "ev", oppLegend: "OGN-001", result: "loss", event: "Nexus Night", date: at(15) });
  assert.deepEqual(plain(LIB.pairing(b).map((m) => m.id)), [a, b]);
  assert.deepEqual(plain(LIB.pairing(lone).map((m) => m.id)), [lone]);
  LIB.saveMatch(b, { event: "Regional" });
  const ev = (id) => LIB.matches("ev").find((m) => m.id === id).event;
  assert.deepEqual([ev(a), ev(b), ev(c), ev(lone)], ["Regional", "Regional", "Nexus Night", "Nexus Night"]);
  assert.equal(G("seriesOf")(LIB.matches("ev")).find((u) => u.series).event, "Regional");
});

test("a best of 3 from the Play page: every game carries the series id", () => {
  const GAME = G("GAME");
  const g1 = GAME.start({ deck: "d", bo: 3 }), m1 = GAME.toMatch(g1, "loss");
  const g2 = GAME.next(g1, "loss", "m1"), m2 = GAME.toMatch(g2, "win");
  assert.ok(m1.series && m1.series === m2.series);
  assert.equal(GAME.toMatch(GAME.start({ deck: "d" }), "win").series, undefined);
});

test("what can't be read as a deck says so and isn't half a deck", () => {
  const readDeck = G("readDeck");
  const bad = readDeck("ABCDEFGHIJKLMNOP"); // looks like a code
  assert.equal(bad.main.length, 0);
  assert.equal(bad.unread.length, 1);
  const r = readDeck(`${base}\n2 No Such Card`);
  assert.deepEqual(plain(r.unread), ['unknown card: "2 No Such Card"']);
  assert.ok(r.problems.includes(r.unread[0]));
  assert.deepEqual(plain(readDeck(base).unread), []);
});

test("a deck shows a card in the language picked for it, else the one you have it in", () => {
  const deckLang = G("deckLang");
  assert.equal(deckLang({}, "OGN-012"), "en");
  COLL.add("OGN-012", 1, "zh");
  assert.equal(deckLang({}, "OGN-012"), "zh");
  assert.equal(deckLang({ artLang: { "OGN-012": "en" } }, "OGN-012"), "en"); // English picked stays English
  COLL.set("OGN-012", 0);
});
