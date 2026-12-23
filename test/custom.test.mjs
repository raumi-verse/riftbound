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

// ---------- cards that come with somebody else's deck ----------
const THEIRS = { list: "1 Ziggs, Homemade Bomber (CUS-001)\n2 Short Fuse (CUS-003)\n1 Lost (CUS-004)", origin: "U7-d1", name: "Bombs", cards: {
  "CUS-001": { ...legend, makes: ["CUS-009", "Buff", "CUS-077"], origin: "U7-CUS-001" }, "CUS-003": { ...MINE["CUS-003"], text: "Theirs.", origin: "U7-CUS-003" },
  "CUS-009": { ...MINE["CUS-004"], name: "Their Mine", replaces: "Recruit", origin: "U7-CUS-009" } } };
const mineHere = { "CUS-001": { ...MINE["CUS-002"], name: "My Own" }, "CUS-004": { ...MINE["CUS-003"], name: "Short Fuse", text: "Mine." } };

test("a shared deck is read with its own cards, not with yours of the same ids", () => {
  const G = page(mineHere), d = G("readDeck")(G("CUSTOM").look(THEIRS));
  assert.equal(d.legend.name, "Ziggs, Homemade Bomber");
  assert.deepEqual(plain(d.main.map((c) => c.text)), ["Theirs.", "Theirs."]);
  assert.equal(d.unread.length, 1, "one of theirs that isn't there is no card, not your CUS-004");
  assert.deepEqual(plain(G("CUSTOM").all().map((c) => c.id)), ["CUS-001", "CUS-004"], "looking keeps nothing");
  assert.equal(G("CUSTOM").look(THEIRS), G("CUSTOM").look(THEIRS));
});

test("taken, its cards are yours: new numbers, tokens with them, nothing of yours touched", () => {
  const G = page(mineHere), { list, ids } = G("CUSTOM").take(THEIRS), S = G("STORE"), d = G("readDeck")(list);
  assert.deepEqual(plain(ids), ["CUS-005", "CUS-006", "CUS-007"]);
  assert.equal(d.legend.id, "CUS-005");
  assert.deepEqual(plain(S.get("card", "CUS-005").makes), ["CUS-007", "Buff"]);
  assert.equal(S.get("card", "CUS-006").name, "Short Fuse (2)", "a name you have already");
  assert.equal(S.get("card", "CUS-007").replaces, undefined, "their token doesn't replace the table's for you");
  assert.equal(S.get("card", "CUS-004").text, "Mine.");
  assert.equal(G("CUSTOM").changed(), false, "the page has them already");
  assert.equal(G("LIB").deck(G("LIB").save(null, list, { origin: THEIRS.origin }).deck).legend, "CUS-005");
});

test("taken again: brought up to date, but not what you changed", () => {
  const G = page(mineHere), C = G("CUSTOM"), S = G("STORE");
  C.take(THEIRS);
  assert.deepEqual(plain(C.take(THEIRS).ids), ["CUS-005", "CUS-006", "CUS-007"]);
  assert.equal(C.all().length, 5, "no second copies");
  S.put("card", "CUS-006", { ...S.get("card", "CUS-006"), text: "My version." });
  const next = { ...THEIRS, cards: { ...THEIRS.cards, "CUS-001": { ...THEIRS.cards["CUS-001"], text: "Better now." }, "CUS-003": { ...THEIRS.cards["CUS-003"], text: "Theirs, newer." } } };
  C.take(next);
  assert.equal(S.get("card", "CUS-005").text, "Better now.");
  assert.equal(G("CARD_BY_ID").get("CUS-005").text, "Better now.");
  assert.equal(S.get("card", "CUS-006").text, "My version.");
});

test("the tokens a shared deck brings stay with that deck", () => {
  const shared = { ...THEIRS, instead: { Recruit: "CUS-009", Gold: "CUS-001", Sprite: "CUS-077", Bird: 5, Nonsense: "CUS-009" } };
  const G = page({ "CUS-001": { ...MINE["CUS-004"], name: "Soldier", replaces: "Recruit" } }), C = G("CUSTOM"), LIB = G("LIB");
  assert.deepEqual(plain(C.swaps(shared)), [["Recruit", "CUS-009", "Their Mine"]], "tokens only, and those that came along");
  assert.deepEqual(plain(C.swaps(THEIRS)), []);
  const { list, instead } = C.take(shared), theirs = LIB.deck(LIB.save(null, list, { instead }).deck), other = LIB.deck(LIB.save(null, "1 Short Fuse (CUS-003)").deck);
  assert.deepEqual(plain(instead), { Recruit: "CUS-004" });
  assert.equal(G("STORE").get("card", "CUS-004").name, "Their Mine");
  assert.deepEqual([LIB.tokenIn(theirs, "Recruit"), LIB.tokenIn(other, "Recruit")], ["CUS-004", "CUS-001"], "the other deck keeps yours");
  G("STORE").put("card", "CUS-004", { ...G("STORE").get("card", "CUS-004"), replaces: "Gold" });
  C.take(shared);
  assert.equal(G("STORE").get("card", "CUS-004").replaces, "Gold", "what you set it to stays");
});

test("a deck's tokens: its choice, else what they're set to", () => {
  const token = (name, more) => ({ ...MINE["CUS-004"], name, ...more });
  const G = page({ "CUS-001": token("A", { replaces: "Recruit" }), "CUS-002": token("B"), "CUS-003": MINE["CUS-003"], "CUS-004": token("Old", { replaces: "Gold", gone: true }) }), LIB = G("LIB");
  const at = (instead, name = "Recruit") => LIB.tokenIn({ instead }, name);
  assert.deepEqual([at(), at({ Recruit: "CUS-002" }), at({ Recruit: null }), at({ Gold: "CUS-002" })], ["CUS-001", "CUS-002", null, "CUS-001"]);
  assert.deepEqual([at({ Recruit: "CUS-003" }), at({ Recruit: "CUS-099" })], [null, null], "no token, no card");
  assert.deepEqual([at({}, "Gold"), at({ Gold: "CUS-004" }, "Gold")], [null, "CUS-004"], "one taken out stays where a deck chose it");
  assert.equal(G("CUSTOM").used("CUS-002"), false);
  G("STORE").put("deck", "d1", { instead: { Recruit: "CUS-002", Gold: null } });
  assert.equal(G("CUSTOM").used("CUS-002"), true);
});

test("a deck's version notes the table's tokens its cards make", () => {
  const G = page({ ...MINE, "CUS-003": { ...MINE["CUS-003"], makes: ["Gold"] } }), LIB = G("LIB");
  const c = (re) => G("CARDS").find((x) => x.type === "Unit" && !x.supertype && re.test(x.text) && !/buff|empower|XP|(Gold|Sprite|Mech|Bird|Recruit)/i.test(x.text.replace(re, ""))), real = c(/Recruit unit token/);
  const made = (list) => plain(LIB.version(LIB.save(null, list).version).tokens);
  assert.deepEqual(made(`1 ${real.name} (${real.id})`), ["Recruit"]);
  assert.deepEqual(made("1 Short Fuse (CUS-003)"), ["Gold"], "ticked on a card of one's own");
  assert.deepEqual(made("1 Ziggs, Loud (CUS-002)"), []);
  const { deck, version } = LIB.save(null, "1 Short Fuse (CUS-003)"), { tokens, ...old } = G("STORE").get("deckver", version);
  G("STORE").put("deckver", version, old);
  LIB.noteTokens(deck);
  assert.deepEqual(plain(LIB.version(version)), { id: version, ...plain(old), tokens: plain(tokens) });
  LIB.noteTokens("gone");
});

test("what somebody else's card says isn't trusted", () => {
  const G = page({}), bad = { list: "1 X (CUS-001)", cards: { "CUS-001": { name: { a: 1 }, type: "<b>", supertype: 4, domains: "Fury", energy: "1e99", tags: [1, "ok"], text: 5, pic: "https://spy.test/x.png", origin: "x" }, __proto__x: 1, "OGN-001": { name: "Fake" } } };
  G("CUSTOM").take(bad);
  const r = plain(G("STORE").get("card", "CUS-001"));
  assert.deepEqual([r.name, r.type, r.supertype, r.domains, r.energy, r.tags, r.text, r.pic], ["A card", "Unit", null, [], 99, ["ok"], "", null]);
  assert.notEqual(G("CARD_BY_ID").get("OGN-001").name, "Fake");
});

test("a set code of one's own is found, shown and taken along", () => {
  const G = page({ ...MINE, "CUS-003": { ...MINE["CUS-003"], code: "RUM", no: "10/18" }, "CUS-002": { ...MINE["CUS-002"], code: "OGN" } });
  assert.deepEqual(found(G, "set:rum"), ["CUS-003"]);
  assert.deepEqual(found(G, "s:RUM t:spell"), ["CUS-003"]);
  assert.equal(found(G, "set:ogn").some((i) => i.startsWith("CUS")), false, "a real set stays as it is");
  assert.deepEqual(found(G, "set:ogn is:custom"), ["CUS-002"]);
  assert.equal(G("CARDS").find((c) => c.id === "CUS-003").printed, "RUM • 10/18");
  const { ids } = G("CUSTOM").take({ kind: "deck", list: "1 Fuse Too (CUS-001)", origin: "o/d", cards: { "CUS-001": { name: "Fuse Too", type: "Spell", code: "RUM-TOO-LONG", no: "11/18", copyright: "©2026 Someone", origin: "o/1" } } }), got = plain(G("STORE").get("card", ids[0]));
  assert.deepEqual([got.code, got.no, got.copyright], ["RUM-TOO-", "11/18", "©2026 Someone"]);
});
