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

test("caps: 3 of a name, 1 of a battlefield, 3 battlefields, no legends", () => {
  let d = DRAFT.fresh(jinx.id);
  const unit = named("Blazing Scorcher");
  for (let i = 0; i < 5; i++) d = DRAFT.add(d, unit, 1);
  assert.equal(DRAFT.n(d, unit.id), 3);
  const bfs = CARDS.filter((c) => c.type === "Battlefield" && !c.supertype).slice(0, 4);
  d = DRAFT.add(DRAFT.add(d, bfs[0], 1), bfs[0], 1);
  assert.equal(DRAFT.n(d, bfs[0].id), 1);
  for (const b of bfs.slice(1)) d = DRAFT.add(d, b, 1);
  assert.equal(DRAFT.counts(d).battlefields, 3);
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

test("a sideboard: 10 main deck cards, 3 of a name with the main deck, arts of its own, saved and back", () => {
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
  assert.equal(DRAFT.counts(d).side, 10);
  assert.equal(DRAFT.counts(d).main, 2);
  assert.ok(!DRAFT.check(d).problems.some((p) => /sideboard/.test(p)));
  const id = DRAFT.save("new-x", d), again = DRAFT.ofDeck(id);
  assert.deepEqual(plain(again.side), plain(d.side));
  assert.deepEqual(plain(again.sideArts), plain(d.sideArts));
  // a draft from before sideboards takes its deck version's, instead of saving without
  const { side, sideArts, ...old } = again;
  assert.deepEqual(plain(DRAFT.withSide(old).side), plain(d.side));
  const bad = DRAFT.check({ ...d, side: { ...d.side, [demo.id]: 2, [named("Fury Rune").id]: 1 } }).problems.join("\n");
  assert.match(bad, /sideboard has 12 cards/);
  assert.match(bad, /4 copies of Jinx, Demolitionist with the sideboard/);
  assert.match(bad, /Fury Rune can't be in a sideboard/);
});
