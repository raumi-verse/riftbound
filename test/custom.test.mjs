// Your own cards among the page's: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url), code = (f) => readFileSync(new URL(`web/${f}.js`, root), "utf8");
const plain = (v) => JSON.parse(JSON.stringify(v));
// a page that loads with these cards of one's own
function page(cards) {
  const ctx = vm.createContext({ console, atob, URL });
  ctx.window = ctx;
  const run = (f) => vm.runInContext(code(f), ctx, { filename: f });
  for (const f of ["settings", "cards", "store"]) run(f);
  const G = (n) => vm.runInContext(n, ctx);
  for (const [id, data] of Object.entries(cards)) G("STORE").put("card", id, data);
  for (const f of ["custom", "query", "deck", "collection", "library"]) run(f);
  return G;
}
const legend = { name: "Ziggs, Homemade Bomber", type: "Legend", domains: ["Fury", "Chaos"], text: "Play a Spark Mine unit token.", tags: [], pic: "a".repeat(40) };
const MINE = {
  "CUS-001": legend,
  "CUS-002": { name: "Ziggs, Loud", type: "Unit", supertype: "Champion", champion: "Ziggs", domains: ["Chaos"], energy: 3, might: 4, tags: ["Yordle"], text: "" },
  "CUS-003": { name: "Short Fuse", type: "Spell", domains: ["Fury"], energy: 2, text: "Deal 3 to a unit.", tags: [] },
  "CUS-004": { name: "Spark Mine", type: "Unit", supertype: "Token", domains: [], might: 1, text: "", tags: [] },
  "CUS-005": { name: "Powder Room", type: "Battlefield", domains: [], text: "", tags: [] },
  "CUS-006": { name: "Old Idea", type: "Spell", domains: ["Fury"], text: "", tags: [], gone: true },
};
const found = (G, q, opt) => plain(G("run")(q, "cards", opt).sections.flatMap((s) => s.rows.map((r) => r.p.id)));

test("without cards of one's own nothing changes", () => {
  const G = page({});
  assert.equal(G("CUSTOM").any, false);
  assert.equal(G("CARDS").some((c) => c.custom), false);
  assert.equal(G("DATA").sets.some((s) => s.id === "CUS"), false);
});

test("a search leaves them out unless it asks, or Custom is on", () => {
  const G = page(MINE), ids = ["CUS-001", "CUS-002", "CUS-003", "CUS-004", "CUS-005"];
  assert.deepEqual(found(G, "fuse").filter((i) => i.startsWith("CUS")), []);
  assert.deepEqual(found(G, "").filter((i) => i.startsWith("CUS")), []);
  assert.deepEqual(found(G, "is:custom").sort(), ids);
  assert.deepEqual(found(G, "set:cus").sort(), ids);
  assert.deepEqual(found(G, 'n:"short fuse"', { custom: true }), ["CUS-003"]);
  assert.equal(found(G, "is:custom").includes("CUS-006"), false, "one taken out isn't found");
});

test("one named like a real card says it's yours, so lists keep them apart", () => {
  const real = page({})("CARDS")[0].name, G = page({ "CUS-001": { ...MINE["CUS-003"], name: real } });
  assert.equal(G("CARD_BY_ID").get("CUS-001").name, `${real} (custom)`);
});

test("ids: the next number, also after one taken out", () => {
  assert.equal(page({})("CUSTOM").nextId(), "CUS-001");
  assert.equal(page(MINE)("CUSTOM").nextId(), "CUS-007");
  assert.equal(page({ "CUS-1000": legend })("CUSTOM").nextId(), "CUS-1001");
});

test("a picture is on the sync server, or where its address says", () => {
  const C = page({})("CUSTOM");
  assert.match(C.pic("ab"), /^https:\/\/[^/]+\/pics\/ab\.jpg$/);
  assert.equal(C.pic("https://x.test/y.png"), "https://x.test/y.png");
  assert.equal(C.pic(null), null);
});

const list = (G) => {
  const fury = G("CARDS").find((c) => c.name === "Fury Rune");
  return ["1 Ziggs, Homemade Bomber (CUS-001)", "1 Ziggs, Loud (CUS-002)", "3 Short Fuse (CUS-003)", "1 Powder Room (CUS-005)", `12 ${fury.name}`].join("\n");
};

test("a deck with them reads back, also after a card got another name", () => {
  const G = page(MINE), d = G("readDeck")(list(G));
  assert.deepEqual(plain(d.unread), []);
  assert.equal(d.legend.id, "CUS-001");
  assert.deepEqual(plain(d.custom).sort(), ["Powder Room", "Short Fuse", "Ziggs, Homemade Bomber", "Ziggs, Loud"]);
  const H = page({ ...MINE, "CUS-003": { ...MINE["CUS-003"], name: "Long Fuse" } }), e = H("readDeck")(list(G));
  assert.deepEqual(plain(e.unread), []);
  assert.ok(plain(e.custom).includes("Long Fuse"));
});

test("a card taken out stays in the decks that have it", () => {
  const G = page({ ...MINE, "CUS-003": { ...MINE["CUS-003"], gone: true } }), d = G("readDeck")(list(G));
  assert.deepEqual(plain(d.unread), []);
  assert.ok(plain(d.custom).includes("Short Fuse"));
});

test("nobody can own them: they don't count as missing", () => {
  const G = page(MINE), left = G("missing")(list(G));
  assert.equal(left.some((m) => m.card.custom), false);
  assert.ok(left.length > 0, "the runes do");
});

test("in use: a deck's version, a draft, a game", () => {
  const G = page(MINE), C = G("CUSTOM"), S = G("STORE");
  assert.equal(C.used("CUS-003"), false);
  S.put("deckver", "v1", { ids: "CUS-001 CUS-003", side: "CUS-005" });
  assert.deepEqual(["CUS-003", "CUS-005", "CUS-002"].map((i) => C.used(i)), [true, true, false]);
  S.put("draft", "d1", { legend: "CUS-001", cards: { "CUS-002": 1 } });
  assert.equal(C.used("CUS-002"), true);
  S.put("match", "m1", { oppLegend: "CUS-004" });
  assert.equal(C.used("CUS-004"), true);
});
