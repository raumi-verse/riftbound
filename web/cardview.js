"use strict";
// Cards on the page: tiles, − n + for a printing, the card dialog (#detail). For the search and
// the collection page. Needs ui.js, query.js, store.js, collection.js, timeline.js, cardtext.js
// and rulings.js first.

const SEARCH = document.body.dataset.page === "cards" ? "" : "index.html"; // where a query link goes
let onStep = () => {}; // ‹ › and ←/→ in the card dialog; the page sets it

const qlink = (q, text) => `<a href="${SEARCH}#${encodeURIComponent(q)}">${esc(text)}</a>`;
const quote = (s) => /\s/.test(s) ? `"${s}"` : s;

// a tile's picture, in the language you have it in or else the one you add as (showLang)
function imgSrc(r) { return sized(langImg(r.p, showLang(r.p.id, langOf(addAs))) || r.printings.find((p) => p.img)?.img); }
// − n + for one printing; the buttons are spans because they sit inside the card's button
// which version − and + count, and scanning: one choice for both pages, remembered in the browser
let addAs = (() => { try { return localStorage.getItem("rb-add-as") || ""; } catch { return ""; } })();
if (!(addAs in VERSIONS)) addAs = "";
const versNote = (id) => Object.keys(VERSIONS).filter((k) => k && COLL.v(id, k)).map((k) => `${COLL.v(id, k)} ${VER_SHORT[k]}`).join(" · ");
// the languages to offer: settings' and the one chosen now
const myLangs = () => [...new Set([...MY_LANGS, langOf(addAs)])];
// Every version of a printing in the card dialog, as a pill with its count (the ones you have, and your languages as the
// printing exists). One is lit (data-as): − n + counts it and the dialog's picture is in its language. That's this card's
// alone; the pills by ± Counts choose what the tiles add. It opens on the language the tile shows.
const versionRows = (id) => `<div class="vpills" data-id="${esc(id)}" data-as="${autoVer(id, verOf(showLang(id, langOf(addAs)), isFoil(addAs)))}"></div>`;
function fillVersions(el) {
  const { id, as } = el.dataset;
  const vers = Object.keys(VERSIONS).filter((k) => k === as || COLL.v(id, k) || (myLangs().includes(langOf(k)) && k === autoVer(id, k)));
  el.innerHTML = `${vers.map((k) => `<button type="button" class="vpill${k === as ? " on" : ""}${COLL.v(id, k) ? "" : " zero"}" data-setas="${k}" title="${VERSIONS[k]}">${VER_SHORT[k]}<b>${COLL.v(id, k)}</b></button>`).join("")}
    <span class="own" data-own="${esc(id)}" data-ver="${as}"><span role="button" data-d="-1" title="One less ${esc(VERSIONS[as])}">−</span><b>${COLL.v(id, as)}</b><span role="button" data-d="1" title="One more ${esc(VERSIONS[as])}">+</span></span>`;
}
const ownCtl = (id) => {
  if (CUSTOM.IS_ID.test(id)) return ""; // nobody has copies of a card of one's own
  const n = COLL.n(id);
  return `<span class="own${n ? "" : " none"}" data-own="${esc(id)}"><span role="button" tabindex="-1" data-d="-1" title="One less">−</span><b>${n}</b><span class="vers">${versNote(id)}</span><span role="button" tabindex="-1" data-d="1" title="One more (hover and press +)">+</span></span>`;
};

// how many of the cards a tile stands for you have: one printing, or any of the folded card's
const haveN = (r) => r._exp ? COLL.n(r.p.id) : r.printings.reduce((n, p) => n + COLL.n(p.id), 0);
const haveBadge = (n) => (n ? `<span class="have" title="You have ${n}">×${n}</span>` : "");

// counts: each tile has − n + for the printing it shows, and what you don't have is dimmed; "deck": − n + in the
// deck being built (builder.js)
function gridSection(rows, counts = false) {
  const ctl = (r) => (counts === "deck" ? BUILD.ctl(r) : counts ? ownCtl(r.p.id) : haveBadge(haveN(r)));
  return `<div class="grid">${rows.map((r, i) => {
    const src = imgSrc(r);
    return `<button class="card${r.landscape ? " land" : ""}${counts === true && !COLL.n(r.p.id) ? " unowned" : ""}" data-i="${i}" data-id="${esc(r.p.id)}" title="${esc(r.name)}${counts === "deck" ? ": click adds it, right click opens it" : ""}">${src ? `<img loading="lazy" src="${esc(src)}" alt="${esc(r.name)}">` : `<span class="noimg">${esc(r.name)}</span>`}${!counts ? cardBadges(r) : r.banned ? `<span class="badges">${bannedBadge(r)}</span>` : ""}${counts === "deck" ? BUILD.info() + BUILD.art(r) : r.printings.length > 1 && !r._exp ? `<span class="nprint">${r.printings.length}</span>` : ""}${ctl(r)}</button>`;
  }).join("")}</div>`;
}

// the version + counts: a language and foil, as pills; every form.as on the page shows the same choice
const AS_LANGS = Object.entries(LANGS).map(([v, [name, short]]) => [v, name, short]);
const asPills = (label) => `<span class="pills" role="radiogroup" aria-label="${esc(label)}">${AS_LANGS.map(([v, name, short]) => `<label class="pill" title="${name}"><input type="radio" name="lang" value="${v}"><span>${short}</span></label>`).join("")}</span><label class="pill foil" title="Foil"><input type="checkbox" name="foil"><span>✦</span></label>`;
const asForm = (cls = "", label = "Language + adds") => `<form class="as ${cls}">${asPills(label)}</form>`;
// a form.as written into the page (collection.html) gets its pills here
for (const f of document.querySelectorAll("form.as[data-label]")) f.innerHTML = asPills(f.dataset.label);
function showAs() {
  for (const f of document.querySelectorAll("form.as")) { f.lang.value = langOf(addAs); f.foil.checked = isFoil(addAs); }
  tilePics();
}
// the tiles in the language to show now: another one is chosen for adding, or the copies changed
function tilePics() {
  document.querySelectorAll(".card[data-id] > img").forEach((img) => {
    const p = PRINTS.get(img.parentElement.dataset.id.toUpperCase())?.p, src = p && langImg(p, showLang(p.id, langOf(addAs)));
    if (src && img.getAttribute("src") !== sized(src)) img.src = sized(src);
  });
}
document.addEventListener("submit", (e) => { if (e.target.matches("form.as")) e.preventDefault(); });
document.addEventListener("change", (e) => {
  const f = e.target.closest("form.as");
  if (!f) return;
  addAs = verOf(f.lang.value, f.foil.checked);
  try { localStorage.setItem("rb-add-as", addAs); } catch { /* */ }
  showAs();
});

// hover a card and press + or −
let hovered = null;
document.addEventListener("mouseover", (e) => { hovered = e.target.closest("#results [data-id]")?.dataset.id ?? null; });
document.addEventListener("keydown", (e) => {
  if (!hovered || $("dialog[open]") || e.target.closest("input, textarea, select") || e.ctrlKey || e.metaKey || e.altKey) return;
  const d = { "+": 1, "=": 1, "-": -1, "_": -1 }[e.key];
  const b = d && $(`#results [data-own="${CSS.escape(hovered)}"] [data-d="${d}"]`);
  if (b) { e.preventDefault(); b.click(); }
});

// ---------- sorting in levels ----------
// A sort as levels: sort by the first, then the second for what the first leaves equal, and so on. sortSheet shows
// them numbered, each with its key, direction (↑ low first, ↓ high first), moves and ✕, with the usual orders as
// presets. Used for a search's sort (with directions) and for your order, the box's filing order and the default sort.
const SORT_LABELS = { domain: "Domain", energy: "Energy", might: "Might", power: "Power", rarity: "Rarity", type: "Type", set: "Set",
  num: "Set & number", name: "Name", champion: "Champion", role: "Role", own: "Copies you have", ownp: "Copies of the printing",
  spare: "Spares", aside: "Set aside" };
const SEARCH_SORT_KEYS = ["energy", "might", "power", "domain", "rarity", "type", "set", "num", "name", "champion", "role", "own", "ownp", "spare", "aside"];
const parseLevels = (spec) => String(spec || "").split(",").map((k) => k.trim()).filter(Boolean).map((k) => ({ k: k.replace(/^-/, ""), desc: k.startsWith("-") }));
const levelSpec = (levels) => levels.map((l) => `${l.desc ? "-" : ""}${l.k}`).join(",");
// "① Energy ↓ ② Name": the levels in a line
const levelsText = (levels, dirs = true) => levels.map((l, i) => `${"①②③④⑤⑥⑦⑧⑨"[i] || `${i + 1}.`} ${SORT_LABELS[l.k] || l.k}${dirs && l.desc ? " ↓" : ""}`).join("  ");

// sortSheet({title, levels, keys, directions, presets: [[spec, label]], actions: [[label, (levels) => …, cls]]})
function sortSheet({ title, levels, keys, directions = true, presets = [], actions = [] }) {
  let ls = levels.map((l) => ({ ...l }));
  const d = sheet({ title, html: `<div class="sort-sheet">
    <ol class="levels"></ol>
    <button type="button" class="btn tonal add-level">＋ Then by…</button>
    ${presets.length ? `<h3 class="sort-h">Or start from</h3><div class="sort-presets">${presets.map(([v, l]) => `<button type="button" class="chip-btn" data-preset="${esc(v)}">${esc(l)}</button>`).join("")}</div>` : ""}
    <div class="row end sticky">${actions.map(([l, , cls], i) => `<button type="button" class="btn ${cls || "text"}" data-act="${i}">${esc(l)}</button>`).join("")}</div></div>` });
  const opts = (sel) => keys.map((k) => `<option value="${esc(k)}"${k === sel ? " selected" : ""}>${esc(SORT_LABELS[k] || k)}</option>`).join("");
  const draw = () => {
    $(".levels", d).innerHTML = ls.map((l, i) => `<li data-i="${i}"><span class="lvl" aria-hidden="true">${i + 1}</span>
      <select aria-label="Level ${i + 1}">${opts(l.k)}</select>
      ${directions ? `<button type="button" class="icon-btn dir${l.desc ? " on" : ""}" data-do="dir" title="${l.desc ? "High to low (Z to A)" : "Low to high (A to Z)"}" aria-label="Direction">${l.desc ? "↓" : "↑"}</button>` : ""}
      <button type="button" class="icon-btn" data-do="up" aria-label="Earlier"${i ? "" : " disabled"}>▲</button>
      <button type="button" class="icon-btn" data-do="down" aria-label="Later"${i < ls.length - 1 ? "" : " disabled"}>▼</button>
      <button type="button" class="icon-btn" data-do="del" aria-label="Remove"${ls.length > 1 ? "" : " disabled"}>✕</button></li>`).join("")
      || `<li class="empty">No levels: ＋ to add one</li>`;
    $(".add-level", d).disabled = ls.length >= keys.length;
    d.querySelectorAll("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.preset === levelSpec(ls))));
  };
  d.addEventListener("change", (e) => {
    const li = e.target.closest(".levels li[data-i]");
    if (li) { ls[+li.dataset.i].k = e.target.value; ls = ls.filter((l, j) => j === +li.dataset.i || l.k !== e.target.value); draw(); }
  });
  d.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const li = b.closest("li[data-i]"), i = li ? +li.dataset.i : -1;
    if (b.dataset.do === "dir") ls[i].desc = !ls[i].desc;
    else if (b.dataset.do === "up") [ls[i - 1], ls[i]] = [ls[i], ls[i - 1]];
    else if (b.dataset.do === "down") [ls[i + 1], ls[i]] = [ls[i], ls[i + 1]];
    else if (b.dataset.do === "del") ls.splice(i, 1);
    else if (b.matches(".add-level")) ls.push({ k: keys.find((k) => !ls.some((l) => l.k === k)), desc: false });
    else if (b.dataset.preset != null) ls = parseLevels(b.dataset.preset);
    else if (b.dataset.act != null) { if (actions[+b.dataset.act][1](ls.map((l) => ({ ...l }))) !== false) d.close(); return; }
    else return;
    draw();
  });
  draw();
  return d;
}

// Your order: how cards are filed in the box and sorted when nothing else is said. Saved for your account.
function orderSheet() {
  sortSheet({ title: "Your order", levels: parseLevels(fileOrder()), keys: ORDER_KEYS, directions: false, presets: ORDERS,
    actions: [[S.fileOrder ? "As the site has it" : "Reset", () => STORE.del("pref", "order")],
      ["Save", (ls) => { if (ls.length) STORE.put("pref", "order", { fileOrder: levelSpec(ls) }); }, "filled"]] });
}

// whether copies beyond a playset are spares
const keepCheck = (card) => `<label class="chip-check keep"><input type="checkbox" name="keep" data-keep="${esc(card.id)}"${KEEP.all(card) ? " checked" : ""}><span>Keep every copy</span></label>`;
const ROLE_SHORT = ["Legend", "Champion", "Signature"];
function showCard(r, pos) {
  const d = $("#detail");
  let shown = null;
  const rowOf = (p) => [...d.querySelectorAll(".vpills")].find((el) => el.dataset.id === p.id);
  // a printing's picture, in the version lit in its row; ver: light that one
  const show = (p, ver) => {
    shown = p;
    const row = rowOf(p);
    if (ver != null) { row.dataset.as = ver; fillVersions(row); }
    const src = langImg(p, langOf(row.dataset.as)), img = src ? `<img src="${esc(src)}" alt="">` : "";
    d.querySelector(".big").innerHTML = img && r.landscape ? `<span class="rot">${img}</span>` : img;
    d.querySelectorAll(".pr").forEach((b) => b.classList.toggle("on", b.dataset.id === p.id + p.kind));
  };
  const stats = !HAS_STAT.energy(r) ? "" : [cost(r), /Unit/.test(r.type) && r.might != null ? `${ICONS.might()} ${r.might}` : ""].filter(Boolean).join(" · ");
  d.querySelector(".info").innerHTML = `
    <nav class="step"><button type="button" data-step="-1" title="Previous (←)">‹</button><span>${pos || ""}</span><button type="button" data-step="1" title="Next (→)">›</button><button type="button" class="close" title="Close (Esc)">✕</button></nav>
    <h2>${esc(r.name)}</h2>
    <p class="line">${dots(r.domains)} ${ICONS.type(r.type)} ${esc([r.supertype, r.type].filter(Boolean).join(" "))}${stats ? ` · ${stats}` : ""}</p>
    ${r.banned ? `<p class="errata-line">${bannedBadge(r)} since ${esc(r.banned.slice(0, 10))}: not allowed in decks.</p>` : ""}
    ${errataLine(r)}
    <div class="tx">${richText(r.text, r)}</div>
    ${r.flavour ? `<p class="flav">${esc(r.flavour)}</p>` : ""}
    <p class="tags">${r.champion ? `Champion: ${qlink(`champ="${r.champion}" group:champion`, r.champion)} · ` : ""}${r.tags.filter((t) => t !== r.champion).map((t) => qlink(`tag="${t}"`, t)).join(", ")}</p>
    ${r.type === "Legend" ? `<p class="tags">${qlink(`for:"${r.name}" group:type`, "Everything this legend's deck may play")} · <a href="./?build=new&legend=${esc(r.id)}">Build a deck</a></p>` : ""}
    ${typeof BUILD !== "undefined" && BUILD.on && r.type !== "Legend" ? `<div class="in-deck"><span>Main deck</span>${BUILD.ctl(r, "main")}${BUILD.art(r, "main")}</div>${sideable(r) ? `<div class="in-deck"><span>Sideboard</span>${BUILD.ctl(r, "side")}${BUILD.art(r, "side")}</div>` : ""}${r.type !== "Rune" ? `<div class="in-deck"><span>Considering</span>${BUILD.ctl(r, "maybe")}${BUILD.art(r, "maybe")}</div>` : ""}` : ""}
    <div class="rulings" data-rulings="${esc(r.id)}">${rulingsHtml(r)}</div>
    ${r.custom ? "" : `<div class="rulings" data-site="${esc(r.id)}"></div>`}
    ${sameChampion(r)}
    ${r.custom && r.tr ? `<p class="pills own-tongues" role="group" aria-label="Language">${["en", ...Object.keys(r.tr)].filter((l) => l in LANGS).map((l) => `<button type="button" class="pill-btn" data-tongue="${l}" aria-pressed="${l === "en"}">${esc(LANGS[l][0])}</button>`).join("")}</p>` : ""}
    ${r.custom ? `<p class="tags">${ICONS.rarity(r.rarity)} ${esc([r.rarity, r.printed, r.id, r.p.artist].filter(Boolean).join(" · "))} · ${r.gone ? "taken out" : `<a href="custom.html#${esc(r.id)}">Change this card</a>`}</p>` : ""}
    <h3 class="prints-head"${r.custom ? " hidden" : ""}>Printings <small>your copies</small><button type="button" class="btn tonal small versions-b" title="Every art in every language">Versions ›</button></h3>
    ${r.custom ? "" : keepCheck(r)}
    <div class="prints"${r.custom ? " hidden" : ""}>${r.printings.map((p) => `<div class="prw"><button class="pr" data-id="${esc(p.id + p.kind)}">${ICONS.rarity(p.rarity)} ${esc(p.set)} ${p.num ?? ""} · ${esc(p.rarity)}${p.kind ? ` · ${esc(p.kind)}` : ""}${p.lang ? ` · ${esc(LANGS[p.lang][0])}` : ""}${p.artist ? `<small>${esc(p.artist)}</small>` : ""}</button>${versionRows(p.id)}</div>`).join("")}</div>`;
  d.querySelectorAll(".vpills").forEach(fillVersions);
  d.querySelectorAll(".pr").forEach((b, i) => (b.onclick = () => show(r.printings[i])));
  d.querySelector(".prints").onclick = (e) => {
    const b = e.target.closest("[data-setas]"), p = b && r.printings.find((x) => x.id === b.closest(".vpills").dataset.id);
    if (p) { show(p, b.dataset.setas); rowOf(p).querySelector(".vpill.on")?.focus(); }
  };
  // a card of your own in another language: its picture there, and what it says
  d.querySelector(".own-tongues")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tongue]"), l = b?.dataset.tongue, t = b && (l === "en" ? {} : r.tr[l]);
    if (!b) return;
    d.querySelectorAll("[data-tongue]").forEach((x) => x.setAttribute("aria-pressed", x === b));
    const img = d.querySelector(".big img");
    if (img) img.src = (l !== "en" && langImg(r.p, l)) || r.p.img;
    d.querySelector("h2").textContent = t.name || r.name;
    d.querySelector(".tx").innerHTML = richText(t.text || r.text, r);
    if (d.querySelector(".flav")) d.querySelector(".flav").textContent = t.flavour || r.flavour;
  });
  d.querySelector(".versions-b").onclick = () => {
    const { as } = rowOf(shown).dataset;
    versionSheet(PRINTS.get(r.id.toUpperCase()).card, { chosen: shown.id, lang: langOf(as), foil: isFoil(as), pick: ({ p, ver }) => show(p, ver) });
  };
  d.querySelectorAll(".same button").forEach((b) => (b.onclick = () => showCard(FOLDED.find((c) => c.id === b.dataset.id), "")));
  d.querySelectorAll("[data-step]").forEach((b) => (b.onclick = () => onStep(Number(b.dataset.step))));
  d.querySelector(".close").onclick = () => d.close();
  d.querySelectorAll("a:not([target])").forEach((a) => a.addEventListener("click", () => d.close()));
  d.querySelector(".big").classList.toggle("land", !!r.landscape);
  show(r.p);
  if (!d.open) d.showModal();
  loadSite(d);
}
// the champion's legend, units and signatures as small pictures
function sameChampion(r) {
  if (!r.champion) return "";
  const others = FOLDED.filter((c) => c.champion === r.champion && c.role <= 2 && c.id !== r.id)
    .sort(sorter("role,energy,name", []));
  if (!others.length) return "";
  return `<h3>${esc(r.champion)}</h3><div class="same">${others.map((c) => {
    const src = imgSrc(c);
    return `<button type="button" data-id="${esc(c.id)}" title="${esc(`${c.name} · ${ROLE_SHORT[c.role]}`)}"${c.landscape ? ' class="land"' : ""}>${src ? `<img loading="lazy" src="${esc(src)}" alt="${esc(c.name)}">` : esc(c.name)}</button>`;
  }).join("")}</div>`;
}

$("#detail").addEventListener("click", (e) => { if (e.target.id === "detail") e.target.close(); });
$("#detail").addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); onStep(e.key === "ArrowLeft" ? -1 : 1); }
});

$("#detail").addEventListener("change", (e) => {
  const id = e.target.dataset?.keep;
  if (id) KEEP.setAll(CARDS.find((c) => c.id === id), e.target.checked);
});

// − / + anywhere, and the counts follow the store (this tab, another tab, another device)
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-own] [data-d]");
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const { own: id, ver } = b.closest("[data-own]").dataset, d = Number(b.dataset.d);
  // a tile's − takes the chosen version, or else one you do have
  const as = autoVer(id, addAs), v = ver ?? (d > 0 || COLL.v(id, as) ? as : Object.keys(VERSIONS).find((k) => COLL.v(id, k)) ?? as);
  TIMELINE.record("count", "", () => COLL.add(id, d, v));
}, true);
STORE.on((kinds) => {
  if (!kinds.has("coll")) return;
  tilePics();
  document.querySelectorAll(".vpills").forEach(fillVersions);
  document.querySelectorAll("[data-own]").forEach((el) => {
    const { own: id, ver } = el.dataset, n = ver === undefined ? COLL.n(id) : COLL.v(id, ver);
    $("b", el).textContent = n;
    const note = $(".vers", el);
    if (note) note.textContent = versNote(id);
    el.classList.toggle("none", !n);
    if (ver === undefined) el.closest(".card")?.classList.toggle("unowned", !n);
  });
});
