"use strict";
// The collection on OpenRift against the one here (the server keeps the account's OpenRift key and mirrors its copies).
// Needs query.js, store.js, collection.js; openrift.js, OpenRift's ids, is loaded when first asked for (RIFT.ids).
// No DOM but that (test/ runs it in node).
//
//   RIFT.status() -> {key, scopes, synced} | null without a login, or with a server that has no OpenRift
//   RIFT.compare(counts) -> what differs       RIFT.batches(rows) -> bodies for POST /openrift/copies
//   RIFT.send(batches, done) sends them        counts: {OpenRift printing id: n}, as GET /openrift/copies has them

const RIFT = (() => {
  let loading = null;
  const ids = () => (window.OPENRIFT ? Promise.resolve() : (loading ||= new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "openrift.js";
    s.onload = ok;
    s.onerror = () => { loading = null; s.remove(); no(new Error("can't load OpenRift's card ids")); };
    document.head.append(s);
  })));

  async function status() {
    if (SYNC.state().status === "local") return null;
    try { return await SYNC.call("GET", "/openrift"); } catch (e) { if (e.status === 404 || e.status === 503) return null; throw e; }
  }

  const keyOf = (id, ver) => `${id}\t${ver}`;
  // "printing id\tversion" -> OpenRift's printing id; not the ones only close to a printing here (approx)
  function toRift() {
    const close = new Set(window.OPENRIFT.approx), m = new Map();
    for (const [or, [id, ver]] of Object.entries(window.OPENRIFT.printings)) if (!close.has(or) && !m.has(keyOf(id, ver))) m.set(keyOf(id, ver), or);
    return m;
  }

  // -> {send, unsure, stuck, more: [{id, ver, n, or?}], same, other}
  //   send: copies to add there   more: copies only OpenRift has   same: copies both have
  //   unsure: more here in this version, but as many of the card there in another version or printing: sending those
  //     would count the same card twice
  //   stuck: OpenRift has no such printing   other: copies there of printings the page doesn't know
  function compare(counts) {
    const here = new Map(), there = new Map(), out = { send: [], unsure: [], stuck: [], more: [], same: 0, other: 0 };
    const add = (m, id, ver, n) => { if (n > 0) m.set(keyOf(id, ver), (m.get(keyOf(id, ver)) || 0) + n); };
    for (const { id } of STORE.all("coll")) {
      const hit = PRINTS.get(id.toUpperCase());
      for (const ver of Object.keys(VERSIONS)) add(here, hit ? hit.p.id : id, ver, COLL.v(id, ver));
    }
    for (const [or, n] of Object.entries(counts)) {
      const at = window.OPENRIFT.printings[or];
      if (at && PRINTS.has(at[0].toUpperCase())) add(there, at[0], at[1], n); else out.other += n;
    }
    const cardOf = (id) => PRINTS.get(id.toUpperCase())?.card.id || id;
    // how many more there are here, of each printing and of each card
    const room = new Map();
    const bump = (k, n) => room.set(k, (room.get(k) || 0) + n);
    for (const [m, sign] of [[here, 1], [there, -1]]) for (const [k, n] of m) { const id = k.split("\t")[0]; bump(`p ${id}`, sign * n); bump(`c ${cardOf(id)}`, sign * n); }
    const rift = toRift();
    for (const k of new Set([...here.keys(), ...there.keys()])) {
      const [id, ver] = k.split("\t"), a = here.get(k) || 0, b = there.get(k) || 0, d = a - b;
      out.same += Math.min(a, b);
      if (d < 0) out.more.push({ id, ver, n: -d });
      if (d <= 0) continue;
      const or = rift.get(k);
      if (!or) { out.stuck.push({ id, ver, n: d }); continue; }
      const p = `p ${id}`, c = `c ${cardOf(id)}`, n = Math.max(0, Math.min(d, room.get(p), room.get(c)));
      bump(p, -n); bump(c, -n);
      if (n) out.send.push({ id, ver, n, or });
      if (d > n) out.unsure.push({ id, ver, n: d - n, or });
    }
    const order = (x) => { const h = PRINTS.get(x.id.toUpperCase()); return h ? [fileKey({ ...h.card, p: h.p }), x.ver] : [[99], x.id]; };
    for (const k of ["send", "unsure", "stuck", "more"]) out[k] = out[k].map((x) => ({ x, key: order(x) })).sort((a, b) => cmp(a.key, b.key)).map(({ x }) => x);
    return out;
  }

  // Each copy gets its id here and each request its batch id, so a request sent again adds nothing twice.
  function batches(rows, uuid = () => crypto.randomUUID()) {
    const copies = rows.flatMap((r) => Array.from({ length: r.n }, () => ({ id: uuid(), printingId: r.or }))), out = [];
    for (let i = 0; i < copies.length; i += 500) out.push({ batchId: uuid(), copies: copies.slice(i, i + 500) });
    return out;
  }
  // takes each one out of the list once it's there; what is left after an error can be sent again as it is
  async function send(list, done = () => {}) {
    while (list.length) {
      await SYNC.call("POST", "/openrift/copies", list[0]);
      done(list.shift().copies.length);
    }
  }
  return { ids, status, compare, batches, send };
})();
