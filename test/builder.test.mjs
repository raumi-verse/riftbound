// Building a deck: drafts, the rules' caps, the chosen champion, runes, saving: node --test test/
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const ctx = vm.createContext({ console });
ctx.window = ctx;
for (const f of ["web/settings.js", "web/cards.js", "web/query.js", "web/store.js", "web/deck.js", "web/collection.js", "web/library.js", "web/draft.js"]) vm.runInContext(readFileSync(new URL(f, root), "utf8"), ctx, { filename: f });
const G = (n) => vm.runInContext(n, ctx);
const [DRAFT, LIB, STORE, CARDS, run] = ["DRAFT", "LIB", "STORE", "CARDS", "run"].map(G);
const named = (n) => CARDS.find((c) => c.name === n);
const plain = (x) => JSON.parse(JSON.stringify(x));
const jinx = named("Jinx, Loose Cannon");

beforeEach(() => STORE.wipe());

test("a new draft: the legend's runes, 6 and 6", () => {
  const d = DRAFT.fresh(jinx.id);
  assert.deepEqual(plain(DRAFT.runes(d).map(([r, n]) => [r.name, n])), [["Fury Rune", 6], ["Chaos Rune", 6]]);
  assert.equal(DRAFT.counts(d).runes, 12);
  const moved = DRAFT.shiftRune(d, named("Fury Rune").id);
  assert.deepEqual(plain(DRAFT.runes(moved).map(([, n]) => n)), [7, 5]);
  assert.equal(DRAFT.add(d, named("Fury Rune"), 1), d, "never more than 12 runes");
});

test("caps: 3 of a name, 1 of a battlefield, no legends; the battlefields can be too many for now", () => {
  let d = DRAFT.fresh(jinx.id);
  const unit = named("Blazing Scorcher");
  for (let i = 0; i < 5; i++) d = DRAFT.add(d, unit, 1);
  assert.equal(DRAFT.n(d, unit.id), 3);
  const bfs = CARDS.filter((c) => c.type === "Battlefield" && !c.supertype).slice(0, 4);
  d = DRAFT.add(DRAFT.add(d, bfs[0], 1), bfs[0], 1);
  assert.equal(DRAFT.n(d, bfs[0].id), 1);
  for (const b of bfs.slice(1)) d = DRAFT.add(d, b, 1);
  assert.equal(DRAFT.counts(d).battlefields, 4);
  assert.ok(DRAFT.check(d).problems.includes("4 battlefields (needs 3)"));
  assert.equal(DRAFT.add(d, jinx, 1), d);
  assert.equal(DRAFT.add(d, unit, -4), d, "not below 0");
});

test("the first champion unit is the chosen champion, and the text reads back", () => {
  let d = DRAFT.fresh(jinx.id);
  const demo = named("Jinx, Demolitionist");
  d = DRAFT.add(DRAFT.add(d, named("Blazing Scorcher"), 1), demo, 1);
  d = DRAFT.add(d, demo, 1);
  assert.equal(d.champion, demo.id);
  const back = DRAFT.check(d);
  assert.equal(back.legend.id, jinx.id);
  assert.equal(back.champion.id, demo.id);
  assert.equal(back.main.length, 2, "the champion's second copy and the Scorcher");
  assert.equal(DRAFT.counts(d).main, 3);
  assert.ok(back.problems.some((p) => /needs at least 40/.test(p)));
  d = DRAFT.add(DRAFT.add(d, demo, -1), demo, -1);
  assert.equal(d.champion, null, "gone with its last copy");
});

test("a legal deck saves as a version, and comes back as a draft", () => {
  let d = DRAFT.fresh(jinx.id);
  const pool = run(`${DRAFT.query(d)} t:unit|spell|gear -st:signature`, "grid").sections.flatMap((s) => s.rows);
  assert.ok(pool.every((r) => r.type !== "Legend" && r.type !== "Rune"));
  d = DRAFT.add(d, named("Jinx, Demolitionist"), 1);
  for (const c of pool) { if (DRAFT.counts(d).main >= 40) break; while (DRAFT.room(d, c) > 0 && DRAFT.counts(d).main < 40) d = DRAFT.add(d, c, 1); }
  for (const b of run(`${DRAFT.query(d)} t:battlefield`, "grid").sections.flatMap((s) => s.rows).slice(0, 3)) d = DRAFT.add(d, b, 1);
  assert.deepEqual(plain(DRAFT.check(d).problems), []);
  assert.equal(DRAFT.curve(d).reduce((a, b) => a + b), 40);
  DRAFT.put("new-x", d);
  const id = DRAFT.save("new-x", { ...d, name: "Jinx test" });
  assert.ok(!DRAFT.get("new-x"));
  assert.equal(LIB.deck(id).name, "Jinx test");
  const again = DRAFT.ofDeck(id);
  assert.deepEqual(plain(again.cards), plain(d.cards));
  assert.equal(again.champion, d.champion);
  again.cards = { ...again.cards };
  const v = DRAFT.save(id, DRAFT.add(again, named("Fury Rune"), -1));
  assert.equal(v, id);
  assert.equal(LIB.versions(id).length, 2);
});

test("printings: copies move into an alt art and back, and save with it", () => {
  const rune = named("Fury Rune");
  let d = DRAFT.fresh(jinx.id);
  const alt = DRAFT.artPrints(rune).find((p) => p.id !== rune.id);
  assert.ok(alt && alt.img !== DRAFT.artPrints(rune)[0].img, "another picture");
  d = DRAFT.moveArt(DRAFT.moveArt(d, rune.id, alt.id, 1), rune.id, alt.id, 1);
  assert.equal(DRAFT.artN(d, rune.id, alt.id), 2);
  assert.equal(DRAFT.artN(d, rune.id, rune.id), 4);
  assert.match(DRAFT.text(d), new RegExp(`^2 Fury Rune \\(${alt.id}\\)$`, "m"));
  // fewer copies: the card's own printing goes first
  for (let i = 0; i < 5; i++) d = DRAFT.add(d, rune, -1);
  assert.equal(DRAFT.n(d, rune.id), 1);
  assert.equal(DRAFT.artN(d, rune.id, alt.id), 1);
  d = DRAFT.add(d, rune, 5);
  d = { ...d, legendArt: DRAFT.artPrints(jinx)[1]?.id || null };
  const deck = DRAFT.save("new-x", d), again = DRAFT.ofDeck(deck);
  assert.deepEqual(plain(again.arts), plain(d.arts));
  assert.equal(again.legendArt, d.legendArt);
});

test("a sideboard: main deck cards, 3 of a name with the main deck, arts of its own, saved and back", () => {
  let d = DRAFT.fresh(jinx.id);
  const demo = named("Jinx, Demolitionist"), alt = DRAFT.artPrints(demo)[1];
  d = DRAFT.add(DRAFT.add(d, demo, 2), demo, 1, "side");
  assert.equal(DRAFT.add(d, demo, 1), d, "a fourth, in the main deck");
  assert.equal(DRAFT.add(d, demo, 1, "side"), d, "a fourth, in the sideboard");
  assert.equal(DRAFT.add(d, named("Fury Rune"), 1, "side"), d, "no runes");
  d = DRAFT.moveArt(d, demo.id, alt.id, 1, "side");
  assert.equal(DRAFT.artN(d, demo.id, alt.id, "side"), 1);
  assert.equal(DRAFT.altN(d, demo.id), 0, "the main deck's copies keep theirs");
  for (const c of run(`${DRAFT.query(d)} t:spell -st:signature`, "grid").sections.flatMap((s) => s.rows).slice(0, 5)) for (let i = 0; i < 3; i++) d = DRAFT.add(d, c, 1, "side");
  assert.equal(DRAFT.counts(d).side, 16, "more than its 10, to cut later");
  assert.equal(DRAFT.counts(d).main, 2);
  assert.ok(DRAFT.check(d).problems.includes("sideboard has 16 cards (at most 10)"));
  const id = DRAFT.save("new-x", d), again = DRAFT.ofDeck(id);
  assert.deepEqual(plain(again.side), plain(d.side));
  assert.deepEqual(plain(again.sideArts), plain(d.sideArts));
  // a draft from before sideboards takes its deck version's, instead of saving without
  const { side, sideArts, ...old } = again;
  assert.deepEqual(plain(DRAFT.withZones(old).side), plain(d.side));
  const bad = DRAFT.check({ ...d, side: { ...d.side, [demo.id]: 2, [named("Fury Rune").id]: 1 } }).problems.join("\n");
  assert.match(bad, /sideboard has 18 cards/);
  assert.match(bad, /4 copies of Jinx, Demolitionist with the sideboard/);
  assert.match(bad, /Fury Rune can't be in a sideboard/);
});

test("cards considered: no part of the deck, kept with it from version to version", () => {
  let d = DRAFT.fresh(jinx.id);
  const unit = named("Blazing Scorcher"), field = CARDS.find((c) => c.type === "Battlefield" && !c.supertype);
  d = DRAFT.add(DRAFT.add(d, unit, 3), named("Jinx, Demolitionist"), 1);
  const list = DRAFT.text(d);
  d = DRAFT.add(DRAFT.add(d, unit, 3, "maybe"), field, 1, "maybe");
  assert.equal(DRAFT.n(d, unit.id, "maybe"), 3, "beside the 3 in the deck");
  assert.equal(DRAFT.add(d, unit, 1, "maybe"), d);
  assert.equal(DRAFT.add(d, named("Fury Rune"), 1, "maybe"), d, "no runes");
  assert.equal(DRAFT.text(d), list, "not in the list");
  const id = DRAFT.save("new-x", d);
  assert.deepEqual(plain(LIB.deck(id).maybe), { [unit.id]: 3, [field.id]: 1 });
  let next = DRAFT.ofDeck(id);
  assert.deepEqual(plain(next.maybe), plain(d.maybe));
  // only they changed: saved, but no new version
  next = DRAFT.add(next, field, -1, "maybe");
  DRAFT.save(id, next);
  assert.deepEqual(plain(LIB.deck(id).maybe), { [unit.id]: 3 });
  assert.equal(LIB.versions(id).length, 1);
  // a draft from before there were any takes its deck's
  const { maybe, maybeArts, ...old } = DRAFT.ofDeck(id);
  assert.deepEqual(plain(DRAFT.withZones(old).maybe), { [unit.id]: 3 });
});

test("moving copies between the main deck, the sideboard and the cards considered, each in its printing", () => {
  let d = DRAFT.fresh(jinx.id);
  const demo = named("Jinx, Demolitionist"), alt = DRAFT.artPrints(demo)[1], field = CARDS.find((c) => c.type === "Battlefield" && !c.supertype);
  d = DRAFT.moveArt(DRAFT.add(d, demo, 3), demo.id, alt.id, 1);
  const before = d;
  d = DRAFT.move(d, demo, "main", "side", 3);
  assert.deepEqual([DRAFT.n(d, demo.id), DRAFT.n(d, demo.id, "side"), DRAFT.artN(d, demo.id, alt.id, "side")], [0, 3, 1]);
  assert.equal(d.champion, null, "no champion in the sideboard");
  assert.equal(DRAFT.move(d, demo, "main", "side"), d, "none left to move");
  d = DRAFT.move(d, demo, "side", "main", 3);
  assert.deepEqual([plain(d.cards), plain(d.arts), d.champion], [plain(before.cards), plain(before.arts), demo.id], "and back as it was");
  d = DRAFT.move(DRAFT.move(d, demo, "main", "maybe"), demo, "maybe", "side");
  assert.deepEqual(["main", "side", "maybe"].map((z) => DRAFT.n(d, demo.id, z)), [2, 1, 0]);
  // a fourth copy stays where it is
  d = DRAFT.add(d, demo, 2, "maybe");
  assert.equal(DRAFT.move(d, demo, "maybe", "main", 2), d);
  d = DRAFT.add(d, field, 1);
  assert.equal(DRAFT.move(d, field, "main", "side"), d, "no battlefields in a sideboard");
  assert.equal(DRAFT.n(DRAFT.move(d, field, "main", "maybe"), field.id, "maybe"), 1);
});

test("a version's note, and no new version for the same cards in another order", () => {
  let d = DRAFT.fresh(jinx.id);
  const unit = named("Blazing Scorcher"), demo = named("Jinx, Demolitionist");
  assert.equal(DRAFT.changes(d), null);
  d = DRAFT.add(DRAFT.add(d, demo, 1), unit, 2);
  const id = DRAFT.save("new-x", { ...d, notes: "first try" });
  assert.equal(LIB.versions(id)[0].notes, "first try");
  let next = DRAFT.ofDeck(id);
  assert.equal(next.notes, "", "the next one has its own");
  // out and in again: the list's lines change places, the cards don't
  next = DRAFT.move(DRAFT.move(next, demo, "main", "side"), demo, "side", "main");
  assert.deepEqual(plain(DRAFT.changes(next)), []);
  DRAFT.save(id, { ...next, notes: "too slow against Viktor" });
  assert.equal(LIB.versions(id).length, 1);
  assert.equal(LIB.versions(id)[0].notes, "first try\ntoo slow against Viktor");
  next = DRAFT.move(DRAFT.ofDeck(id), unit, "main", "side");
  assert.deepEqual(plain(DRAFT.changes(next).map((x) => [x.card.name, x.delta, x.section])), [[unit.name, -1, "main"], [unit.name, 1, "side"]]);
  DRAFT.save(id, next);
  const [, v2] = LIB.versions(id);
  assert.equal(v2.notes, undefined);
  LIB.noteVersion(v2.id, "sideboard plan");
  assert.equal(LIB.version(v2.id).notes, "sideboard plan");
  assert.equal(LIB.version(v2.id).list, DRAFT.text(next), "only its note changes");
});

test("a deck's cards in groups, each sorted", () => {
  const groupDeck = G("groupDeck"), sortDeck = G("sortDeck");
  const entries = ["Blazing Scorcher", "Jinx, Demolitionist", "Chemtech Enforcer", "Cleave"].map((n, i) => [named(n), i + 1]);
  const names = (l) => plain(l.map(([c]) => c.name));
  assert.deepEqual(plain(groupDeck(entries, "type", "energy,name").map((g) => [g.title, g.n])), [["Units", 6], ["Spells", 4]]);
  assert.deepEqual(names(groupDeck(entries, "type", "energy,name")[0].entries), ["Chemtech Enforcer", "Jinx, Demolitionist", "Blazing Scorcher"]);
  assert.deepEqual(names(sortDeck(entries, "-copies,energy,name")), ["Cleave", "Chemtech Enforcer", "Jinx, Demolitionist", "Blazing Scorcher"]);
  assert.equal(names(sortDeck(entries, "-might,energy,name")).at(-1), "Cleave", "no might comes last");
  assert.deepEqual(plain(groupDeck(entries, "energy", "name").map((g) => g.title)), ["Energy 1", "Energy 2", "Energy 3", "Energy 5"]);
  assert.deepEqual(plain(groupDeck(entries, "", "name").map((g) => [g.title, g.n])), [["", 10]]);
});
