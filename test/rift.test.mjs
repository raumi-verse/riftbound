// The collection here against OpenRift's: node --test test/
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const ctx = vm.createContext({ console });
ctx.window = ctx;
for (const f of ["settings", "cards", "openrift", "query", "store", "deck", "collection", "rift"]) vm.runInContext(readFileSync(new URL(`web/${f}.js`, root), "utf8"), ctx, { filename: f });
const [RIFT, COLL, STORE, OPENRIFT] = ["RIFT", "COLL", "STORE", "window.OPENRIFT"].map((n) => vm.runInContext(n, ctx));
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
