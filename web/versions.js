"use strict";
// The versions of a card on one sheet: its arts (the plain one, alt arts, showcases, overnumbered, signed, promos) in
// each language it's printed in, foil or not, with your copies of each. The card dialog, the builder, the scanner and
// the collection open it. Needs ui.js, collection.js and cardview.js (addAs, myLangs, − n +) first.
//
//   versionSheet(card, {lang, foil, chosen, title, pick, ctl, onClick, counts}) -> {dialog, redraw}
//     lang, foil: what it opens on (else the version chosen for adding); chosen: the printing id to mark
//     pick({id, p, lang, ver}): a tap on a picture, then the sheet closes; without it the tap chooses the version
//       to add as (addAs)
//     ctl(p, lang, ver): html of each tile's own count instead of your copies (the builder: the deck's copies);
//     onClick(e, redraw): clicks in the grid that aren't a pick; counts: false for no count at all
//     only: the printings to offer (else all); on(p): whether a tile is lit (else the chosen one); onLang(lang)

// the same picture's printings next to each other: by the collector code their ids start with
const artKey = (p) => (p.id.match(/^[A-Z0-9]+-[A-Z]*\d+[a-z*]?/i) || [p.id])[0].toUpperCase();
function versionOrder(card) {
  const first = new Map();
  card.printings.forEach((p, i) => { const k = artKey(p); if (!first.has(k)) first.set(k, i); });
  return card.printings.map((p, i) => [p, i]).sort(([a, i], [b, j]) => first.get(artKey(a)) - first.get(artKey(b)) || i - j).map(([p]) => p);
}
// the languages the card is printed in, yours first
function cardLangs(card) {
  const has = new Set(card.printings.flatMap(langsOf));
  return [...new Set([...myLangs(), ...Object.keys(LANGS)])].filter((l) => has.has(l));
}
// what makes a printing worth its own tile, in short
const printBadges = (p) => [p.alt ? (p.rarity === "Showcase" ? "Showcase" : "Alt art") : "", p.overnumbered ? "Overnumbered" : "", p.signature ? "Signed" : "",
  p.promo ? p.kind.split(" · ").filter((k) => !/^(Alt Art|Overnumbered|Signed)$/.test(k)).join(" · ") || "Promo" : ""].filter(Boolean);
const versionCopies = (id, lang) => Object.keys(VERSIONS).filter((k) => langOf(k) === lang).reduce((n, k) => n + COLL.v(id, k), 0);

function versionSheet(card, opts = {}) {
  let lang = opts.lang || langOf(addAs), foil = opts.foil ?? isFoil(addAs), mine = false;
  const langs = cardLangs(card);
  if (!langs.includes(lang)) lang = langs[0] || "en";
  const counts = opts.counts !== false;
  const d = sheet({ title: opts.title || card.name, cls: "wide tall versions", html: `
    <div class="ver-bar">
      <span class="pills ver-langs" role="radiogroup" aria-label="Language"></span>
      <button type="button" class="pill-btn ver-foil" aria-pressed="false" title="Foil (f)">✦ Foil</button>
      ${counts && !opts.ctl ? `<button type="button" class="pill-btn ver-mine" aria-pressed="false" title="Only the ones you have">Mine</button>` : ""}
    </div>
    <div class="ver-grid"></div>` });
  const grid = $(".ver-grid", d);
  const draw = () => {
    $(".ver-langs", d).innerHTML = langs.map((l, i) => {
      const n = card.printings.reduce((s, p) => s + versionCopies(p.id, l), 0);
      return `<button type="button" role="radio" class="pill-btn" data-lang="${l}" aria-checked="${l === lang}" title="${esc(LANGS[l][0])} (${i + 1})">${esc(LANGS[l][1])}${n ? ` <small>${n}</small>` : ""}</button>`;
    }).join("");
    $(".ver-foil", d).setAttribute("aria-pressed", foil);
    $(".ver-mine", d)?.setAttribute("aria-pressed", mine);
    const shown = versionOrder(card).filter((p) => (!opts.only || opts.only.includes(p)) && langsOf(p).includes(lang) && (!mine || versionCopies(p.id, lang)));
    let last = null;
    grid.innerHTML = shown.map((p) => {
      const ver = autoVer(p.id, verOf(lang, foil)), img = langImg(p, lang), badges = printBadges(p), k = artKey(p);
      const head = k !== last; last = k;
      const fin = p.foil === "only" ? "foil only" : p.foil === "no" ? "no foil" : "";
      const own = !counts ? "" : opts.ctl ? opts.ctl(p, lang, ver)
        : `<span class="own${COLL.v(p.id, ver) ? "" : " none"}" data-own="${esc(p.id)}" data-ver="${ver}"><span role="button" data-d="-1" title="One less ${esc(VERSIONS[ver])}">−</span><b>${COLL.v(p.id, ver)}</b><span role="button" data-d="1" title="One more ${esc(VERSIONS[ver])}">+</span></span>`;
      return `<div class="ver-tile${(opts.on ? opts.on(p) : p.id === opts.chosen) ? " on" : ""}${head ? " first" : ""}${card.landscape ? " land" : ""}">
        <button type="button" class="ver-pic" data-pick="${esc(p.id)}" title="${esc(`${p.id} · ${VERSIONS[ver]}`)}">${img ? `<img src="${esc(sized(img))}" alt="" loading="lazy">` : `<span class="noimg">${esc(p.id)}</span>`}${img === p.img && lang !== (p.lang || "en") ? `<span class="ver-en" title="No picture in ${esc(LANGS[lang][0])} yet">EN pic</span>` : ""}</button>
        <span class="ver-cap"><b>${esc(p.set)} ${p.num ?? ""}</b> ${ICONS.rarity(p.rarity)}${fin ? ` <small class="fin">${fin}</small>` : ""}${badges.map((b) => `<small class="chip">${esc(b)}</small>`).join("")}</span>
        ${own}</div>`;
    }).join("") || `<p class="empty">${mine ? `None in ${esc(LANGS[lang][0])} yet.` : "No printing in this language."}</p>`;
  };
  const setLang = (l) => { if (langs.includes(l)) { lang = l; opts.onLang?.(l); draw(); $(`[data-lang="${l}"]`, d)?.focus(); } };
  d.addEventListener("click", (e) => {
    const l = e.target.closest("[data-lang]");
    if (l) return setLang(l.dataset.lang);
    if (e.target.closest(".ver-foil")) { foil = !foil; return draw(); }
    if (e.target.closest(".ver-mine")) { mine = !mine; return draw(); }
    const b = e.target.closest("[data-pick]");
    if (b && !e.target.closest("[data-d], [data-pd], [data-dd]")) {
      const p = PRINTS.get(b.dataset.pick.toUpperCase())?.p, ver = autoVer(p.id, verOf(lang, foil));
      if (opts.pick) { d.close(); opts.pick({ id: p.id, p, lang, ver }); return; }
      if (!opts.onClick) { // choose what − and + count, here and on the page
        addAs = verOf(lang, foil);
        try { localStorage.setItem("rb-add-as", addAs); } catch { /* */ }
        showAs?.();
        toast(`Adding as ${VERSIONS[addAs]}`);
        return;
      }
    }
    opts.onClick?.(e, draw);
  });
  // arrows between the pictures, 1–5 a language, f foil
  d.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea, select") || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[1-9]$/.test(e.key) && langs[e.key - 1]) { e.preventDefault(); setLang(langs[e.key - 1]); return; }
    if (e.key === "f") { e.preventDefault(); foil = !foil; draw(); return; }
    const pics = [...grid.querySelectorAll(".ver-pic")], i = pics.indexOf(document.activeElement);
    if (!/^Arrow/.test(e.key) || !pics.length) return;
    e.preventDefault();
    if (i < 0) return pics[0].focus();
    const top = (el) => el.getBoundingClientRect().top, cols = pics.filter((p) => Math.abs(top(p) - top(pics[0])) < 4).length || 1;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    pics[Math.max(0, Math.min(pics.length - 1, i + step))].focus();
  });
  // your copies follow the store while it's open
  const off = STORE.on((kinds) => { if (kinds.has("coll") && d.isConnected && !opts.ctl) draw(); });
  d.addEventListener("close", () => off?.());
  draw();
  (grid.querySelector(".ver-tile.on .ver-pic") || grid.querySelector(".ver-pic"))?.focus({ preventScroll: true });
  return { dialog: d, redraw: draw };
}
