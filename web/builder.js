"use strict";
// Building a deck on the search page. ?build=<draft id> (a deck's id, or new-…) searches only what the legend may
// play, and shows the deck beside the results (below them on a phone). A deck has three zones: the main deck, the
// sideboard and the cards only considered. The one lit on the panel's head is where the tiles add: a tap on a card adds a
// copy, − n + counts it, holding it (or a right click) opens the card. In the panel, a row's M, S and ? move a copy to
// another zone, all copies when held.
// ?build=new&legend=<card id> starts a deck; ?build=<deck id> changes that deck, from its current version.
// Needs draft.js, match.js and cardview.js first; app.js asks BUILD for the query, the tiles' control and their taps.

const BUILD = (() => {
  const params = new URLSearchParams(location.search);
  let id = params.get("build");
  if (id === "new") {
    const l = CARD_BY_ID.get(params.get("legend"));
    id = l?.type === "Legend" ? `new-${STORE.uid()}` : null;
    // its legend and runes in the language the tiles show them in
    if (id) DRAFT.put(id, [l.id, ...Object.keys(DRAFT.fresh(l.id).cards)].reduce((d, c) => DRAFT.setLang(d, c, showLang(c, langOf(addAs))), DRAFT.fresh(l.id)));
  } else if (id && !DRAFT.get(id) && LIB.deck(id)) DRAFT.put(id, DRAFT.ofDeck(id));
  if (id && !DRAFT.get(id)) id = null;
  if (id) { const d = DRAFT.get(id), all = DRAFT.withZones(d); if (all !== d) DRAFT.put(id, all); }
  if (id !== params.get("build")) history.replaceState(null, "", `${location.pathname}${id ? `?build=${id}` : ""}${location.hash}`);
  return { id, on: !!id };
})();

if (BUILD.on) {
  const draft = () => DRAFT.get(BUILD.id);
  const isNew = BUILD.id.startsWith("new-");
  const owned = (c) => c.printings.reduce((s, p) => s + COLL.n(p.id), 0);
  const tracking = () => STORE.all("coll").length > 0;
  const ZONE_NAME = { main: "Main deck", side: "Sideboard", maybe: "Considering" }, ZONE_KEY = { main: "M", side: "S", maybe: "?" };
  const ALL_ZONES = Object.keys(ZONE_NAME);
  const canBeIn = (c, z) => z === "main" || (z === "side" ? sideable(c) : c.type !== "Rune");

  // every change goes through put, so it can be undone; not what's typed (the name, the note)
  const past = [];
  let last = draft();
  const put = (next) => { const was = draft(); if (!was || next === was) return; past.push(was); last = next; DRAFT.put(BUILD.id, next); };
  const type = (fields) => { last = { ...draft(), ...fields }; DRAFT.put(BUILD.id, last); };
  const undo = () => { const now = draft(), was = past.pop(); if (now && was) type({ ...was, name: now.name, notes: now.notes }); };

  BUILD.custom = () => { const d = draft(); return [d.legend, ...ALL_ZONES.flatMap((z) => Object.keys(d[ZONES[z][0]] || {}))].some((c) => CARD_BY_ID.get(c)?.custom); };
  BUILD.query = (q) => `${DRAFT.query(draft())} ${q}`.trim();
  // where the tiles add; what can't be there (a battlefield in the sideboard) goes in the main deck
  let zone = "main";
  const zoneOf = (c, fixed) => fixed || (canBeIn(c, zone) ? zone : "main");
  // − n + of a card in the deck; fixed: in that zone, else in the lit one with the others' copies noted beside
  BUILD.ctl = (r, fixed) => {
    const d = draft(), z = zoneOf(r, fixed), n = d ? DRAFT.n(d, r.id, z) : 0, name = ZONE_NAME[z].toLowerCase();
    const others = d && !fixed ? ALL_ZONES.filter((x) => x !== z && DRAFT.n(d, r.id, x)) : [];
    const have = tracking() ? owned(r) : Infinity, short = n && DRAFT.n(d, r.id) + DRAFT.n(d, r.id, "side") + (z === "maybe" ? n : 0) > have;
    return `<span class="own deckc${n ? "" : " none"}${short ? " short" : ""}" data-z="${z}" data-dk="${esc(r.id)}"${fixed ? ` data-dz="${fixed}"` : ""}${r.p ? ` data-dp="${esc(r.p.id)}"` : ""}${short ? ` title="You have ${have}"` : ""}><span role="button" tabindex="-1" data-dd="-1" title="One less: ${name}">−</span><b>${n}</b>${others.map((x) => `<small class="oz" title="${DRAFT.n(d, r.id, x)} in: ${ZONE_NAME[x].toLowerCase()}">${ZONE_KEY[x]}${DRAFT.n(d, r.id, x)}</small>`).join("")}<span role="button" tabindex="-1" data-dd="1" title="One more: ${name}">+</span></span>`;
  };
  // on a tile, as a tap adds the card: the way into its dialog where there's a mouse (else holding it)
  BUILD.info = () => `<span role="button" tabindex="-1" class="infot" title="Open the card (right click, or i)">i</span>`;
  const ART_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M4 17l5-4 3 2.5 4-4.5 5 5"/></svg>`;
  const artOn = (d, c, z) => !!d && !!(c.type === "Legend" ? d.legendArt : DRAFT.altN(d, c.id, z));
  // a card with more than one picture to choose: other arts, or another of your languages
  const pickable = (c) => DRAFT.artPrints(c).length > 1 || cardLangs(c).filter((l) => myLangs().includes(l)).length > 1;
  // the button to a card's other pictures, with how many arts there are: on tiles that have some, and in the card dialog
  BUILD.art = (r, fixed) => {
    const c = CARD_BY_ID.get(r.id), k = c ? DRAFT.artPrints(c).length : 0;
    return k > 1 || (fixed && c && pickable(c)) ? `<span role="button" tabindex="0" class="artt${artOn(draft(), c, zoneOf(c, fixed)) ? " on" : ""}" data-arts="${esc(c.id)}"${fixed ? ` data-dz="${fixed}"` : ""} title="Choose the art">${ART_ICON}${k > 1 ? k : ""}</span>` : "";
  };

  // why no more of a card goes in
  const why = (d, c, z) => (c.type === "Rune" ? "12 runes" : c.type === "Battlefield" ? "One of each battlefield" : z !== "maybe" && DRAFT.n(d, c.id) && DRAFT.n(d, c.id, "side") ? "3 of a card, main deck and sideboard together" : "3 of a card");
  let lit = null; // the row to point out in the next drawing of the panel: {id, z}
  // so many more or less of a card; from a tile showing another printing (an alt art), of that printing
  function change(cardId, delta, print, fixed) {
    const d = draft(), c = CARD_BY_ID.get(cardId);
    if (!d || !c) return;
    const z = zoneOf(c, fixed), alt = print && print !== c.id && DRAFT.artPrints(c).some((p) => p.id === print), one = Math.sign(delta);
    let next = d;
    for (let i = 0; i < Math.abs(delta); i++) {
      const was = next, more = DRAFT.add(alt && one < 0 ? DRAFT.moveArt(was, c.id, print, -1, z) : was, c, one, z);
      if (DRAFT.n(more, c.id, z) === DRAFT.n(was, c.id, z)) { if (one > 0) toast(why(d, c, z)); break; }
      next = alt && one > 0 ? DRAFT.moveArt(more, c.id, print, 1, z) : more;
    }
    if (next === d) return;
    // a card new to the deck comes in the language its tile shows
    if (one > 0 && !ALL_ZONES.some((x) => DRAFT.n(d, c.id, x))) next = DRAFT.setLang(next, c.id, showLang(print || c.id, langOf(addAs)));
    lit = one > 0 ? { id: c.id, z, show: true } : null;
    put(next);
  }
  function move(cardId, from, to, all) {
    const d = draft(), c = CARD_BY_ID.get(cardId);
    if (!d || !c || from === to || !DRAFT.n(d, c.id, from)) return;
    if (!canBeIn(c, to)) return toast(`${c.type}s can't go there`);
    const next = DRAFT.move(d, c, from, to, all ? DRAFT.n(d, c.id, from) : 1);
    if (next === d) return toast(why(d, c, to));
    lit = { id: c.id, z: to };
    put(next);
  }
  BUILD.tap = (r) => change(r.id, 1, r.p?.id);

  // Which printing each copy is: − n + on each picture (the legend is one of them). The deck shows a card in one
  // language: another one's pictures can be looked at, and tapping one (or its +) changes the deck to it.
  function artSheet(cardId, fixed) {
    const c = CARD_BY_ID.get(cardId), d0 = draft();
    if (!c || !d0) return;
    const z = zoneOf(c, fixed);
    const legend = c.type === "Legend", prints = DRAFT.artPrints(c);
    const lang0 = (d) => deckLang(d, c.id, legend ? d.legendArt : Object.keys(d[ZONES[z][1]]?.[c.id] || {})[0]);
    const n = (d, p, lang) => (!p.lang && lang !== lang0(d) ? 0 : legend ? +((d.legendArt || c.id) === p.id) : DRAFT.artN(d, c.id, p.id, z));
    const { dialog: s } = versionSheet(c, {
      title: z === "main" ? c.name : `${c.name} · ${ZONE_NAME[z].toLowerCase()}`, lang: lang0(d0), only: prints,
      on: (p, lang) => { const d = draft(); return !!d && n(d, p, lang) > 0; },
      ctl: (p, lang) => {
        const d = draft(), k = d ? n(d, p, lang) : 0;
        return legend || p.id === c.id ? `<b class="n">${legend ? (k ? "✓" : "") : k}</b>`
          : `<span class="own"><span role="button" data-pd="-1" data-pp="${esc(p.id)}">−</span><b>${k}</b><span role="button" data-pd="1" data-pp="${esc(p.id)}">+</span></span>`;
      },
      onClick: (e, redraw, lang) => {
        const b = e.target.closest("[data-pp], [data-pick]"), d0 = draft();
        if (!d0) return s.close();
        if (!b) return;
        const p = b.dataset.pp || b.dataset.pick, less = b.dataset.pd === "-1";
        if (less && !n(d0, prints.find((x) => x.id === p), lang)) return;
        const d = less ? d0 : DRAFT.setLang(d0, c.id, lang);
        if (legend) put({ ...d, legendArt: p === c.id ? null : p });
        else if (!b.dataset.pd && lang !== lang0(d0) && DRAFT.artN(d, c.id, p, z)) put(d); // the same art in another language
        else if (p !== c.id) {
          // the picture: all copies (that the card's own printing still has) into it; − and +: one
          // with none to move, one more copy, if the rules let it in
          let next = d;
          if (!less && !DRAFT.artN(d, c.id, c.id, z)) {
            next = DRAFT.add(d, c, 1, z);
            if (next === d) { put(d); redraw(); return toast(why(d, c, z)); }
          }
          const delta = b.dataset.pd ? Number(b.dataset.pd) : DRAFT.artN(next, c.id, c.id, z);
          for (let i = 0; i < Math.abs(delta); i++) next = DRAFT.moveArt(next, c.id, p, Math.sign(delta), z);
          put(next);
        } else { // the card's own printing: every copy back to it
          const key = ZONES[z][1];
          put({ ...d, [key]: Object.fromEntries(Object.entries(d[key] || {}).filter(([k]) => k !== c.id)) });
        }
        redraw();
      },
    });
  }
  // the picture of a card in the deck: its first other printing, if it has copies in one
  const imgIn = (d, c, z = "main") => { const p = (c.type === "Legend" ? d.legendArt : Object.keys(d[ZONES[z][1]]?.[c.id] || {})[0]) || c.id; return printImg(c, p, deckLang(d, c.id, p)) || cardImg(c); };
  const artB = (d, c, z = "main") => pickable(c)
    ? `<button type="button" class="artb${artOn(d, c, z) ? " on" : ""}" data-arts="${esc(c.id)}" data-dz="${z}" title="Choose the art" aria-label="Choose the art">${ART_ICON}</button>` : "";
  document.addEventListener("click", (e) => {
    const art = e.target.closest(".artt");
    if (art) { e.preventDefault(); e.stopPropagation(); return artSheet(art.dataset.arts, art.dataset.dz); }
    const b = e.target.closest("[data-dk] [data-dd]");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const k = b.closest("[data-dk]");
    change(k.dataset.dk, Number(b.dataset.dd), k.dataset.dp, k.dataset.dz);
  }, true);

  // Keys, for the card under the mouse (or the tile with the focus): + − one more or less, 0–3 so many, m s c to the main
  // deck, sideboard or cards considered (from the panel a copy moves there, from the results one is added), i opens it;
  // Ctrl+Z undoes.
  let under = null;
  document.addEventListener("mouseover", (e) => { under = e.target.closest("#build [data-row], #results [data-i]"); });
  document.addEventListener("keydown", (e) => {
    if ($("dialog[open]") || e.target.closest("input, textarea, select") || e.altKey) return;
    if (e.ctrlKey || e.metaKey) { if (e.key.toLowerCase() === "z" && !e.shiftKey && past.length) { e.preventDefault(); undo(); } return; }
    // the panel is drawn anew with every change: the row now under the mouse is found again by its card
    const el = under?.isConnected ? under : under?.dataset.row ? panel.querySelector(`[data-row="${CSS.escape(under.dataset.row)}"][data-z="${under.dataset.z}"]`) : document.activeElement?.closest?.("#results [data-i]");
    const ctl = el && $("[data-dk]", el);
    if (!ctl) return;
    const { dk: id, dp: print, dz: from } = ctl.dataset, c = CARD_BY_ID.get(id), z = zoneOf(c, from), to = { m: "main", s: "side", c: "maybe", "?": "maybe" }[e.key];
    const by = { "+": 1, "=": 1, "-": -1, "_": -1 }[e.key] ?? (/^[0-3]$/.test(e.key) ? Number(e.key) - DRAFT.n(draft(), id, z) : null);
    if (by == null && !to && e.key !== "i") return;
    e.preventDefault();
    if (by) change(id, by, print, from);
    else if (to) { if (from) move(id, from, to); else if (canBeIn(c, to)) change(id, 1, print, to); else toast(`${c.type}s can't go there`); }
    else if (e.key === "i") showCard(FOLDED.find((x) => x.id === id), "");
  });

  // ---------- the panel ----------
  // Its frame is drawn once, so what's typed in it stays; draw() fills the rest.
  const panel = document.createElement("aside");
  panel.id = "build";
  const select = (key, options, label) => `<select data-view="${key}" aria-label="${label}">${options.map(([v, l]) => `<option value="${esc(v)}"${v === DECK_VIEW[key] ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  panel.innerHTML = `<div class="bhead"></div>
    <div class="bbody">
      ${isNew ? `<input class="bname" value="${esc(draft().name)}" placeholder="${esc(CARD_BY_ID.get(draft().legend)?.champion || "Name")}" aria-label="Deck name" autocomplete="off">` : ""}
      <div class="bstats"></div>
      <div class="bview">${select("group", DECK_GROUPS, "Groups")}${select("sort", DECK_SORTS, "Sort")}<button type="button" class="icon-btn undo" title="Undo (Ctrl+Z)" aria-label="Undo">↶</button></div>
      <div class="blists"></div>
      <section class="bnote"><h3>${isNew ? "Note" : "This version"}</h3><div class="diff"></div><textarea rows="3" placeholder="${isNew ? "Plan for the first version…" : "What's new in it, and why…"}" aria-label="Note for this version">${esc(draft().notes || "")}</textarea></section>
    </div>
    <div class="bfoot"><button type="button" class="btn text danger-text discard">Discard</button><a class="btn text gf">Goldfish</a><span class="grow"></span><button type="button" class="btn filled save"></button></div>`;
  document.body.append(panel);
  document.body.setAttribute("data-build", "");
  const box = $(".bbody", panel);

  // a count against the rules: at most (max) or exactly (is) so many
  const chip = (label, n, want, rule) => `<span class="bchip${(rule === "max" ? n <= want : n === want) ? " ok" : n > want ? " over" : ""}"><b>${n}</b>/${want} ${label}</span>`;
  const row = (d, z) => ([c, n]) => {
    const chosen = z === "main" && d.champion === c.id, alt = DRAFT.altN(d, c.id, z);
    const cost = c.energy != null && !["Battlefield", "Rune"].includes(c.type);
    return `<li data-row="${esc(c.id)}" data-z="${z}"${chosen ? ' class="chosen"' : ""} style="${domainStyle(c)}">${cost ? `<img class="ic" src="icons/${c.energy}.svg" alt="${c.energy}">` : `<span class="ic"></span>`}
      <button type="button" class="nm" data-show="${esc(c.id)}" data-img="${esc(imgIn(d, c, z) || "")}"><span>${esc(c.name)}</span>${c.power ? `<span class="pw">${powerIcons(c)}</span>` : ""}${c.banned ? bannedBadge(c) : ""}${alt ? `<small class="alt-n" title="${alt} in another printing">${alt < n ? `${alt} alt` : "alt"}</small>` : ""}</button>
      ${z === "main" && DRAFT.canChampion(d, c) ? `<button type="button" class="star${chosen ? " on" : ""}" data-chosen="${esc(c.id)}" title="${chosen ? "The chosen champion" : "Make this the chosen champion"}" aria-pressed="${chosen}">★</button>` : ""}
      ${artB(d, c, z)}<span class="mvs">${ALL_ZONES.filter((x) => x !== z).map((x) => (canBeIn(c, x) ? `<button type="button" class="mv" data-move="${x}" data-z="${x}" title="One to: ${ZONE_NAME[x].toLowerCase()} (hold for all)" aria-label="One to: ${ZONE_NAME[x].toLowerCase()}">${ZONE_KEY[x]}</button>` : `<span class="mv"></span>`)).join("")}</span>
      ${BUILD.ctl(c, z)}</li>`;
  };
  const entriesOf = (d, z, of = () => true) => Object.entries(d[ZONES[z][0]] || {}).map(([id, n]) => [CARD_BY_ID.get(id), n]).filter(([c]) => c && of(c));
  const sum = (entries) => entries.reduce((s, [, n]) => s + n, 0);
  const list = (d, z, entries) => `<ul class="blist">${entries.map(row(d, z)).join("")}</ul>`;
  const section = (key, title, count, html, most = Infinity) => `<section class="bsec" data-z="${key}"><h3>${title} <small${count > most ? ' class="over"' : ""}>${most < Infinity ? `${count}/${most}` : count || ""}</small></h3>${html}</section>`;
  function draw() {
    const d = draft();
    if (!d) { location.href = isNew ? "decks.html" : `decks.html#d/${BUILD.id}`; return; }
    const legend = CARD_BY_ID.get(d.legend), k = DRAFT.counts(d), curve = DRAFT.curve(d), top = Math.max(1, ...curve);
    const checked = DRAFT.check(d), miss = tracking() ? missing(DRAFT.text(d)).reduce((s, x) => s + x.need - x.have, 0) : 0;
    const problems = checked.problems.filter((p) => !/^main deck has|^sideboard has|runes \(needs|battlefields \(needs/.test(p)); // the counts say those
    const isMain = (c) => !["Rune", "Battlefield"].includes(c.type);
    const fields = entriesOf(d, "main", (c) => c.type === "Battlefield"), side = entriesOf(d, "side"), maybe = entriesOf(d, "maybe"), groups = groupDeck(entriesOf(d, "main", isMain));
    const tab = (z, text, state = "") => `<button type="button" class="${state}${lit?.z === z ? " lit" : ""}" data-zone="${z}" data-z="${z}" aria-pressed="${zone === z}" title="Cards you tap go here"><b>${text}</b><small>${{ main: "Main", side: "Side", maybe: "Considering" }[z]}</small></button>`;
    $(".bhead", panel).innerHTML = `<div class="bdeck"><button type="button" class="bfold" aria-label="Show the deck">${cardPic(legend, { img: legend && imgIn(d, legend) })}
        <span class="txt"><b>${esc((isNew ? d.name || legend?.champion : LIB.deck(BUILD.id)?.name) || "New deck")}</b><small>${esc(legend?.name || "")}</small></span></button>${legend ? artB(d, legend) : ""}</div>
      <div class="bzones" role="group" aria-label="Cards you tap go to">${tab("main", `${k.main}/40`, k.main >= 40 ? "ok" : "")}${tab("side", `${k.side}/${SIDE_MAX}`, k.side > SIDE_MAX ? "over" : "")}${tab("maybe", sum(maybe))}</div>`;
    $(".bstats", panel).innerHTML = `<div class="curve" aria-label="Energy curve">${curve.map((n, e) => `<span><i style="height:${(100 * n) / top}%"></i><small>${n || ""}</small><b>${e === 7 ? "7+" : e}</b></span>`).join("")}</div>
      <div class="bchips">${chip("battlefields", k.battlefields, 3, "is")}${chip("runes", k.runes, 12, "is")}${k.signatures ? chip("signatures", k.signatures, 3, "max") : ""}${miss ? `<span class="bchip" title="Copies you don't have"><b>${miss}</b> missing</span>` : ""}${problems.map((p) => `<span class="bchip over">${esc(p)}</span>`).join("")}</div>`;
    const at = box.scrollTop, hint = (text) => `<p class="bhint">${text}</p>`;
    $(".blists", panel).innerHTML = section("main", "Main deck", k.main, groups.length ? groups.map((g) => `${g.title ? `<h4>${esc(g.title)} <small>${g.n}</small></h4>` : ""}${list(d, "main", g.entries)}`).join("") : hint("Tap a card to add it, hold it to read it."))
      + section("fields", "Battlefields", k.battlefields, fields.length ? list(d, "main", sortDeck(fields, "name")) : "", 3)
      + section("runes", "Runes", k.runes, `<div class="bruns">${DRAFT.runes(d).map(([r, n], i, all) => `<span class="brun" data-img="${esc(imgIn(d, r) || "")}">${domainIcons(r)}<span class="own"><span role="button" data-shift="${esc(all.find(([o]) => o.id !== r.id)?.[0].id || "")}" title="One less">−</span><b>${n}</b><span role="button" data-shift="${esc(r.id)}" title="One more">+</span></span>${artB(d, r)}</span>`).join("")}</div>`, 12)
      + section("side", "Sideboard", k.side, side.length ? list(d, "side", sortDeck(side)) : hint(`<b class="mv" data-z="side">S</b> on a card moves it here.`), SIDE_MAX)
      + section("maybe", "Considering", sum(maybe), maybe.length ? list(d, "maybe", sortDeck(maybe)) : hint(`<b class="mv" data-z="maybe">?</b> on a card moves it here. Not part of the deck; kept with it from version to version.`));
    box.scrollTop = at;
    const changes = DRAFT.changes(d) || [], v = d.from && LIB.version(d.from), note = $(".bnote textarea", panel), name = $(".bname", panel);
    $(".bnote .diff", panel).innerHTML = v ? diffChips(d, changes) || `<small>Same list as v${v.n}</small>` : "";
    if (document.activeElement !== note && note.value !== (d.notes || "")) note.value = d.notes || "";
    if (name && document.activeElement !== name) name.value = d.name;
    $(".undo", panel).disabled = !past.length;
    $(".gf", panel).href = `goldfish.html#${encodeURIComponent(DRAFT.text(d))}`;
    $(".save", panel).textContent = isNew ? "Save deck" : changes.length || !v ? "Save version" : "Save";
    if (lit) {
      const li = panel.querySelector(`[data-row="${CSS.escape(lit.id)}"][data-z="${lit.z}"]`);
      li?.classList.add("lit");
      // a card added from the results comes into view, below its section's title; one moved doesn't take the list along
      if (li && lit.show) { const r = li.getBoundingClientRect(), b = box.getBoundingClientRect(); if (r.top < b.top + 36) box.scrollTop -= b.top + 36 - r.top; else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom; }
      lit = null;
    }
  }
  panel.addEventListener("click", async (e) => {
    const t = e.target.closest("button, [data-shift]");
    if (!t) return;
    const d = draft();
    if (t.dataset.zone) {
      zone = t.dataset.zone; tiles(); draw();
      const s = panel.querySelector(`.bsec[data-z="${zone}"]`);
      box.scrollTo({ top: zone === "main" ? 0 : box.scrollTop + s.getBoundingClientRect().top - box.getBoundingClientRect().top, behavior: reducedMotion() ? "auto" : "smooth" });
      return;
    }
    if (t.matches(".bfold")) return panel.classList.toggle("open");
    if (t.matches(".undo")) return undo();
    if (t.dataset.move) { const li = t.closest("[data-row]"); return move(li.dataset.row, li.dataset.z, t.dataset.move, e.shiftKey); }
    if (t.dataset.shift) return put(DRAFT.shiftRune(d, t.dataset.shift));
    if (t.dataset.arts) return artSheet(t.dataset.arts, t.dataset.dz);
    if (t.dataset.chosen) return put(DRAFT.choose(d, t.dataset.chosen));
    if (t.dataset.show) return showCard(FOLDED.find((c) => c.id === t.dataset.show), "");
    if (t.matches(".discard")) {
      if (!(await ask(isNew ? "Throw this deck away?" : "Throw these changes away?", { yes: "Discard", danger: true }))) return;
      DRAFT.drop(BUILD.id); // draw() goes back to the decks
    }
    if (t.matches(".save")) {
      const problems = DRAFT.check(d).problems;
      if (problems.length && !(await ask(`Not legal yet: ${problems.slice(0, 3).join("; ")}${problems.length > 3 ? " …" : ""}. Save it anyway?`, { yes: "Save" }))) return;
      clearTimeout(typing);
      const deck = DRAFT.save(BUILD.id, { ...draft(), notes: $(".bnote textarea", panel).value.trim() });
      location.href = `decks.html#d/${deck}`;
    }
  });
  onHold(panel, "button[data-move]", (b) => { const li = b.closest("[data-row]"); move(li.dataset.row, li.dataset.z, b.dataset.move, true); });
  panel.addEventListener("change", (e) => {
    if (e.target.matches(".bname")) type({ name: e.target.value.trim() });
    if (e.target.dataset.view) { DECK_VIEW.set(e.target.dataset.view, e.target.value); draw(); }
  });
  let typing;
  const keepNote = () => { clearTimeout(typing); const v = $(".bnote textarea", panel).value; if (draft() && v !== (draft().notes || "")) type({ notes: v }); };
  panel.addEventListener("input", (e) => { if (e.target.matches(".bnote textarea")) { clearTimeout(typing); typing = setTimeout(keepNote, 600); } });
  $(".bnote textarea", panel).addEventListener("blur", keepNote);

  // the counts and art buttons on the tiles and in the card dialog, as the draft is now
  function tiles() {
    document.querySelectorAll("#results [data-dk], #detail [data-dk]").forEach((el) => {
      const { dk, dp, dz } = el.dataset;
      el.outerHTML = BUILD.ctl({ ...CARD_BY_ID.get(dk), p: dp ? { id: dp } : null }, dz);
    });
    document.querySelectorAll("#results .artt, #detail .artt").forEach((el) => { const c = CARD_BY_ID.get(el.dataset.arts); el.classList.toggle("on", artOn(draft(), c, zoneOf(c, el.dataset.dz))); });
  }
  // the counts on the tiles and the panel follow the draft (here, another tab, another device)
  STORE.on((kinds) => {
    if (kinds.has("draft")) {
      if (draft() !== last) { last = draft(); past.length = 0; } // changed elsewhere: undoing would take that away
      if (draft()) tiles();
    }
    if (["draft", "coll", "deck"].some((k) => kinds.has(k))) draw();
  });
  draw();
}
