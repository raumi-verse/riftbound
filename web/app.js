"use strict";
// The search page: results, filter bar, suggestions, wiring, and your counts: with Counts on, or a filter on your
// collection, every tile has − n +. The query engine is query.js, tiles and the card dialog are cardview.js; the
// box (adding, filing, spares) is collection.html.

// ---------- rendering ----------

let view = localStorage.getItem("rb-view") || S.view;
let countsOn = localStorage.getItem("rb-counts") === "on";
// your own cards among the results: asked for, or the deck being built has some (is:custom finds them either way)
let customOn = localStorage.getItem("rb-custom") === "on";
// − n + on the tiles: asked for, or the search is about your collection
const counting = (q = $("#q").value) => countsOn || !!readOwn(q) || OWN_LANG.test(q);
const OWN_LANG = new RegExp(`\\bis:(${Object.values(LANGS).map(([, , word]) => word).join("|")})\\b`, "i");

const COLS = [
  ["name", "Name"], ["champion", "Champion"], ["type", "Type"], ["domain", "Domains"],
  ["energy", "E"], ["might", ICONS.might()], ["power", ICONS.rune()], ["rarity", "Rarity"], ["set", "Set"], [null, "Text"],
];
function listSection(rows, counts = false) {
  return `<table class="list"><thead><tr>${COLS.map(([k, l]) => `<th${k ? ` data-sort="${k}" title="click: sort by this, shift-click: add as next key"` : ""}>${l}</th>`).join("")}</tr></thead><tbody>${rows.map((r, i) => `<tr data-i="${i}" data-id="${esc(r.p.id)}">
    <td class="nm">${counts === "deck" ? `${BUILD.ctl(r)}${BUILD.art(r)}${BUILD.info()} ` : counts ? ownCtl(r.p.id) : ""}${esc(r.name)}${r.role != null ? ` <small class="role">${["L", "C", "S", ""][r.role]}</small>` : ""}${cardBadges(r) ? ` ${cardBadges(r)}` : ""}</td>
    <td>${esc(r.champion || "")}</td>
    <td>${ICONS.type(r.type)} ${esc(r.type)}${r.supertype ? ` <small>${esc(r.supertype)}</small>` : ""}</td>
    <td>${dots(r.domains)}</td>
    <td class="n">${r.energy != null && HAS_STAT.energy(r) ? ICONS.energy(r.energy) : ""}</td><td class="n">${/Unit/.test(r.type) ? r.might ?? "" : ""}</td><td class="n">${powerIcons(r)}</td>
    <td>${ICONS.rarity(r.p.rarity)} ${esc(r.p.rarity)}</td><td>${esc(r.p.set)}&nbsp;${r.p.num ?? ""}</td>
    <td class="tx">${richText(r.text, r)}</td>
    <td class="meta">${[`${ICONS.type(r.type)} ${esc(r.type)}${r.supertype ? ` ${esc(r.supertype)}` : ""}`, esc(r.champion || ""), `${ICONS.rarity(r.p.rarity)} ${esc(r.p.rarity)}`, `${esc(r.p.set)}&nbsp;${r.p.num ?? ""}`].filter(Boolean).join(" · ")}</td></tr>`).join("")}</tbody></table>`;
}

function explain(n, top) {
  if (n.or) { const s = n.or.map((x) => explain(x)).join(' <b class="op">or</b> '); return top ? s : `( ${s} )`; }
  if (n.and) { const s = n.and.map((x) => explain(x)).join(" "); return n.and.length > 1 && !top ? `( ${s} )` : s; }
  if (n.not) return `<b class="op">not</b> ${explain(n.not)}`;
  const text = esc(`${n.f === "any" ? "name/text" : n.f} ${n.op} ${n.v.shown}`);
  return n.at ? `<button type="button" class="chip x" data-drop="${n.at.join(",")}" title="Take this out of the search">${text}<span aria-hidden="true">✕</span></button>` : `<span class="chip">${text}</span>`;
}

// energy 1–12 · avg 4.4 · median 4 · might 0–12 · avg 4.2 · median 4 (90 units)
function statLine(st) {
  const num = (x) => String(Math.round(x * 10) / 10);
  const part = (f, s) => `${f} ${s.min === s.max ? s.min : `${s.min}–${s.max}`} · avg ${num(s.avg)} · median ${num(s.median)}`;
  const parts = Object.entries(st).map(([f, s]) => part(f, s));
  if (!parts.length) return "";
  const n = st.might ? ` (${st.might.n} unit${st.might.n === 1 ? "" : "s"})` : "";
  return `<span class="stats" title="over the cards found, each card once; energy without legends, battlefields and runes, might of units only">${esc(parts.join(" · ") + n)}</span>`;
}

function chips(res) {
  const out = [explain(res.tree, true)];
  for (const h of res.has) out.push(`<span class="chip dir">${h.neg ? "groups without" : "groups with"}: ${esc(h.shown)}</span>`);
  for (const [k, v] of Object.entries(res.dirs)) out.push(`<button type="button" class="chip dir x" data-dropdir="${esc(k)}" title="Take this out of the search">${k}: ${esc(v)}<span aria-hidden="true">✕</span></button>`);
  for (const e of res.errors) out.push(`<span class="chip err">${esc(e)}</span>`);
  $("#stats").innerHTML = statLine(stats(res.sections.flatMap((s) => s.rows)));
  return out.join("");
}

let current = null;
function render() {
  const q = $("#q").value;
  syncFilters(q);
  const res = (current = run(BUILD.on ? BUILD.query(q) : q, view, { custom: customOn || (BUILD.on && BUILD.custom()) })), counts = BUILD.on ? "deck" : counting(q);
  document.body.toggleAttribute("data-counts", counts);
  $("#filters .cnt")?.setAttribute("aria-pressed", countsOn);
  $("#filters .own-cards")?.setAttribute("aria-pressed", customOn);
  $("#chips").innerHTML = chips(res);
  $("#count").textContent = `${res.count} ${res.dirs.show?.startsWith("print") ? "printings" : "cards"}`;
  document.body.dataset.view = res.view;
  $("#view").textContent = res.view === "grid" ? "List view" : "Grid view";
  $("#results").innerHTML = res.sections.map((s, si) => {
    s.rows.forEach((r) => (r._exp = !!res.dirs.show));
    let body;
    if (s.group === "champion" && s.label !== "No champion") {
      // one sub-row per role: legend / champion units / signatures / other
      const byRole = [0, 1, 2, 3].map((role) => s.rows.map((r, i) => [r, i]).filter(([r]) => r.role === role)).filter((x) => x.length);
      body = byRole.map((pairs) => `<div class="role-row" data-s="${si}"><h3>${ROLE_NAMES[pairs[0][0].role]}</h3>${(res.view === "grid" ? gridSection : listSection)(pairs.map(([r]) => r), counts).replace(/data-i="(\d+)"/g, (_, j) => `data-i="${pairs[j][1]}"`)}</div>`).join("");
    } else {
      body = `<div data-s="${si}">${(res.view === "grid" ? gridSection : listSection)(s.rows, counts)}</div>`;
    }
    const head = s.label == null ? "" : `<h2>${s.group === "champion" && s.label !== "No champion" ? qlink(`champ="${s.label}" group:champion`, s.label) : esc(s.label)} <small>${s.rows.length}</small></h2>`;
    return `<section style="--w:${S.cardWidth}px">${head}${body}</section>`;
  }).join("") || `<p class="empty">No cards match.</p>`;
}

// The dialog shows current.sections[si].rows[i]; ←/→ step through the results in page order. A card picked
// from the champion strip is shown in place, the arrows go on from the result it was opened from.
let at = null;
function step(delta) {
  const flat = current.sections.flatMap((s, si) => s.rows.map((_, i) => [si, i]));
  const k = flat.findIndex(([si, i]) => si === at.si && i === at.i);
  const next = flat[k + delta];
  if (next) detail(...next);
}
onStep = step;
function detail(si, i) {
  at = { si, i };
  const flat = current.sections.reduce((n, s, j) => n + (j < si ? s.rows.length : 0), 0) + i;
  showCard(current.sections[si].rows[i], `${flat + 1} / ${current.count}`);
}
// ---------- filter bar ----------

const ENERGIES = ["0", "1", "2", "3", "4", "5", "6", "7+"];
const TYPES = ["legend", "unit", "spell", "gear", "battlefield", "rune"];
const RARITIES = ["common", "uncommon", "rare", "epic", "showcase"];
let domainMode = "any"; // any: d:fury|chaos · all: d:fury,chaos · within: d<=fury,chaos

const allKeywords = [...new Set(CARDS.flatMap(keywords))].sort();
const legendOptions = [...LEGENDS].sort((a, b) => cmp(a.champion + a.name, b.champion + b.name));
// the sort sheet's quick picks, then the usual orders
const SORTS = [["energy,name", "Energy"], ["-energy,name", "Energy ↓"], ["-might,name", "Might ↓"], ["-own,name", "Copies you have ↓"], ["-spare,name", "Spares ↓"]];
// your collection: one of these terms, the select's own
const OWN_TERMS = [["", "any cards"], ["is:owned", "cards you have"], ["is:missing", "cards you don't have"], ["-is:playset", "short of a playset"], ["is:spare", "with spares"],
  ["ownp>=1", "printings you have"], ["ownp:0", "printings you don't have"], ["sparep>=1", "printings with spares"]];
const ownRe = /(^|\s)(-?is:(?:owned|missing|playset|spare)|ownp>=1|ownp:0|sparep>=1)(?=\s|$)/gi;
const readOwn = (q) => (q.match(ownRe) || [""])[0].trim().toLowerCase();
const writeOwn = (q, t) => `${q.replace(ownRe, "$1").replace(/\s{2,}/g, " ").trim()} ${t}`.trim();
const GROUPINGS = [["", "no groups"], ["champion", "by champion"], ["type", "by type"], ["domain", "by domain"], ["set", "by set"], ["rarity", "by rarity"]];

const toggle = (f, v, html, title) => `<button type="button" class="tg" data-f="${f}" data-v="${esc(v)}" title="${esc(title)}">${html}</button>`;
function buildFilters() {
  const opts = (list, label) => list.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
  $("#filters").innerHTML = `
    <div class="fg">${DOMAINS.map((d) => toggle("domain", d, ICONS.domain(d), cap(d))).join("")}${toggle("domain", "colorless", icon("colorless.svg", "Colorless"), "Colorless")}
      <select data-f="dmode" title="any: has one of them · all: has all of them · within: playable in a deck of these domains">
        <option value="any">any of</option><option value="all">all of</option><option value="within">within</option></select></div>
    <div class="fg">${ENERGIES.map((e) => toggle("energy", e, `<span class="en-b">${ICONS.energy(e.replace("+", ""))}${e.endsWith("+") ? "+" : ""}</span>`, `Energy ${e}`)).join("")}</div>
    <div class="fg">${TYPES.map((t) => toggle("type", t, ICONS.type(t), cap(t))).join("")}</div>
    <div class="fg">${RARITIES.map((r) => toggle("rarity", r, ICONS.rarity(r), cap(r))).join("")}</div>
    <div class="fg">
      <select data-f="for" title="Only cards a deck with this legend may play">${opts([["", "any legend"], ...legendOptions.map((l) => [l.name.toLowerCase(), l.name])])}</select>
      <select data-f="keyword">${opts([["", "any keyword"], ...allKeywords.map((k) => [k, cap(k)])])}</select>
      <select data-f="own" title="Your collection">${opts(OWN_TERMS)}</select>
      <select data-f="set">${opts([["", "any set"], ...SETS.map((x) => [x.id.toLowerCase(), `${x.id} · ${x.name}`])])}</select>
      <button type="button" class="sortb" title="Sort: by levels"></button>
      <select data-f="group">${opts(GROUPINGS)}</select>
      <button type="button" class="clear" title="Clear the search">✕</button>
    </div>
    <div class="fg counts"><button type="button" class="tg cnt" aria-pressed="false">± Counts</button>${CUSTOM.any ? `<button type="button" class="tg cnt own-cards" aria-pressed="false" title="Your own cards among the results; is:custom finds only them">★ Custom</button>` : ""}${asForm()}</div>`;
  showAs();
}

function syncFilters(q) {
  const dom = readDomains(q, domainMode);
  $("#filters [data-f=dmode]").value = dom.mode;
  const on = { domain: dom.vals, energy: readList(q, "energy"), type: readList(q, "type"), rarity: readList(q, "rarity") };
  $("#filters").querySelectorAll(".tg[data-f]").forEach((b) => b.classList.toggle("on", on[b.dataset.f].includes(b.dataset.v)));
  showSort(q);
  for (const f of ["for", "keyword", "set", "group"]) {
    const sel = $(`#filters select[data-f=${f}]`), v = readTerm(q, f)?.raw ?? "";
    if (v && ![...sel.options].some((o) => o.value === v)) sel.add(new Option(v, v)); // typed by hand
    sel.value = v;
  }
  const own = $("#filters select[data-f=own]"), t = readOwn(q);
  if (t && ![...own.options].some((o) => o.value === t)) own.add(new Option(t, t));
  own.value = t;
}

$("#filters").addEventListener("click", (e) => {
  const q = $("#q").value;
  if (e.target.closest(".clear")) return setQuery("", true);
  if (e.target.closest(".sortb")) return openSort();
  if (e.target.closest(".own-cards")) { customOn = !customOn; localStorage.setItem("rb-custom", customOn ? "on" : "off"); return render(); }
  if (e.target.closest(".cnt")) { countsOn = !countsOn; localStorage.setItem("rb-counts", countsOn ? "on" : "off"); return render(); }
  const b = e.target.closest(".tg");
  if (!b) return;
  const { f, v } = b.dataset;
  if (f === "domain") {
    const { mode, vals } = readDomains(q, domainMode);
    domainMode = mode;
    return setQuery(writeDomains(q, mode, vals.includes(v) ? vals.filter((x) => x !== v) : [...vals, v]), true);
  }
  const vals = readList(q, f);
  const next = vals.includes(v) ? vals.filter((x) => x !== v) : [...vals, v];
  setQuery(writeTerm(q, f, next.length ? `${{ energy: "e", type: "t", rarity: "r" }[f]}:${next.join("|")}` : ""), true);
});
$("#filters").addEventListener("change", (e) => {
  const sel = e.target.closest("select");
  if (!sel || sel.closest("form.as")) return;
  const q = $("#q").value, f = sel.dataset.f, v = sel.value;
  if (f === "dmode") {
    domainMode = v;
    return setQuery(writeDomains(q, v, readDomains(q, domainMode).vals), true);
  }
  if (f === "own") return setQuery(writeOwn(q, v), true);
  const name = { for: "for", keyword: "kw", set: "set", group: "group" }[f];
  setQuery(writeTerm(q, f, v ? `${name}:${quoteVal(v)}` : ""), true);
});
// a filter's chip takes it out of the search (in a deck being built, not the deck's own legend filter)
$("#chips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-drop], [data-dropdir]");
  if (!b) return;
  const q = $("#q").value;
  if (b.dataset.dropdir) return setQuery(writeTerm(q, b.dataset.dropdir, ""), true);
  const full = BUILD.on ? BUILD.query(q) : q, off = full.length - q.length;
  const [a, z] = b.dataset.drop.split(",").map(Number);
  if (a < off) return toast("That's the deck's own filter");
  setQuery(dropSpan(q, a - off, z - off), true);
});

// the results as names, ids, a link back to them or a CSV; the button says what it did for a moment
$("#export .menu").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-export]");
  if (!b || !current) return;
  const kind = b.dataset.export, text = exportList(current, kind), label = b.textContent;
  const n = kind === "names" ? text.split("\n").filter(Boolean).length : current.count;
  try {
    if (kind === "csv") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
      a.download = "riftbound-cards.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      b.textContent = `Downloaded ${n} rows`;
    } else {
      await navigator.clipboard.writeText(kind === "link" ? `${location.href.split("#")[0]}#${encodeURIComponent(text)}` : text);
      b.textContent = `Copied ${n}`;
    }
  } catch (err) { b.textContent = "Couldn't copy"; }
  setTimeout(() => { b.textContent = label; $("#export").open = false; }, 1200);
});
$("#help-open").onclick = () => { $("#export").open = false; $("#help").showModal(); };
$("#help .x").onclick = () => $("#help").close();
$("#help").addEventListener("click", (e) => { if (e.target.id === "help") e.target.close(); });
// the ⋯ menu closes on a click elsewhere or Esc
document.addEventListener("click", (e) => { if (!e.target.closest("#export")) $("#export").open = false; });
$("#export").addEventListener("keydown", (e) => { if (e.key === "Escape") { $("#export").open = false; $("#export summary").focus(); } });
$("#filter-toggle").addEventListener("click", () => {
  const hidden = document.body.toggleAttribute("data-nofilters");
  localStorage.setItem("rb-filters", hidden ? "off" : "on");
});

// ---------- suggestions ----------
// ↑/↓ pick, Tab or click accepts (Enter too once one is picked), Esc closes. A field name accepted
// goes straight on to its values.

const sug = { items: [], from: 0, to: 0, sel: -1 };
function showSuggestions() {
  const q = $("#q"), box = $("#suggest");
  Object.assign(sug, suggest(q.value, q.selectionStart), { sel: -1 });
  if (!sug.items.length || document.activeElement !== q) { box.hidden = true; return; }
  box.innerHTML = sug.items.map((it, i) => `<li data-i="${i}">${esc(it.label)}${it.hint ? ` <small>${esc(it.hint)}</small>` : ""}</li>`).join("");
  Object.assign(box.style, { left: `${q.offsetLeft}px`, top: `${q.offsetTop + q.offsetHeight + 4}px`, minWidth: `${Math.min(q.offsetWidth, 360)}px` });
  box.hidden = false;
}
function pickSuggestion(i) {
  sug.sel = (i + sug.items.length) % sug.items.length;
  $("#suggest").querySelectorAll("li").forEach((li, j) => li.classList.toggle("on", j === sug.sel));
}
function acceptSuggestion(i) {
  const q = $("#q"), it = sug.items[i], v = q.value;
  const next = v.slice(0, sug.from) + it.insert + v.slice(sug.to);
  const caret = sug.from + it.insert.length;
  setQuery(next, false);
  q.setSelectionRange(caret, caret);
  showSuggestions();
}
$("#q").addEventListener("keydown", (e) => {
  if ($("#suggest").hidden) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); pickSuggestion(sug.sel + (e.key === "ArrowDown" ? 1 : sug.sel < 0 ? 0 : -1)); }
  else if (e.key === "Tab" && !e.shiftKey) { e.preventDefault(); acceptSuggestion(Math.max(sug.sel, 0)); }
  else if (e.key === "Enter" && sug.sel >= 0) { e.preventDefault(); e.stopImmediatePropagation(); acceptSuggestion(sug.sel); }
  else if (e.key === "Escape") { e.preventDefault(); $("#suggest").hidden = true; }
});
$("#q").addEventListener("input", showSuggestions);
$("#q").addEventListener("click", showSuggestions);
$("#q").addEventListener("blur", () => { $("#suggest").hidden = true; });
$("#suggest").addEventListener("mousedown", (e) => { // mousedown keeps the focus in the search
  const li = e.target.closest("li");
  if (li) { e.preventDefault(); acceptSuggestion(Number(li.dataset.i)); }
});

// ---------- wiring ----------

function setQuery(q, push) {
  $("#q").value = q;
  const h = "#" + encodeURIComponent(q);
  if (push) history.pushState(null, "", h); else history.replaceState(null, "", h);
  render();
}

function sortBy(key, append) {
  const q = $("#q").value;
  const m = q.match(/(?:^|\s)sort:(\S*)/);
  let keys = m ? m[1].split(",").filter(Boolean) : [];
  if (append) {
    keys = keys.filter((k) => k.replace(/^-/, "") !== key).concat(key);
  } else {
    keys = [keys[0] === key ? "-" + key : key];
  }
  const rest = q.replace(/(?:^|\s)sort:\S*/, "").trim();
  setQuery(`${rest} sort:${keys.join(",")}`.trim(), true);
}

let timer;
$("#q").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => setQuery($("#q").value, false), 150); });
$("#q").addEventListener("keydown", (e) => { if (e.key !== "Enter") return;
  clearTimeout(timer); setQuery($("#q").value, true);
  if (BUILD.on && current.count === 1 && !e.repeat) BUILD.tap(current.sections[0].rows[0]); // the one card found goes into the deck
});
$("#view").addEventListener("click", () => {
  view = view === "grid" ? "list" : "grid";
  localStorage.setItem("rb-view", view);
  $("#export").open = false;
  setQuery($("#q").value.replace(/(?:^|\s)view:\S*/, "").trim(), false);
});
$("#results").addEventListener("click", (e) => {
  const th = e.target.closest("th[data-sort]");
  if (th) return sortBy(th.dataset.sort, e.shiftKey);
  const el = e.target.closest("[data-i]");
  if (!el || e.target.closest("a")) return;
  if (BUILD.on && !e.target.closest(".infot")) return BUILD.tap(rowAt(el));
  openAt(el);
});
const rowAt = (el) => current.sections[el.closest("[data-s]").dataset.s].rows[el.dataset.i];
const openAt = (el) => detail(Number(el.closest("[data-s]").dataset.s), Number(el.dataset.i));
// building a deck, a tap adds the card: holding it, or a right click, opens it
if (BUILD.on) onHold($("#results"), ".card > img, .card > .noimg, tr[data-i] td:not(.nm)", (el) => openAt(el.closest("[data-i]")));
window.addEventListener("hashchange", () => { $("#q").value = decodeURIComponent(location.hash.slice(1)); render(); });
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== $("#q")) { e.preventDefault(); $("#q").focus(); $("#q").select(); }
});

// ---------- the collection ----------

// the collection (store.js) for own:, ownp:, spare:, is:owned and the like, and sort:own, kept up to date
function loadOwned() { window.OWNED = new Map(STORE.all("coll").filter((r) => r.data.n > 0).map((r) => [r.id, r.data.n]));
  window.OWNED_X = new Map(STORE.all("coll").filter((r) => r.data.x).map((r) => [r.id, r.data.x]));
  window.ASIDE = new Map(STORE.all("aside").map((r) => [r.id, Object.keys(VERSIONS).reduce((n, v) => n + ASIDE.v(r.id, v), 0)]));
  window.KEEPALL = new Set(CARDS.filter(KEEP.all).map((c) => c.id)); }
loadOwned();
// a query whose result changes with the collection
const MINE_RE = new RegExp(`\\b(ownp?|sparep|spares?|aside)[:=<>!]|is:(${IS_MINE.join("|")})|(sort|order):\\S*(own|spare|aside)`, "i");
STORE.on((kinds) => {
  if (kinds.has("ruling") && /\bis:(ruling|noted)/i.test($("#q").value)) render();
  if (!["coll", "aside", "keep"].some((k) => kinds.has(k))) return;
  loadOwned();
  // the tiles' own counts follow by themselves (cardview.js); the list isn't sorted out again while tapping + on it
  if (BUILD.on || counting()) return;
  if (MINE_RE.test($("#q").value)) render();
  else document.querySelectorAll("#results .card").forEach((el) => {
    const r = current.sections[el.closest("[data-s]").dataset.s].rows[el.dataset.i], b = $(".have", el), n = haveN(r);
    if (b) b.remove();
    if (n) el.insertAdjacentHTML("beforeend", haveBadge(n));
  });
});

// the sort button says the levels: the search's own, or your order
function showSort(q = $("#q").value) {
  const b = $("#filters .sortb"), v = readTerm(q, "sort")?.raw;
  if (!b) return;
  b.classList.toggle("on", !!v);
  b.innerHTML = `<span class="ic-sort" aria-hidden="true">↕</span> ${esc(v ? levelsText(parseLevels(v)) : S.defaultSort === "file" ? levelsText(parseLevels(fileOrder()), false) : "Default sort")}`;
}
const showOrder = () => showSort();
function openSort() {
  const q = $("#q").value, v = readTerm(q, "sort")?.raw;
  const keys = [...SEARCH_SORT_KEYS, ...parseLevels(v).map((l) => l.k).filter((k) => !SEARCH_SORT_KEYS.includes(k))];
  sortSheet({ title: "Sort", levels: parseLevels(v || fileOrder()), keys, presets: [...SORTS, ...ORDERS.filter(([o]) => !SORTS.some(([x]) => x === o))],
    actions: [
      ["Your order", () => setQuery(writeTerm(q, "sort", ""), true)],
      ["Make it your order", (ls) => {
        const bad = ls.filter((l) => l.desc || !ORDER_KEYS.includes(l.k));
        if (!ls.length || bad.length) { toast(bad.some((l) => l.desc) ? "Your order goes low to high: no ↓" : `Your order can't use ${bad.map((l) => SORT_LABELS[l.k]).join(", ")}`); return false; }
        STORE.put("pref", "order", { fileOrder: levelSpec(ls) });
        setQuery(writeTerm(q, "sort", ""), true);
      }],
      ["Sort", (ls) => setQuery(writeTerm(q, "sort", ls.length ? `sort:${levelSpec(ls)}` : ""), true), "filled"]] });
}
STORE.on((kinds) => { if (kinds.has("pref")) { showOrder(); render(); } });

buildFilters();
showOrder();
// on a phone the filters start folded away, unless the Filters button opened them before
const filtersDefault = S.showFilters === false || matchMedia("(max-width: 700px)").matches ? "off" : "on";
if ((localStorage.getItem("rb-filters") || filtersDefault) === "off") document.body.setAttribute("data-nofilters", "");
$("#synced").textContent = `${CARDS.length} cards · synced ${synced.slice(0, 10)}`;
$("#q").value = decodeURIComponent(location.hash.slice(1));
render();
