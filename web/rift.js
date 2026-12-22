"use strict";
// The collection on OpenRift against the one here (the server keeps the account's OpenRift key and mirrors its copies).
// Needs query.js, store.js, collection.js; openrift.js, OpenRift's ids, is loaded when first asked for (RIFT.ids).
// No DOM but that (test/ runs it in node).
//
// Cards are scanned on OpenRift and taken in here. The record ("rift", "seen") {n: {OpenRift printing id: copies}} is what
// OpenRift had when rb last took it in, so what's new is known however much the two collections differ, on every device.
//
//   RIFT.status() -> {key, scopes, synced} | null without a login, or with a server that has no OpenRift
//   RIFT.check() -> asks OpenRift, then what's new there (news below); null without a key for the collection
//   RIFT.news(counts) -> what changed there since rb last took it in      RIFT.saw({OpenRift id: ±n}) takes it as seen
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

  // -> {send, take, unsure, stuck, more: [{id, ver, n, or?}], same, other}
  //   send: copies to add there   more: copies only OpenRift has   same: copies both have
  //   take: of more, those to add here: not the ones that may be a card here in another version or printing
  //   unsure: more here in this version, but as many of the card there in another version or printing: sending those
  //     would count the same card twice
  //   stuck: OpenRift has no such printing   other: copies there of printings the page doesn't know
  function compare(counts) {
    const here = new Map(), there = new Map(), out = { send: [], take: [], unsure: [], stuck: [], more: [], same: 0, other: 0 };
    const add = (m, id, ver, n) => { if (n > 0) m.set(keyOf(id, ver), (m.get(keyOf(id, ver)) || 0) + n); };
    for (const { id } of STORE.all("coll")) {
      const hit = PRINTS.get(id.toUpperCase());
      if (hit?.card.custom) continue; // your own cards are only here
      for (const ver of Object.keys(VERSIONS)) add(here, hit ? hit.p.id : id, ver, COLL.v(id, ver));
    }
    for (const [or, n] of Object.entries(counts)) {
      const at = window.OPENRIFT.printings[or];
      if (at && PRINTS.has(at[0].toUpperCase())) add(there, at[0], at[1], n); else out.other += n;
    }
    const cardOf = (id) => PRINTS.get(id.toUpperCase())?.card.id || id;
    // how many more there are here, of each printing and of each card; and there
    const room = new Map(), roomThere = new Map();
    const bump = (k, n, m = room) => m.set(k, (m.get(k) || 0) + n);
    for (const [m, sign] of [[here, 1], [there, -1]]) for (const [k, n] of m) { const id = k.split("\t")[0]; bump(`p ${id}`, sign * n); bump(`c ${cardOf(id)}`, sign * n); }
    for (const [k, n] of room) roomThere.set(k, -n);
    const rift = toRift();
    for (const k of new Set([...here.keys(), ...there.keys()])) {
      const [id, ver] = k.split("\t"), a = here.get(k) || 0, b = there.get(k) || 0, d = a - b;
      out.same += Math.min(a, b);
      const p = `p ${id}`, c = `c ${cardOf(id)}`;
      if (d < 0) {
        out.more.push({ id, ver, n: -d });
        const n = Math.max(0, Math.min(-d, roomThere.get(p), roomThere.get(c)));
        bump(p, -n, roomThere); bump(c, -n, roomThere);
        if (n) out.take.push({ id, ver, n });
      }
      if (d <= 0) continue;
      const or = rift.get(k);
      if (!or) { out.stuck.push({ id, ver, n: d }); continue; }
      const n = Math.max(0, Math.min(d, room.get(p), room.get(c)));
      bump(p, -n); bump(c, -n);
      if (n) out.send.push({ id, ver, n, or });
      if (d > n) out.unsure.push({ id, ver, n: d - n, or });
    }
    const order = (x) => { const h = PRINTS.get(x.id.toUpperCase()); return h ? [fileKey({ ...h.card, p: h.p }), x.ver] : [[99], x.id]; };
    for (const k of ["send", "take", "unsure", "stuck", "more"]) out[k] = out[k].map((x) => ({ x, key: order(x) })).sort((a, b) => cmp(a.key, b.key)).map(({ x }) => x);
    return out;
  }

  // ---------- what's new there ----------

  const seen = () => STORE.get("rift", "seen")?.n || null;
  const setSeen = (n) => STORE.put("rift", "seen", { n: Object.fromEntries(Object.entries(n).filter(([, k]) => k > 0)) });
  // before the first time there's nothing to keep: start() takes all there is
  function saw(delta) {
    const n = seen();
    if (!n || !Object.values(delta).some(Boolean)) return;
    const next = { ...n };
    for (const [or, k] of Object.entries(delta)) next[or] = (next[or] || 0) + k;
    setSeen(next);
  }
  const at = (or) => { const x = window.OPENRIFT.printings[or]; return x && PRINTS.has(x[0].toUpperCase()) ? { or, id: PRINTS.get(x[0].toUpperCase()).p.id, ver: x[1] } : null; };
  // the first time: all OpenRift has counts as seen but what compare would take in here
  function start(counts) {
    const left = new Map(compare(counts).take.map((x) => [keyOf(x.id, x.ver), x.n])), n = {};
    for (const [or, k] of Object.entries(counts)) {
      const x = at(or);
      if (!x) continue; // new once the page knows the printing
      const t = Math.min(k, left.get(keyOf(x.id, x.ver)) || 0);
      left.set(keyOf(x.id, x.ver), (left.get(keyOf(x.id, x.ver)) || 0) - t);
      n[or] = k - t;
    }
    setSeen(n);
  }
  // -> {add, fix, off, other, quiet}; rows {or, id, ver, n}, delta: what taking one in changes in seen
  //   add: copies added there   fix: copies changed there to another version or printing (from: what they were), as far
  //   as they are here   off: copies taken off there that are still here   other: added in printings the page doesn't know
  //   quiet: seen changes that change nothing here (a copy corrected or taken off there that isn't here any more)
  function news(counts) {
    const was = seen() || {}, out = { add: [], fix: [], off: [], other: 0, quiet: {} }, cards = new Map(), free = new Map();
    for (const or of new Set([...Object.keys(counts), ...Object.keys(was)])) {
      const n = (counts[or] || 0) - (was[or] || 0), x = n && at(or);
      if (!n) continue;
      if (!x) { out.other += Math.max(0, n); continue; }
      const c = PRINTS.get(x.id.toUpperCase()).card.id;
      if (!cards.has(c)) cards.set(c, { plus: [], minus: [] });
      cards.get(c)[n > 0 ? "plus" : "minus"].push({ ...x, n: Math.abs(n) });
    }
    const quiet = (d) => { for (const [or, n] of Object.entries(d)) out.quiet[or] = (out.quiet[or] || 0) + n; };
    // of the copies here, those no other row changes already
    const here = (x, n) => { const k = keyOf(x.id, x.ver), have = free.get(k) ?? COLL.v(x.id, x.ver), t = Math.min(have, n); free.set(k, have - t); return t; };
    for (const { plus, minus } of cards.values()) {
      for (const m of minus) for (const p of [...plus].sort((a, b) => (b.id === m.id) - (a.id === m.id))) {
        const n = Math.min(m.n, p.n), same = keyOf(m.id, m.ver) === keyOf(p.id, p.ver), t = same ? 0 : here(m, n);
        if (!n) continue;
        m.n -= n; p.n -= n;
        if (t) out.fix.push({ or: p.or, id: p.id, ver: p.ver, n: t, from: { id: m.id, ver: m.ver }, delta: { [p.or]: t, [m.or]: -t } });
        if (n > t) quiet({ [p.or]: n - t, [m.or]: t - n });
      }
      for (const p of plus) if (p.n) out.add.push({ ...p, delta: { [p.or]: p.n } });
      for (const m of minus) if (m.n) {
        const t = here(m, m.n);
        if (t) out.off.push({ ...m, n: t, delta: { [m.or]: -t } });
        if (m.n > t) quiet({ [m.or]: t - m.n });
      }
    }
    const order = (x) => { const h = PRINTS.get(x.id.toUpperCase()); return [fileKey({ ...h.card, p: h.p }), x.ver]; };
    for (const k of ["add", "fix", "off"]) out[k].sort((a, b) => cmp(order(a), order(b)));
    return out;
  }
  // rows of compare's take, taken in: all there is of those printings is seen
  function settled(rows, counts) {
    const keys = new Set(rows.map((x) => keyOf(x.id, x.ver))), n = seen() || {}, d = {};
    for (const or of Object.keys(counts)) { const x = at(or); if (x && keys.has(keyOf(x.id, x.ver))) d[or] = counts[or] - (n[or] || 0); }
    return d;
  }
  // Another device may have taken some in: its records first. -> news with counts, or null without a key for the collection
  async function check() {
    const st = await status();
    if (!st?.key || !st.scopes?.collection) return null;
    await SYNC.now();
    if (SYNC.state().status !== "idle") throw new Error(SYNC.state().error || "can't sync");
    const { counts } = await SYNC.call("GET", "/openrift/copies?fresh=1"), was = seen();
    const same = was && Object.keys(counts).length === Object.keys(was).length && Object.entries(counts).every(([or, n]) => was[or] === n);
    if (same) return { counts, add: [], fix: [], off: [], other: 0 };
    await ids();
    if (!was) start(counts);
    const r = news(counts);
    saw(r.quiet);
    return { counts, ...r };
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
      const { copies } = list.shift(), n = {};
      for (const c of copies) n[c.printingId] = (n[c.printingId] || 0) + 1;
      saw(n); // from here, so not new
      done(copies.length);
    }
  }
  return { ids, status, compare, check, news, start, saw, settled, batches, send };
})();
