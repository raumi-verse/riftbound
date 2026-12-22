"use strict";
// The collection page: the box. Totals, how full each set is (a set opens its cards on the search page, where − and
// + count them), Add (scan, quick entry, a pasted list), the list to file, the spares and the timeline. Needs
// cardview.js, collection.js and scan.js first.

// every printing but tokens and your own cards in the languages you collect, by the set it was printed for
const BY_SET = new Map(), IN_MINE = Object.keys(LANGS).length > MY_LANGS.length ? `lang:${MY_LANGS.join("|")}` : "";
for (const r of EXPANDED) {
  if (r.supertype === "Token" || r.custom || !langsOf(r.p).some((l) => MY_LANGS.includes(l))) continue;
  if (!BY_SET.has(r.p.set)) BY_SET.set(r.p.set, []);
  BY_SET.get(r.p.set).push(r);
}
const setName = (id) => SETS.find((s) => s.id === id)?.name || id;
const SET_LIST = [...BY_SET.keys()].sort((a, b) => SET_ORDER.indexOf(a) - SET_ORDER.indexOf(b));
const recall = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } };
const search = (q) => `./#${encodeURIComponent(`${q} show:printings`)}`;
// collection.html#OGN, the binder's address once, opens the set on the search page
{ const s = decodeURIComponent(location.hash.slice(1)).toUpperCase(); if (BY_SET.has(s)) location.replace(search(`set:${s.toLowerCase()}`)); }

// how many of its printings you have in a language, of those printed in it; it opens the ones still missing in it
function langLink(l, list, set) {
  const of = list.filter((r) => langsOf(r.p).includes(l)), have = of.filter((r) => COLL.n(r.p.id) && langCopies(r.p.id, l)).length, [name, short, word] = LANGS[l];
  return of.length ? `<a href="${search(`${set} lang:${l} ${have < of.length ? "-" : ""}is:${word}${set ? "" : " ownp>=0"}`.trim())}" title="${have} of ${of.length} in ${esc(name)}: ${have < of.length ? "what's missing" : "all of them"}"><b>${short}</b> ${have}/${of.length}</a>` : "";
}
function totals() {
  const all = STORE.all("coll").filter((r) => r.data.n > 0);
  const copies = all.reduce((n, r) => n + r.data.n, 0);
  const cards = new Set(all.map((r) => PRINTS.get(r.id.toUpperCase())?.card.id).filter(Boolean)).size;
  $("#totals").innerHTML = `<span><b>${copies}</b> card${copies === 1 ? "" : "s"}</span><span><b>${cards}</b> different</span><span><b>${all.length}</b> printing${all.length === 1 ? "" : "s"}</span>`;
  // a set, counted in printings, and so are its links: what they open is as many as they say
  const tile = (name, list, set) => {
    const q = `${set} ${IN_MINE}`.trim(), have = list.filter((r) => COLL.n(r.p.id)).length, spare = list.filter((r) => COLL.n(r.p.id) > KEEP.limit(r)).length;
    return `<div class="set-tile"><a class="main" href="${search(`${q} ownp>=1`.trim())}"><b>${esc(name)}</b><span class="n"><b>${have}</b> / ${list.length}</span><span class="bar"><i style="width:${list.length ? 100 * have / list.length : 0}%"></i></span></a>
      <span class="more"><a href="${search(set ? q : `${q} ownp>=0`.trim())}">All</a>${have < list.length ? `<a href="${search(`${q} ownp:0`.trim())}">${list.length - have} missing</a>` : ""}${spare ? `<a href="${search(`${q} sparep>=1`.trim())}">${spare} with spares</a>` : ""}</span>
      ${MY_LANGS.length > 1 ? `<span class="more langs">${MY_LANGS.map((l) => langLink(l, list, set)).join("")}</span>` : ""}</div>`;
  };
  $("#sets").innerHTML = tile("Every set", [...BY_SET.values()].flat(), "") + SET_LIST.map((s) => tile(setName(s), BY_SET.get(s), `set:${s.toLowerCase()}`)).join("");
}

const showOrder = () => { $("#order").textContent = `↕ ${levelsText(parseLevels(fileOrder()), false)}`; };
$("#order").onclick = orderSheet;
STORE.on((kinds) => { if (kinds.has("pref")) showOrder(); });
showOrder();
showAs();

// ---------- copies counted as a version their printing doesn't exist in ----------

function foilNote() {
  let dismissed = [];
  try { dismissed = JSON.parse(localStorage.getItem("rb-foil-ok")) || []; } catch { /* */ }
  const wrong = wrongFoils().filter((x) => !dismissed.includes(`${x.id} ${x.from}`)), n = wrong.reduce((s, x) => s + x.n, 0);
  const box = $("#foil-note");
  box.hidden = !n;
  if (!n) return;
  box.innerHTML = `<span><b>${n}</b> cop${n === 1 ? "y is" : "ies are"} counted as a version that isn't made, mostly foil-only cards as non-foil.</span><button type="button" class="btn text leave">Leave them</button><button type="button" class="btn tonal fix">Correct them</button>`;
  $(".leave", box).onclick = () => { remember("rb-foil-ok", JSON.stringify([...dismissed, ...wrong.map((x) => `${x.id} ${x.from}`)])); foilNote(); };
  $(".fix", box).onclick = () => {
    logged("edit", `${n} cop${n === 1 ? "y" : "ies"} corrected to the version that's made`, () => { for (const x of wrong) { COLL.add(x.id, x.n, x.to); COLL.add(x.id, -x.n, x.from); } }, { then: totals, say: `${n} corrected` });
  };
}

// ---------- Add ----------

// what was just scanned, until it's filed in the box: the list in filing order, to tick off (FILE in timeline.js, FILING in collection.js)
const toFile = FILE.get;
function showFile() {
  const n = toFile().items.reduce((s, i) => s + i.n, 0);
  $("#file").hidden = !n;
  $("#file").textContent = `File ${n}`;
}
// do it, keep it on the timeline, and offer to undo it; then() after either
function logged(kind, text, fn, { then = () => {}, say = text } = {}) {
  const k = TIMELINE.record(kind, text, fn);
  showFile();
  then();
  if (k && say) toast(say, { undo: () => { TIMELINE.toggle(k, true); showFile(); then(); } });
  return k;
}
const copies = (n, what = "") => `${n} ${what}${what ? " " : ""}cop${n === 1 ? "y" : "ies"}`;
// {zh: 2, foil: 1} -> "2 Chinese and 1 English foil"
const verList = (counts) => Object.entries(counts).map(([v, n]) => `${n} ${VERSIONS[v]}`).join(" and ");
const cardRow = (x, { key, small, tick = "", pressed = false }) => `<button type="button" class="list-row" data-k="${esc(key)}" aria-pressed="${pressed}">${langImg(x.p, langOf(x.ver)) ? `<img src="${esc(sized(langImg(x.p, langOf(x.ver))))}" alt="" loading="lazy" draggable="false">` : ""}<span class="txt"><b>${x.n > 1 ? `${x.n}× ` : ""}${esc(x.card.name)} <small>${esc(x.id)} · ${VERSIONS[x.ver || ""]}</small></b>${small}</span>${tick ? `<span class="tick" aria-hidden="true">${tick}</span>` : ""}</button>`;
// the rows of a list, [[key, html, cls]], keeping those that stay as they are, so pictures don't flash and the list
// doesn't jump
function drawRows(ul, rows) {
  const scroller = ul.closest(".sheet-body"), top = scroller.scrollTop, old = new Map([...ul.children].map((li) => [li.dataset.row, li]));
  const focus = [...ul.children].findIndex((li) => li.contains(document.activeElement));
  ul.replaceChildren(...rows.map(([key, html, cls = ""]) => {
    let li = old.get(key);
    if (!li || li.html !== html) { li = document.createElement("li"); li.dataset.row = key; li.html = html; li.innerHTML = html; }
    li.className = cls;
    return li;
  }));
  scroller.scrollTop = top;
  if (focus >= 0) [...ul.children].slice(focus).map((li) => $("button", li)).find(Boolean)?.focus({ preventScroll: true });
}

// n copies of a version, corrected: which printing, how many of which version, and whether every copy is kept.
// onSave(printing id, {ver: n}). guess: only what's on the filing list
function editCopies({ id, n, ver, guess }, onSave) {
  const { card } = PRINTS.get(id.toUpperCase());
  let to = id, counts = { [ver || ""]: n };
  const d = sheet({ title: card.name, html: `<form>
    ${guess ? `<p class="note">${esc(id)}</p>` : card.printings.length > 1 ? `<label class="field"><span>Printing</span><select name="printing">${card.printings.map((p) => `<option value="${esc(p.id)}"${p.id === id ? " selected" : ""}>${esc(p.id)}${p.kind ? ` · ${esc(p.kind)}` : ""}</option>`).join("")}</select></label>` : `<p class="note">${esc(id)}</p>`}
    <div class="edit-vers"></div>
    <div><label class="chip-check keep"><input type="checkbox" name="keep"${KEEP.all(card) ? " checked" : ""}><span>Keep every copy</span></label></div>
    <div class="row end"><button type="button" class="btn text danger-text gone">Take off</button><button class="btn filled">Save</button></div></form>` });
  const f = $("form", d), read = () => { for (const i of f.querySelectorAll(".edit-vers input")) counts[i.name.slice(1)] = Math.max(0, parseInt(i.value) || 0); };
  const draw = () => {
    const langs = [...new Set([...myLangs(), ...Object.keys(counts).filter((v) => counts[v]).map(langOf)])];
    const vers = langs.flatMap((l) => [verOf(l), verOf(l, true)]).filter((v) => counts[v] || autoVer(to, v) === v);
    $(".edit-vers", d).innerHTML = vers.map((v) => `<div><span>${VERSIONS[v]}</span>${stepper(`v${v}`, counts[v] || 0, { label: VERSIONS[v] })}</div>`).join("");
  };
  draw();
  f.printing?.addEventListener("change", () => {
    read();
    const fixed = PRINTS.get(to.toUpperCase()).p.foil, moved = {};
    to = f.printing.value;
    for (const [v, c] of Object.entries(counts)) if (c) { const x = autoVer(to, verOf(langOf(v), fixed ? isFoil(addAs) : isFoil(v))); moved[x] = (moved[x] || 0) + c; }
    counts = moved;
    draw();
  });
  const done = () => { if (f.keep.checked !== KEEP.all(card)) KEEP.setAll(card, f.keep.checked); d.close(); onSave(to, Object.fromEntries(Object.entries(counts).filter(([, c]) => c))); };
  f.onsubmit = (e) => { e.preventDefault(); read(); done(); };
  $(".gone", d).onclick = () => { counts = {}; done(); };
}

// "2× Jinx: English → 1 English and 1 Chinese"
function editText(was, to, counts) {
  const name = (id) => PRINTS.get(id.toUpperCase())?.card.name || id;
  return `${was.n > 1 ? `${was.n}× ` : ""}${name(was.id)}${to === was.id ? "" : ` (${was.id} → ${to})`}: ${VERSIONS[was.ver || ""]} → ${Object.keys(counts).length ? verList(counts) : "taken off"}`;
}

function fileSheet() {
  const f = toFile();
  let rows = new Map(); // key -> {item, aside} | {done}
  const d = sheet({ title: "File these", cls: "wide tall", onClose: showFile, html: `<ul class="file-list"></ul><div class="row end all-row"><button type="button" class="btn text all">All filed</button></div>` });
  const ul = $(".file-list", d);
  function draw() {
    rows = new Map();
    const list = [], s = sortOut(f.items), part = (i, aside, n) => ({ item: i, id: i.id, ver: i.ver, guess: i.guess, n, aside });
    const into = filing(f.items.flatMap((i, k) => (s[k].box ? [{ ...part(i, false, s[k].box), out: s[k].out }] : [])), boxedIds(f.items));
    const aside = filing(f.items.flatMap((i, k) => (s[k].aside ? [{ ...part(i, true, s[k].aside), out: s[k].box ? {} : s[k].out }] : [])), []);
    let last = "";
    const add = (x, head, small) => {
      const key = `${x.id} ${x.ver || ""} ${x.aside ? "aside" : "box"} ${x.guess ? "guess" : ""}`;
      if (x.guess) small += `<small class="guess">how many is a guess: you have ${verList(Object.fromEntries(Object.keys(VERSIONS).map((v) => [v, COLL.v(x.id, v)]).filter(([, n]) => n)))}</small>`;
      const out = Object.keys(x.out).length ? `<small class="take-out">take out ${verList(x.out)}</small>` : "";
      if (head !== last) list.push([`head ${head}`, head, "pile-head"]);
      last = head;
      rows.set(key, x);
      list.push([key, cardRow(x, { key, small: small + out, tick: "✓" })]);
    };
    for (const x of into) add(x, pileOf(x.card, x.p), `<small class="place">${placeText(x)}</small>`);
    for (const x of aside) add(x, "<b>Spares</b> · put aside", "");
    if (!list.length) list.push(["none", "Everything is filed.", "empty"]);
    if (f.done.length) list.push(["head done", `<b>Filed</b> · ${f.done.reduce((n, x) => n + x.n, 0)}`, "pile-head"]);
    for (const x of f.done) {
      const hit = PRINTS.get(x.id.toUpperCase());
      if (!hit) continue;
      rows.set(x.k, { done: x });
      list.push([x.k, cardRow({ ...x, ...hit }, { key: x.k, small: x.aside ? `<small class="place">spare</small>` : "", tick: "✓", pressed: true })]);
    }
    $(".all", d).disabled = !f.items.length;
    drawRows(ul, list);
  }
  // f is kept by the handlers: what undo brings back goes into it
  const then = () => { Object.assign(f, toFile()); draw(); };
  const save = (fn) => () => { fn(); FILE.set(f); };
  ul.addEventListener("click", (e) => {
    const x = rows.get(e.target.closest("[data-k]")?.dataset.k);
    if (!x) return;
    if (x.done) { // undoes the tick
      const e = TIMELINE.ofTick(x.done.k);
      if (e) TIMELINE.toggle(e.k); else save(() => FILING.untick(f, x.done))();
      showFile();
      return then();
    }
    logged("tick", `${x.n > 1 ? `${x.n}× ` : ""}${x.card.name} ${x.aside ? "put aside" : "filed"}`, save(() => FILING.tick(f, x.item, x.aside)), { then });
  });
  onHold(ul, "[data-k]", (el) => {
    const x = rows.get(el.dataset.k);
    if (!x) return;
    const from = x.done || x, was = { id: from.id, n: from.n, ver: from.ver || "", guess: !!from.guess };
    editCopies(was, (to, counts) => {
      const same = to === was.id && Object.keys(counts).length === 1 && counts[was.ver] === was.n;
      if (same) return draw(); // maybe kept now, so not a spare
      if (x.done && TIMELINE.ofTick(x.done.k)) { // its tick is undone, then it's changed
        TIMELINE.toggle(TIMELINE.ofTick(x.done.k).k);
        Object.assign(f, toFile());
      } else if (x.done) save(() => FILING.untick(f, x.done))();
      logged("edit", editText(was, to, counts), save(() => FILING.edit(f, was, to, counts)), { then, say: !Object.keys(counts).length ? "Taken off" : x.done ? "Changed, to be filed again" : "Changed" });
    });
  });
  $(".all", d).onclick = async () => {
    const n = f.items.reduce((s, i) => s + i.n, 0);
    if (!(await ask(`Are all ${n} in the box or put aside? The list is emptied.`, { yes: "All filed" }))) return;
    d.close();
    logged("file", `All filed: ${n} card${n === 1 ? "" : "s"}`, save(() => {
      for (let i; (i = f.items[0]); ) if (!FILING.tick(f, i, false) && !FILING.tick(f, i, true)) f.items.shift();
      f.done = [];
    }));
  };
  draw();
}
$("#file").onclick = fileSheet;
showFile();

// ---------- spares ----------

// what is beyond a playset: still in the box, put aside, or aside and wanted back
let sparesTimer;
function showSpares() {
  clearTimeout(sparesTimer);
  sparesTimer = setTimeout(() => {
    const { out, aside } = spares(toFile().items), n = [...out, ...aside].reduce((s, x) => s + x.n, 0);
    $("#spares").hidden = !n;
    $("#spares").textContent = `${n} spare${n === 1 ? "" : "s"}`;
  }, 60);
}
function sparesSheet() {
  const size = S.playset || {};
  const d = sheet({ title: "Spares", cls: "wide tall", html: `<form>${seg("Keep first", "first", [["foil", "Foils"], ["plain", "Non-foils"]], KEEP.foilFirst() ? "foil" : "plain")}</form>
    <ul class="file-list"></ul><div class="row end sticky"><button type="button" class="btn tonal copy">Copy the list</button></div>` });
  const ul = $(".file-list", d);
  let rows = new Map(), r;
  const total = (l) => l.reduce((n, x) => n + x.n, 0);
  function draw() {
    r = spares(toFile().items);
    rows = new Map();
    const list = [];
    for (const [kind, head] of [["out", "Take out of the box"], ["back", "Put back in the box"], ["aside", "Put aside"]]) {
      if (!r[kind].length) continue;
      list.push([`head ${kind}`, `<span><b>${head}</b> · ${total(r[kind])}</span>${kind === "aside" ? "" : `<button type="button" class="btn text every" data-kind="${kind}">All done</button>`}`, "pile-head"]);
      for (const x of r[kind]) {
        const key = `${kind} ${x.id} ${x.ver}`;
        rows.set(key, { ...x, kind });
        list.push([key, cardRow(x, { key, small: "", tick: kind === "aside" ? "" : "✓" })]);
      }
    }
    if (!list.length) list.push(["none", "No spares.", "empty"]);
    $(".copy", d).disabled = !r.aside.length && !r.out.length;
    drawRows(ul, list);
  }
  const move = (list, kind) => {
    const what = list.length === 1 ? `${list[0].n > 1 ? `${list[0].n}× ` : ""}${list[0].card.name}` : copies(total(list));
    logged("spares", `${what} ${kind === "out" ? "taken out, put aside" : "put back in the box"}`, () => { for (const x of list) ASIDE.add(x.id, x.ver, kind === "out" ? x.n : -x.n); }, { then: draw });
  };
  ul.addEventListener("click", (e) => {
    const all = e.target.closest(".every"), x = rows.get(e.target.closest("[data-k]")?.dataset.k);
    if (all) return move(r[all.dataset.kind], all.dataset.kind);
    if (x && x.kind !== "aside") move([x], x.kind);
  });
  onHold(ul, "[data-k]", (el) => {
    const x = rows.get(el.dataset.k);
    if (x) editCopies(x, (to, counts) => {
      if (to === x.id && Object.keys(counts).length === 1 && counts[x.ver] === x.n) return draw();
      const aside = x.kind !== "out";
      logged("edit", editText(x, to, counts), () => {
        if (aside) ASIDE.add(x.id, x.ver, -x.n);
        COLL.add(x.id, -x.n, x.ver);
        for (const [v, c] of Object.entries(counts)) { COLL.add(to, c, v); if (aside) ASIDE.add(to, v, c); }
      }, { then: draw, say: Object.keys(counts).length ? "Changed" : "Taken off" });
    });
  });
  $("form", d).addEventListener("change", (e) => { KEEP.setFoilFirst(e.target.value === "foil"); draw(); });
  // as "Paste a list" reads it; what's aside, and what's beyond a playset but still in the box
  $(".copy", d).onclick = async () => {
    const sum = new Map();
    for (const x of [...r.aside, ...r.out]) { const k = `${x.id} ${x.ver}`, o = sum.get(k); if (o) o.n += x.n; else sum.set(k, { ...x }); }
    const text = [...sum.values()].map((x) => `${x.n} ${x.card.name} (${x.id})${langOf(x.ver) === "en" ? "" : ` ${langOf(x.ver)}`}${isFoil(x.ver) ? " foil" : ""}`).join("\n");
    try { await navigator.clipboard.writeText(text); toast("Copied"); } catch { toast("Couldn't copy"); }
  };
  draw();
}
$("#spares").onclick = sparesSheet;

// ---------- the timeline ----------

function timelineSheet() {
  const d = sheet({ title: "Timeline", cls: "wide tall", onClose: showFile, html: `<ul class="file-list timeline"></ul>` });
  const ul = $(".file-list", d), day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }), time = (t) => new Date(t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const unfolded = new Set();
  const nameOf = (id) => PRINTS.get(id.toUpperCase())?.card.name || id;
  const text = (e) => e.text || Object.entries(e.d.coll || {}).map(([id, c]) => `${Object.entries(c).map(([v, n]) => `${n > 0 ? "+" : "−"}${Math.abs(n)} ${VERSIONS[v]}`).join(", ")} · ${nameOf(id)}`).join("; ") || "Counts changed";
  const row = (e, cls = "") => [e.k, `<div class="event"><span class="txt"><b>${esc(text(e))}</b><small>${time(e.at)}${e.undone ? " · undone" : ""}</small></span><button type="button" class="btn ${e.undone ? "text" : "tonal"}" data-toggle="${esc(e.k)}">${e.undone ? "Do again" : "Undo"}</button></div>`, `${cls}${e.undone ? " undone" : ""}`];
  function draw() {
    const list = [], all = TIMELINE.all().reverse();
    let last = "";
    const head = (t) => { if (day(t) !== last) list.push([`day ${(last = day(t))}`, `<b>${esc(last)}</b>`, "pile-head"]); };
    for (let i = 0; i < all.length; ) {
      const e = all[i];
      head(e.at);
      // cards ticked one after another are one line, to unfold
      let j = i;
      while (e.kind === "tick" && all[j]?.kind === "tick" && day(all[j].at) === last && (j === i || all[j - 1].at - all[j].at < 30 * 60e3)) j++;
      if (j - i < 3) { list.push(row(e)); i++; continue; }
      const run = all.slice(i, j), key = `run ${run.at(-1).k}`, on = unfolded.has(key);
      list.push([key, `<button type="button" class="list-row" data-run="${esc(key)}" aria-expanded="${on}"><span class="txt"><b>${run.length} filed or put aside</b><small>${time(run.at(-1).at)} – ${time(run[0].at)}</small></span><span aria-hidden="true">${on ? "⌃" : "⌄"}</span></button>`]);
      if (on) for (const x of run) list.push(row(x, "in-run"));
      i = j;
    }
    if (!list.length) list.push(["none", "Nothing yet.", "empty"]);
    drawRows(ul, list);
  }
  ul.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const { toggle, run } = b.dataset;
    if (toggle) { TIMELINE.toggle(toggle); showFile(); draw(); }
    if (run) { if (!unfolded.delete(run)) unfolded.add(run); draw(); }
  });
  draw();
}
$("#timeline").onclick = timelineSheet;

// Changes to the collection that also go on the filing list: cards added are to be filed; copies that turn out to be
// others (fix, from: what they were) or are gone (off) change on the list too, as far as they are still on it
function takeIn({ add = [], fix = [], off = [] }) {
  // what an earlier batch still has to file stays on the list
  const f = { items: toFile().items, done: add.length ? [] : toFile().done };
  for (const x of [...fix, ...off]) {
    const was = x.from || x, listed = Math.min(x.n, f.items.find((i) => i.id === was.id && (i.ver || "") === was.ver && !i.guess)?.n || 0), n = x.n - listed;
    if (listed) FILING.edit(f, { id: was.id, n: listed, ver: was.ver }, x.id, x.from ? { [x.ver]: listed } : {});
    if (n) COLL.add(was.id, -n, was.ver);
    if (n && x.from) COLL.add(x.id, n, x.ver);
  }
  COLL.apply(add);
  for (const i of add) FILING.put(f, i);
  FILE.set(f);
}
const openScan = initScan((items) => {
  const n = items.reduce((s, i) => s + i.n, 0);
  TIMELINE.record("add", `Scanned ${n} card${n === 1 ? "" : "s"}`, () => takeIn({ add: items }));
  showFile();
}, () => toFile().items);
let lastSet = null;
$("#add").onclick = () => {
  const d = sheet({ title: "Add cards", cls: "add-sheet", html: `
    ${rift ? `<a class="list-row" href="https://openrift.app/scan" target="_blank" rel="noopener"><span class="lead" aria-hidden="true">📷</span><span><b>Scan on OpenRift ↗</b><small>back here, what's new there can be added</small></span></a>` : ""}
    <button type="button" class="list-row scan"><span class="lead" aria-hidden="true">📷</span><span><b>Scan</b></span></button>
    <button type="button" class="list-row quick"><span class="lead" aria-hidden="true">⌨</span><span><b>Quick entry</b></span></button>
    <button type="button" class="list-row paste"><span class="lead" aria-hidden="true">📋</span><span><b>Paste a list</b></span></button>` });
  const go = (cls, fn) => { $(cls, d).onclick = () => { d.close(); fn(); }; };
  go(".scan", openScan); go(".quick", quickEntry); go(".paste", pasteList);
};

// one printing per Enter; a number alone reuses the last set
function quickEntry() {
  const d = sheet({ title: "Quick entry", html: `<form><label class="field"><span>Set and number</span><input name="e" class="mono" placeholder="ogn 42 · 42 · -ogn 42 · ogn 42 zh foil · OGN-042a x2" spellcheck="false" autocomplete="off" autocapitalize="off" enterkeyhint="done"></label></form>
    <div class="entry-out" aria-live="polite"></div>` });
  const out = $(".entry-out", d), inp = $("input", d);
  inp.focus();
  $("form", d).onsubmit = (ev) => {
    ev.preventDefault();
    const e = parseEntry(inp.value, lastSet);
    if (e.error != null) { if (e.error) out.innerHTML = `<p class="err">${esc(e.error)}</p>`; return; }
    const ver = e.ver ?? autoVer(e.id, addAs), before = COLL.n(e.id), k = TIMELINE.record("add", `${e.n > 0 ? "+" : "−"}${Math.abs(e.n)} ${VERSIONS[ver]} · ${e.card.name}`, () => COLL.add(e.id, e.n, ver)), n = COLL.n(e.id), src = sized(langImg(e.p, langOf(ver))) || imgSrc({ p: e.p, printings: e.card.printings });
    lastSet = e.set;
    inp.value = "";
    out.innerHTML = `<div class="entered">${src ? `<img src="${esc(src)}" alt="">` : ""}<span><b>${esc(e.card.name)}</b><small>${esc(e.id)}${e.p.kind ? ` · ${esc(e.p.kind)}` : ""} · ${VERSIONS[ver]}</small><span class="now">${n - before > 0 ? "+" : ""}${n - before} · you have <b>${n}</b></span></span><button type="button" class="btn tonal">Undo</button></div>`;
    $("button", out).onclick = () => { if (k) TIMELINE.toggle(k, true); out.innerHTML = `<p class="note">Undone: ${esc(e.card.name)}</p>`; inp.focus(); };
  };
}

// text: a file's, dropped or opened
function pasteList(text = "") {
  const d = sheet({ title: "Paste a list", cls: "wide paste-sheet", html: `<form>
    <label class="btn tonal file-btn">📂 Open a file<input type="file" name="file" accept=".csv,.txt,text/csv,text/plain" hidden></label>
    <textarea name="t" rows="7" class="mono" spellcheck="false" autocomplete="off" aria-label="The list" placeholder="ogn 42 3&#10;OGN-042a zh foil&#10;3 Jinx, Demolitionist&#10;a CSV export, or a deck code"></textarea>
    ${seg("Counts", "mode", [["add", "Add to mine"], ["set", "Replace mine"]], "add")}
    <div class="pv"></div>
    <div class="row end"><button class="btn filled" disabled>Apply</button></div></form>` });
  const f = $("form", d);
  f.t.value = text;
  let pasted = null, t;
  const preview = () => {
    pasted = parseBulk(f.t.value);
    const replace = f.mode.value === "set", { items, problems } = pasted;
    $(".pv", d).innerHTML = (problems.length ? `<ul class="problems">${problems.slice(0, 20).map((p) => `<li>${esc(p)}</li>`).join("")}${problems.length > 20 ? `<li>… ${problems.length - 20} more</li>` : ""}</ul>` : "")
      + (items.length ? `<p>${items.length} printings, ${items.reduce((n, i) => n + i.n, 0)} cards</p><table class="gf-table">${items.map((i) => {
        const now = replace && i.ver == null ? COLL.n(i.id) : COLL.v(i.id, i.ver ?? autoVer(i.id)), after = Math.max(0, replace ? i.n : now + i.n);
        return `<tr><td>${esc(i.card.name)} <small>${esc(i.id)}${i.ver ? ` · ${VERSIONS[i.ver]}` : ""}</small></td><td class="n">${now} → <b>${after}</b></td></tr>`;
      }).join("")}</table>` : "");
    $(".btn.filled", d).disabled = !items.length;
  };
  f.t.oninput = () => { clearTimeout(t); t = setTimeout(preview, 250); };
  f.file.onchange = async () => { const file = f.file.files[0]; if (file) { f.t.value = await file.text(); preview(); } };
  d.fill = (s) => { f.t.value = s; preview(); }; // a file dropped while it's open
  if (text) preview();
  f.addEventListener("change", preview);
  f.onsubmit = (e) => {
    e.preventDefault();
    clearTimeout(t);
    preview();
    if (!pasted.items.length) return;
    d.close();
    logged("add", `${pasted.items.length} printing${pasted.items.length === 1 ? "" : "s"} ${f.mode.value === "set" ? "set" : "added"} from a list`, () => COLL.apply(pasted.items, f.mode.value));
  };
  f.t.focus();
}

STORE.on((kinds) => { if (kinds.has("coll")) { totals(); foilNote(); } if (["coll", "aside", "keep"].some((k) => kinds.has(k))) showSpares(); });

$("#synced").textContent = `${CARDS.length} cards · synced ${synced.slice(0, 10)}`;
totals();
foilNote();
showSpares();

// ---------- new on OpenRift (rift.js) ----------
// Asked when the page opens or is shown again, as after scanning there. The button says what's new; nothing is added
// until it's said so on the sheet.

let rift = null, riftError = "", riftAt = 0; // RIFT.check's last answer
const totalOf = (l) => l.reduce((s, x) => s + x.n, 0);
async function checkRift() {
  if (document.hidden || Date.now() - riftAt < 5000) return;
  riftAt = Date.now();
  try { rift = await RIFT.check(); riftError = ""; } catch (e) { if (e.status === 409) riftError = e.message; } // a refused key is said; offline, the next time tells
  showRift();
}
function showRift() {
  if (rift && window.OPENRIFT) Object.assign(rift, RIFT.news(rift.counts));
  const n = rift ? totalOf(rift.add) : 0, m = rift ? totalOf(rift.fix) + totalOf(rift.off) : 0, b = $("#rift");
  b.hidden = !n && !m && !riftError;
  b.className = `btn ${n ? "filled" : "tonal"}`;
  b.textContent = riftError && !n && !m ? "⚠ OpenRift" : n ? `${n} new on OpenRift` : `${m} changed on OpenRift`;
}
function newsSheet() {
  if (!rift || (!rift.add.length && !rift.fix.length && !rift.off.length)) return toast(riftError || "Nothing new");
  const d = sheet({ title: "From OpenRift", cls: "wide rift-sheet", onClose: () => stop(), html: `<div class="news"></div>
    <div class="row end sticky"><button type="button" class="btn text all">Compare all</button><button type="button" class="btn filled take"></button></div>` });
  const box = $(".news", d), take = $(".take", d);
  let rows = [];
  const pic = (x) => { const h = PRINTS.get(x.id.toUpperCase()), src = langImg(h.p, langOf(x.ver)); return src ? `<img src="${esc(sized(src, "120w"))}" alt="" loading="lazy">` : `<span class="noimg"></span>`; };
  const part = (kind, title, on, small = () => "") => (!rift[kind].length ? "" : `<h3>${title} <small>${totalOf(rift[kind])}</small></h3><ul class="rift-rows pics">${rift[kind].map((x) => {
    rows.push({ ...x, kind });
    const { card, p } = PRINTS.get(x.id.toUpperCase());
    return `<li><label><input type="checkbox" data-i="${rows.length - 1}"${on ? " checked" : ""}>${pic(x)}<span class="nm">${esc(card.name)} <small>${esc(x.id)}${p.kind ? ` · ${esc(p.kind)}` : ""} · ${small(x) || esc(VERSIONS[x.ver])}</small></span><b class="n">${x.n}</b></label></li>`;
  }).join("")}</ul>`);
  const was = (x) => `${x.from.id === x.id ? "" : `${esc(x.from.id)} `}${esc(VERSIONS[x.from.ver])} → ${esc(VERSIONS[x.ver])}`;
  function draw() {
    rows = [];
    box.innerHTML = `${part("add", "New", true)}${part("fix", "Changed there", true, was)}${part("off", "Taken off there: tick to take off here too", false)}
      <p class="note skip" hidden>What isn't ticked isn't offered again. "Compare all" still has it.</p>
      ${rift.other ? `<p class="note">${rift.other} more in printings this page doesn't know yet: they come with the next card update.</p>` : ""}`;
    if (!rows.length) return d.close();
    label();
  }
  const picked = (on = true) => rows.filter((_, i) => $(`[data-i="${i}"]`, box).checked === on);
  const label = () => {
    const l = picked(), n = totalOf(l.filter((x) => x.kind === "add")), m = totalOf(l) - n;
    take.textContent = !l.length ? (rows.every((x) => x.kind === "off") ? "Keep them here" : "Skip them") : [n ? `Add ${n}` : "", m ? `${n ? "change" : "Change"} ${m}` : ""].filter(Boolean).join(", ");
    $(".skip", box).hidden = !picked(false).some((x) => x.kind !== "off");
  };
  box.onchange = label;
  const deltas = (l) => { const s = {}; for (const { delta } of l) for (const [or, n] of Object.entries(delta)) s[or] = (s[or] || 0) + n; return s; };
  take.onclick = () => {
    const l = picked(), rest = picked(false), by = (kind) => l.filter((x) => x.kind === kind), n = totalOf(by("add")), m = totalOf(l) - n;
    stop();
    d.close();
    RIFT.saw(deltas(rest));
    const text = [n ? `${n} card${n === 1 ? "" : "s"} added` : "", m ? `${m} changed` : ""].filter(Boolean).join(", ");
    if (l.length) logged("add", `From OpenRift: ${text}`, () => { takeIn({ add: by("add"), fix: by("fix"), off: by("off") }); RIFT.saw(deltas(l)); }, { say: n ? `${text}, to be filed` : text });
  };
  $(".all", d).onclick = () => { d.close(); riftSheet(); };
  // taken in by another tab or device meanwhile
  const stop = STORE.on((kinds) => { if (kinds.has("rift") || kinds.has("coll")) { showRift(); draw(); } });
  draw();
}
$("#rift").onclick = newsSheet;
STORE.on((kinds) => { if (kinds.has("rift") || kinds.has("coll")) showRift(); });
document.addEventListener("visibilitychange", checkRift);
checkRift();

// ---------- against OpenRift (rift.js): collection.html#openrift ----------

async function riftSheet() {
  const d = sheet({ title: "OpenRift", cls: "wide rift-sheet", html: `<p class="note">Reading your collection on OpenRift…</p>` });
  const body = $(".sheet-body", d), say = (t) => { body.innerHTML = `<p class="note">${esc(t)}</p>`; };
  let left = []; // batches not sent yet, kept for another try
  // data-i: to send, data-t: to add here
  const row = (x, i, tick) => {
    const h = PRINTS.get(x.id.toUpperCase()), text = `<span class="nm">${esc(h?.card.name || x.id)} <small>${esc(x.id)} · ${esc(VERSIONS[x.ver])}</small></span><b class="n">${x.n}</b>`;
    return `<li>${i == null ? text : `<label><input type="checkbox" data-${tick}="${i}" checked>${text}</label>`}</li>`;
  };
  const part = (title, note, list, { tick = "", open = false, more = "" } = {}) => (list.length ? `<details class="${tick || ""}"${open ? " open" : ""}><summary>${title} <small>${list.reduce((s, x) => s + x.n, 0)}</small></summary>${note ? `<p class="note">${note}</p>` : ""}<ul class="rift-rows">${list.map((x, i) => row(x, tick ? i : null, tick)).join("")}</ul>${more}</details>` : "");
  async function load() {
    let c, counts;
    try {
      const st = await RIFT.status();
      if (!st) return say(SYNC.state().status === "local" ? "Log in first: the server keeps the OpenRift key." : "This server has no OpenRift connection yet.");
      if (!st.key) return say("No OpenRift key yet: add one in the account sheet (the button at the top right).");
      const [r] = await Promise.all([SYNC.call("GET", "/openrift/copies?fresh=1"), RIFT.ids()]);
      c = RIFT.compare(counts = r.counts);
    } catch (e) { return say(e.message); }
    // there but maybe a card here in another version: what of more isn't in take
    const rest = c.more.map((x) => ({ ...x, n: x.n - (c.take.find((t) => t.id === x.id && t.ver === x.ver)?.n || 0) })).filter((x) => x.n);
    const equal = !["send", "unsure", "stuck", "more"].some((k) => c[k].length);
    body.innerHTML = `<p><b>${c.same}</b> cop${c.same === 1 ? "y" : "ies"} the same in both.${equal ? " Nothing differs." : ""}</p>
      ${part("Only here", "", c.send, { tick: "i", open: true })}
      ${part("Only on OpenRift", "", c.take, { tick: "t", open: true })}
      ${part("Maybe the same card", "OpenRift has as many of the card, in another version or printing. Correct it here or there; these aren't sent.", c.unsure, { more: rest.length ? `<p class="note">There:</p><ul class="rift-rows">${rest.map((x) => row(x)).join("")}</ul>` : "" })}
      ${part("Not on OpenRift's list", "OpenRift has no such printing.", c.stuck)}
      ${c.other ? `<p class="note">${c.other} more on OpenRift in printings this page doesn't have.</p>` : ""}
      ${c.send.length || c.take.length ? `<div class="row end sticky">${c.take.length ? `<button type="button" class="btn tonal take"></button>` : ""}${c.send.length ? `<button type="button" class="btn filled send"></button>` : ""}</div>` : ""}`;
    const b = $(".send", body) || document.createElement("button"), t = $(".take", body), total = totalOf;
    const picked = () => [...body.querySelectorAll("[data-i]:checked")].map((x) => c.send[x.dataset.i]), here = () => [...body.querySelectorAll("[data-t]:checked")].map((x) => c.take[x.dataset.t]);
    const label = () => {
      const n = total(picked());
      b.textContent = `Send ${n} to OpenRift's Inbox`; b.disabled = !n;
      if (t) { const k = total(here()); t.textContent = `Add ${k} here`; t.disabled = !k; }
    };
    if (t) t.onclick = async () => {
      const l = here(), n = total(l);
      logged("add", `From OpenRift: ${n} card${n === 1 ? "" : "s"} added`, () => { takeIn({ add: l }); RIFT.saw(RIFT.settled(l, counts)); }, { say: `${n} card${n === 1 ? "" : "s"} added, to be filed` });
      await load();
    };
    label();
    body.onchange = label;
    b.onclick = async () => {
      const n = left.length ? left.reduce((s, x) => s + x.copies.length, 0) : total(picked());
      if (!(await ask(`Add ${copies(n)} to your collection on OpenRift? They land in its Inbox. Nothing changes here.`, { yes: "Send" }))) return;
      if (!left.length) left = RIFT.batches(picked());
      let sent = 0;
      b.disabled = true;
      body.querySelectorAll("[data-i]").forEach((x) => (x.disabled = true)); // a try again sends just these
      try {
        await RIFT.send(left, (k) => { sent += k; b.textContent = `Sent ${sent} of ${n}…`; });
        toast(`${copies(sent)} sent to OpenRift`);
        await load();
      } catch (e) { toast(e.message); b.disabled = false; b.textContent = `Try again (${n - sent} left)`; }
    };
  }
  await load();
}
const riftHash = () => { if (location.hash !== "#openrift") return; history.replaceState(null, "", location.pathname + location.search); riftSheet(); };
window.addEventListener("hashchange", riftHash);
riftHash();

// a list dropped on the page: a CSV (this page's export, Piltover Archive's, OpenRift's) or text, into Paste a list
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
let dragDepth = 0;
document.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; dragDepth++; document.body.setAttribute("data-drop", ""); });
document.addEventListener("dragleave", (e) => { if (!hasFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; document.body.removeAttribute("data-drop"); } });
document.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener("drop", async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  document.body.removeAttribute("data-drop");
  const file = e.dataTransfer.files[0];
  if (!file || file.size > 5e6) return toast("Not a list");
  const text = await file.text(), open = $(".paste-sheet[open]");
  if (open) open.fill(text); else { $("dialog[open]")?.close(); pasteList(text); }
});

// ---------- somebody else's collection, shared with a link (#s/<id>, share.js) ----------

const showOffers = () => { $("#offers").innerHTML = SHARE.offersHtml("coll"); };
$("#share").onclick = () => SHARE.open("coll");
STORE.on((kinds) => { if (kinds.has("sent")) showOffers(); });
showOffers();

// their copies as rows of this page's cards, in filing order: [{r (as the search has it), n, vers: {ver: n}}]
function theirCopies(counts) {
  const by = new Map(EXPANDED.filter((r) => !r.custom).map((r) => [r.p.id, r])), rows = new Map();
  let unknown = 0;
  for (const [id, c] of Object.entries(counts || {})) {
    const r = by.get(PRINTS.get(id.toUpperCase())?.p.id), n = Math.min(9999, Math.round(Number(c?.n)) || 0);
    if (n <= 0) continue;
    if (!r) { unknown += n; continue; }
    const row = rows.get(r.p.id) || { r, n: 0, vers: {} };
    let plain = n;
    for (const [v, k] of Object.entries(c.x || {})) if (v in VERSIONS && k > 0) { const m = Math.min(plain, Math.round(k)); row.vers[v] = (row.vers[v] || 0) + m; plain -= m; }
    if (plain) row.vers[""] = (row.vers[""] || 0) + plain;
    row.n += n;
    rows.set(r.p.id, row);
  }
  return { rows: [...rows.values()].map((x) => ({ x, k: fileKey(x.r) })).sort((a, b) => cmp(a.k, b.k)).map(({ x }) => x), unknown };
}
const theirs = { q: "", spare: false, need: false };
async function sharedColl() {
  const [, key] = location.hash.match(/^#s\/([\w-]+)$/) || [], box = $("#shared"), at = location.hash;
  box.hidden = !key;
  $("main.coll").hidden = !!key;
  if (!key) { document.title = "Riftbound collection"; return; }
  const bar = (more = "") => `<div class="toolbar"><a class="btn tonal" href="#">←<span class="lbl"> Your collection</span></a>${more}</div>`;
  box.innerHTML = `${bar()}<p class="empty">Loading…</p>`;
  const data = await SHARE.get(key);
  if (location.hash !== at) return;
  if (data.kind === "deck") return location.replace(`decks.html#s/${key}`);
  if (data.error) { box.innerHTML = `${bar()}<p class="empty">${esc(data.error)}</p>`; return; }
  const { rows, unknown } = theirCopies(data.counts), spares = data.scope === "spares", what = spares ? "spares" : "collection", title = data.mine ? `Your ${what}, as others see ${spares ? "them" : "it"}` : data.by ? `${data.by}: ${what}` : `Shared ${what}`;
  document.title = title;
  const check = (name, on, label, tip) => `<label class="chip-check" title="${esc(tip)}"><input type="checkbox" name="${name}"${on ? " checked" : ""}><span>${label}</span></label>`;
  box.innerHTML = `${bar(`<form class="row grow find-form"><input type="search" name="q" class="grow" placeholder="Search, e.g. d:fury t:unit" aria-label="Search" autocomplete="off" spellcheck="false" value="${esc(theirs.q)}">
      ${spares ? "" : check("spare", theirs.spare, "Spares", "What they have beyond a playset")}${data.mine ? "" : check("need", theirs.need, "I need", "Cards you have less than a playset of")}</form><button type="button" class="btn tonal" id="copy-list">⧉ Copy list</button>`)}
    <h2>${esc(title)} <small id="their-n"></small></h2><p class="err" role="alert"></p><div id="their-cards"></div>`;
  const f = $("form", box), limit = (r) => (KEEP.always(r) ? Infinity : KEEP.size(r));
  let shown = [];
  function draw() {
    Object.assign(theirs, { q: f.elements.q.value.trim(), spare: !!f.elements.spare?.checked, need: !!f.elements.need?.checked });
    const res = theirs.q ? run(`${theirs.q} show:printings`) : null, hits = res && new Set(res.sections.flatMap((x) => x.rows.map((r) => r.p.id)));
    $(".err", box).textContent = res?.errors?.join(" · ") || "";
    shown = rows.map((x) => (theirs.spare && !spares ? { ...x, n: x.n - limit(x.r) } : x))
      .filter((x) => x.n > 0 && (!hits || hits.has(x.r.p.id)) && (!theirs.need || haveN({ ...x.r, _exp: false }) < KEEP.size(x.r)));
    const n = shown.reduce((k, x) => k + x.n, 0), sets = new Map();
    shown.forEach((x, i) => { const s = x.r.p.set; if (!sets.has(s)) sets.set(s, []); sets.get(s).push([x, i]); });
    $("#their-n").textContent = `${n} card${n === 1 ? "" : "s"}, ${new Set(shown.map((x) => x.r.id)).size} different${unknown && !theirs.q ? ` · ${unknown} not known here yet` : ""}`;
    const tile = ([{ r, n: k, vers }, i]) => {
      const said = Object.entries(vers).filter(([v]) => v).map(([v, m]) => `${m} ${VER_SHORT[v]}`).join(" · "), src = sized(langImg(r.p, langOf(Object.keys(vers)[0])) || r.p.img);
      return `<button type="button" class="card${r.landscape ? " land" : ""}" data-at="${i}" title="${esc(`${r.name} · ${r.p.id} · ${verList(vers)}`)}">${src ? `<img loading="lazy" src="${esc(src)}" alt="${esc(r.name)}">` : `<span class="noimg">${esc(r.name)}</span>`}<span class="have">×${k}${said ? ` <small>${esc(said)}</small>` : ""}</span></button>`;
    };
    $("#their-cards").innerHTML = [...sets].map(([s, list]) => `<h3>${esc(setName(s))} <small>${list.reduce((k, [x]) => k + x.n, 0)}</small></h3><div class="grid" style="--w:150px">${list.map(tile).join("")}</div>`).join("") || `<p class="empty">Nothing here.</p>`;
  }
  let t;
  f.onsubmit = (e) => { e.preventDefault(); draw(); };
  f.oninput = () => { clearTimeout(t); t = setTimeout(draw, 150); };
  $("#their-cards").onclick = (e) => { const b = e.target.closest("[data-at]"); if (b) showCard(shown[b.dataset.at].r, ""); };
  $("#copy-list").onclick = async () => {
    const text = shown.map(({ r, n, vers }) => `${n} ${r.name} (${r.p.id})${Object.keys(vers).some(Boolean) ? ` ${verList(vers)}` : ""}`).join("\n");
    try { await navigator.clipboard.writeText(text); toast(`Copied · ${shown.length} lines`); } catch { toast("Couldn't copy"); }
  };
  draw();
}
addEventListener("hashchange", sharedColl);
sharedColl();
