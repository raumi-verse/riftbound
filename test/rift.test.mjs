// The collection here against OpenRift's: node --test test/
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const ctx = vm.createContext({ console });
ctx.window = ctx;
for (const f of ["settings", "cards", "openrift", "query", "store", "deck", "collection", "timeline", "rift"]) vm.runInContext(readFileSync(new URL(`web/${f}.js`, root), "utf8"), ctx, { filename: f });
const [RIFT, COLL, STORE, OPENRIFT, TIMELINE] = ["RIFT", "COLL", "STORE", "window.OPENRIFT", "TIMELINE"].map((n) => vm.runInContext(n, ctx));
const plain = (x) => JSON.parse(JSON.stringify(x));
const close = new Set(OPENRIFT.approx);
const or = (id, ver = "") => Object.entries(OPENRIFT.printings).find(([k, v]) => v[0] === id && v[1] === ver && !close.has(k))[0];
const total = (l) => l.reduce((s, x) => s + x.n, 0);

beforeEach(() => STORE.wipe());

test("the same on both sides: nothing to send", () => {
  COLL.setV("OGN-001", "", 2); COLL.setV("OGN-001", "foil", 1);
  const c = RIFT.compare({ [or("OGN-001")]: 2, [or("OGN-001", "foil")]: 1 });
  assert.equal(c.same, 3);
  assert.deepEqual([c.send, c.unsure, c.stuck, c.more].map((l) => l.length), [0, 0, 0, 0]);
});

test("what only one side has", () => {
  COLL.setV("OGN-001", "", 3); COLL.setV("OGN-002", "zh", 1);
  const c = RIFT.compare({ [or("OGN-001")]: 1, [or("OGN-003")]: 2, "not-a-printing": 4 });
  assert.deepEqual(plain(c.send), [{ id: "OGN-001", ver: "", n: 2, or: or("OGN-001") }, { id: "OGN-002", ver: "zh", n: 1, or: or("OGN-002", "zh") }]);
  assert.deepEqual(plain(c.more), [{ id: "OGN-003", ver: "", n: 2 }]);
  assert.equal(c.same, 1);
  assert.equal(c.other, 4);
});

test("a copy in another version or printing there isn't sent as a second card", () => {
  COLL.setV("OGN-001", "", 3);
  let c = RIFT.compare({ [or("OGN-001", "foil")]: 2 });
  assert.equal(total(c.send), 1);
  assert.equal(total(c.unsure), 2);
  const [k] = Object.entries(OPENRIFT.printings).find(([, v]) => v[0] === "OGN-001-Nexus");
  c = RIFT.compare({ [k]: 3 });
  assert.equal(total(c.send), 0);
  assert.equal(total(c.unsure), 3);
});

test("batches: at most 500, every copy its own id; a failed one is sent again unchanged", async () => {
  let i = 0;
  const list = RIFT.batches([{ or: "a", n: 600 }, { or: "b", n: 1 }], () => `u${i++}`);
  assert.deepEqual(plain(list.map((b) => b.copies.length)), [500, 101]);
  assert.equal(new Set(list.flatMap((b) => [b.batchId, ...b.copies.map((c) => c.id)])).size, 603);
  const second = list[1], seen = [];
  let fail = true;
  ctx.SYNC = { call: async (m, p, b) => { seen.push(b); if (b === second && fail) throw new Error("offline"); } };
  await assert.rejects(RIFT.send(list), /offline/);
  assert.equal(list.length, 1);
  fail = false;
  await RIFT.send(list);
  assert.deepEqual(seen.map((b) => b === second), [false, true, true]);
});

// ---------- what's new there ----------
const seen = () => plain(STORE.get("rift", "seen")?.n ?? null);
const rows = (l) => plain(l).map(({ id, ver, n, from }) => [id, ver, n, ...(from ? [from.id, from.ver] : [])]);
const [n1, f1, z1, n3] = [or("OGN-001"), or("OGN-001", "foil"), or("OGN-001", "zh"), or("OGN-003")];
// the server as the page sees it
const online = (counts, st = { key: true, scopes: { collection: "read", decks: "read" } }) => {
  const asked = [];
  ctx.SYNC = { state: () => ({ status: "idle" }), now: async () => {}, call: async (m, p) => { asked.push(p); return p === "/openrift" ? st : { counts: counts() }; } };
  return asked;
};

test("the first time: what compare would take in is new, the rest is seen", () => {
  COLL.setV("OGN-001", "", 2); COLL.setV("OGN-002", "", 1);
  const counts = { [n1]: 2, [f1]: 1, [n3]: 2, "not-a-printing": 1 };
  RIFT.start(counts);
  const r = RIFT.news(counts);
  assert.deepEqual(rows(r.add), [["OGN-001", "foil", 1], ["OGN-003", "", 2]]);
  assert.deepEqual([r.fix.length, r.off.length, r.other], [0, 0, 1]);
  assert.deepEqual(seen(), { [n1]: 2 });
});

test("a card here in another version isn't new the first time", () => {
  COLL.setV("OGN-001", "", 1);
  RIFT.start({ [f1]: 1 });
  assert.deepEqual(rows(RIFT.news({ [f1]: 1 }).add), []);
});

test("scanned there: new once, whatever the two collections differ in", () => {
  COLL.setV("OGN-001", "", 5);
  RIFT.start({ [n1]: 1 });
  let r = RIFT.news({ [n1]: 2, [z1]: 1 });
  assert.deepEqual(rows(r.add), [["OGN-001", "", 1], ["OGN-001", "zh", 1]]);
  for (const x of r.add) RIFT.saw(x.delta);
  r = RIFT.news({ [n1]: 2, [z1]: 1 });
  assert.equal(r.add.length + r.fix.length + r.off.length, 0);
});

test("corrected there: changed here, not added; as far as it's here", () => {
  COLL.setV("OGN-001", "", 1);
  RIFT.start({ [n1]: 1 });
  let r = RIFT.news({ [f1]: 1 });
  assert.deepEqual(rows(r.fix), [["OGN-001", "foil", 1, "OGN-001", ""]]);
  assert.equal(r.add.length, 0);
  COLL.setV("OGN-001", "", 0); COLL.setV("OGN-001", "foil", 1); // done here already
  r = RIFT.news({ [f1]: 1 });
  assert.deepEqual([r.add.length, r.fix.length, r.off.length], [0, 0, 0]);
  RIFT.saw(r.quiet);
  assert.deepEqual(seen(), { [f1]: 1 });
});

test("taken off there: asked about if it's here", () => {
  COLL.setV("OGN-001", "", 1);
  RIFT.start({ [n1]: 2, [n3]: 0 });
  const r = RIFT.news({});
  assert.deepEqual(rows(r.off), [["OGN-001", "", 1]]);
  RIFT.saw(r.quiet); RIFT.saw(r.off[0].delta);
  assert.deepEqual(seen(), {});
});

test("taken in and undone: new again; done again: seen again", () => {
  RIFT.start({});
  const [x] = RIFT.news({ [n1]: 2 }).add;
  const k = TIMELINE.record("add", "", () => { COLL.apply([x]); RIFT.saw(x.delta); });
  assert.deepEqual([COLL.v("OGN-001", ""), seen()], [2, { [n1]: 2 }]);
  TIMELINE.toggle(k);
  assert.deepEqual([COLL.v("OGN-001", ""), rows(RIFT.news({ [n1]: 2 }).add)], [0, [["OGN-001", "", 2]]]);
  TIMELINE.toggle(k);
  assert.deepEqual([COLL.v("OGN-001", ""), seen()], [2, { [n1]: 2 }]);
});

test("sent from here isn't new; taken in from the comparison neither", async () => {
  COLL.setV("OGN-001", "", 2);
  RIFT.start({ [n3]: 1 });
  online(() => ({}));
  await RIFT.send(RIFT.batches([{ or: n1, n: 2 }], () => "u"));
  const counts = { [n1]: 2, [n3]: 1 };
  assert.deepEqual(rows(RIFT.news(counts).add), [["OGN-003", "", 1]]);
  RIFT.saw(RIFT.settled([{ id: "OGN-003", ver: "", n: 1 }], counts));
  assert.deepEqual(rows(RIFT.news(counts).add), []);
});

test("check: only with a key for the collection; nothing changed, nothing said", async () => {
  let asked = online(() => ({}), { key: false });
  assert.equal(await RIFT.check(), null);
  asked = online(() => ({}), { key: true, scopes: { decks: "read" } });
  assert.equal(await RIFT.check(), null);
  assert.deepEqual(asked, ["/openrift"]);
  let counts = {};
  online(() => counts);
  assert.equal((await RIFT.check()).add.length, 0);
  counts = { [n1]: 1 };
  assert.deepEqual(rows((await RIFT.check()).add), [["OGN-001", "", 1]]);
  RIFT.saw({ [n1]: 1 });
  assert.equal((await RIFT.check()).add.length, 0);
  ctx.SYNC.state = () => ({ status: "offline", error: "can't reach the server" });
  await assert.rejects(RIFT.check(), /can't reach/); // another device may have taken them in
});
