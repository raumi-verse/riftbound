"use strict";
// Building a deck on the search page. ?build=<draft id> (a deck's id, or new-…) searches only what the legend may
// play, puts − n + for the deck on every tile (for its main deck or its sideboard, as picked on the panel's head), and the deck beside the results (below them on a phone).
// ?build=new&legend=<card id> starts a deck; ?build=<deck id> changes that deck, from its current version.
// Needs draft.js, match.js and cardview.js first; app.js asks BUILD for the query and the tiles' control.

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
  if (id && !DRAFT.get(id).side) DRAFT.put(id, DRAFT.withSide(DRAFT.get(id)));
  if (id !== params.get("build")) history.replaceState(null, "", `${location.pathname}${id ? `?build=${id}` : ""}${location.hash}`);
  return { id, on: !!id };
})();

if (BUILD.on) {
  const draft = () => DRAFT.get(BUILD.id);
  const isNew = BUILD.id.startsWith("new-");
  const owned = (c) => c.printings.reduce((s, p) => s + COLL.n(p.id), 0);
  const tracking = () => STORE.all("coll").length > 0;

  BUILD.custom = () => { const d = draft(); return [d.legend, ...Object.keys(d.cards), ...Object.keys(d.side || {})].some((c) => CARD_BY_ID.get(c)?.custom); };
  BUILD.query = (q) => `${DRAFT.query(draft())} ${q}`.trim();
  // where the tiles' − n + count: the main deck or the sideboard (runes and battlefields are never in that)
  let zone = "main";
  const zoneOf = (c, fixed) => fixed || (sideable(c) ? zone : "main");
  // − n + of a card in the deck; in: its zone, else the one picked, with the other's copies noted beside
  BUILD.ctl = (r, fixed) => {
    const d = draft(), z = zoneOf(r, fixed), n = d ? DRAFT.n(d, r.id, z) : 0, o = d && !fixed ? DRAFT.n(d, r.id, z === "side" ? "main" : "side") : 0;
    const short = tracking() && n && DRAFT.n(d, r.id) + DRAFT.n(d, r.id, "side") > owned(r), where = z === "side" ? "sideboard" : "deck";
    return `<span class="own deckc${n ? "" : " none"}${short ? " short" : ""}${z === "side" ? " in-side" : ""}" data-dk="${esc(r.id)}"${fixed ? ` data-dz="${fixed}"` : ""}${r.p ? ` data-dp="${esc(r.p.id)}"` : ""}><span role="button" tabindex="-1" data-dd="-1" title="One less in the ${where}">−</span><b>${n}</b>${o ? `<small class="oz" title="${o} in the ${z === "side" ? "main deck" : "sideboard"}">${z === "side" ? "M" : "S"}${o}</small>` : ""}<span role="button" tabindex="-1" data-dd="1" title="One more in the ${where}">+</span></span>`;
  };
  const ART_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M4 17l5-4 3 2.5 4-4.5 5 5"/></svg>`;
  const artOn = (d, c, z) => !!d && !!(c.type === "Legend" ? d.legendArt : DRAFT.altN(d, c.id, z));
  // a card with more than one picture to choose: other arts, or another of your languages
  const pickable = (c) => DRAFT.artPrints(c).length > 1 || cardLangs(c).filter((l) => myLangs().includes(l)).length > 1;
  // the button to a card's other pictures, with how many arts there are: on tiles that have some, and in the card dialog
  BUILD.art = (r, fixed) => {
    const c = CARD_BY_ID.get(r.id), k = c ? DRAFT.artPrints(c).length : 0;
    return k > 1 || (fixed && c && pickable(c)) ? `<span role="button" tabindex="0" class="artt${artOn(draft(), c, zoneOf(c, fixed)) ? " on" : ""}" data-arts="${esc(c.id)}"${fixed ? ` data-dz="${fixed}"` : ""} title="Choose the art">${ART_ICON}${k > 1 ? k : ""}</span>` : "";
  };

  const why = (d, c, z) => z === "side" && DRAFT.sideN(d) >= SIDE_MAX ? `${SIDE_MAX} cards in a sideboard` : DRAFT.n(d, c.id, "side") ? "3 of a card, main deck and sideboard together" : c.type === "Rune" ? "12 runes" : c.type === "Battlefield" ? (DRAFT.n(d, c.id) ? "One of each battlefield" : "3 battlefields") : "3 of a card";
  // one more or less of a card; from a tile showing another printing (an alt art), of that printing
  function change(cardId, delta, print, fixed) {
    const d = draft(), c = CARD_BY_ID.get(cardId);
    if (!d || !c) return;
    const z = zoneOf(c, fixed), alt = print && print !== c.id && DRAFT.artPrints(c).some((p) => p.id === print);
    let next = alt && delta < 0 ? DRAFT.moveArt(d, c.id, print, -1, z) : d;
    next = DRAFT.add(next, c, delta, z);
    if (next === d || DRAFT.n(next, c.id, z) === DRAFT.n(d, c.id, z)) { if (delta > 0) toast(why(d, c, z)); return; }
    if (alt && delta > 0) next = DRAFT.moveArt(next, c.id, print, 1, z);
    // a card new to the deck comes in the language its tile shows
    if (delta > 0 && !DRAFT.n(d, c.id) && !DRAFT.n(d, c.id, "side")) next = DRAFT.setLang(next, c.id, showLang(print || c.id, langOf(addAs)));
    DRAFT.put(BUILD.id, next);
  }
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
      title: z === "side" ? `${c.name} · sideboard` : c.name, lang: lang0(d0), only: prints,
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
        if (legend) DRAFT.put(BUILD.id, { ...d, legendArt: p === c.id ? null : p });
        else if (!b.dataset.pd && lang !== lang0(d0) && DRAFT.artN(d, c.id, p, z)) DRAFT.put(BUILD.id, d); // the same art in another language
        else if (p !== c.id) {
          // the picture: all copies (that the card's own printing still has) into it; − and +: one
          // with none to move, one more copy, if the rules let it in
          let next = d;
          if (!less && !DRAFT.artN(d, c.id, c.id, z)) {
            next = DRAFT.add(d, c, 1, z);
            if (next === d) { DRAFT.put(BUILD.id, d); redraw(); return toast(why(d, c, z)); }
          }
          const delta = b.dataset.pd ? Number(b.dataset.pd) : DRAFT.artN(next, c.id, c.id, z);
          for (let i = 0; i < Math.abs(delta); i++) next = DRAFT.moveArt(next, c.id, p, Math.sign(delta), z);
          DRAFT.put(BUILD.id, next);
        } else { // the card's own printing: every copy back to it
          const key = ZONES[z][1];
          DRAFT.put(BUILD.id, { ...d, [key]: Object.fromEntries(Object.entries(d[key] || {}).filter(([k]) => k !== c.id)) });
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
  // hover a card and press + or −: the deck's count here
  document.addEventListener("keydown", (e) => {
    if ($("dialog[open]") || e.target.closest("input, textarea, select") || e.ctrlKey || e.metaKey || e.altKey) return;
    const d = { "+": 1, "=": 1, "-": -1, "_": -1 }[e.key], el = d && document.querySelector("#results [data-dk]:hover, #results .card:hover [data-dk]");
    if (el) { e.preventDefault(); change(el.dataset.dk, d, el.dataset.dp); }
  });

  // ---------- the panel ----------
  const panel = document.createElement("aside");
  panel.id = "build";
  document.body.append(panel);
  document.body.setAttribute("data-build", "");

  const TYPES = [["Unit", "Units"], ["Spell", "Spells"], ["Gear", "Gear"], ["Battlefield", "Battlefields"]];
  // a count against the rules: at least (min), at most (max) or exactly (is) so many
  const chip = (label, n, want, rule) => {
    const ok = rule === "min" ? n >= want : rule === "max" ? n <= want : n === want, over = rule !== "min" && n > want;
    return `<span class="bchip${ok ? " ok" : over ? " over" : ""}"><b>${n}</b>/${want} ${label}</span>`;
  };
  const row = (d, c, n, z = "main") => {
    const chosen = z === "main" && d.champion === c.id, can = z === "main" && DRAFT.canChampion(d, c), have = owned(c), alt = DRAFT.altN(d, c.id, z);
    return `<li${chosen ? ' class="chosen"' : ""}${tracking() && have < n ? ` title="You have ${have} of ${n}"` : ""}>${c.energy != null && !["Battlefield", "Rune"].includes(c.type) ? `<img class="ic" src="icons/${c.energy}.svg" alt="${c.energy}">` : `<span class="ic"></span>`}
      <button type="button" class="nm" data-show="${esc(c.id)}" data-img="${esc(imgIn(d, c, z) || "")}">${c.power ? `<span class="pw">${powerIcons(c)}</span> ` : ""}${esc(c.name)}${alt ? ` <small class="alt-n" title="${alt} in another printing">${alt < n ? `${alt} alt` : "alt"}</small>` : ""}</button><span class="doms">${domainIcons(c)}${c.banned ? ` ${bannedBadge(c)}` : ""}</span><span class="art-slot">${artB(d, c, z)}</span>
      <span class="star-slot">${can ? `<button type="button" class="star${chosen ? " on" : ""}" data-chosen="${esc(c.id)}" title="${chosen ? "The chosen champion" : "Make this the chosen champion"}" aria-pressed="${chosen}">★</button>` : ""}</span>
      ${BUILD.ctl(c, z)}</li>`;
  };
  const byCurve = ([a], [b]) => (a.energy ?? 99) - (b.energy ?? 99) || a.name.localeCompare(b.name);
  function draw() {
    const d = draft();
    if (!d) { location.href = isNew ? "decks.html" : `decks.html#d/${BUILD.id}`; return; }
    const legend = CARD_BY_ID.get(d.legend), k = DRAFT.counts(d), curve = DRAFT.curve(d), top = Math.max(1, ...curve);
    const checked = DRAFT.check(d), miss = tracking() ? missing(DRAFT.text(d)).reduce((s, x) => s + x.need - x.have, 0) : 0;
    const problems = checked.problems.filter((p) => !/^main deck has|runes \(needs|battlefields \(needs/.test(p));
    const entries = Object.entries(d.cards).map(([cid, n]) => [CARD_BY_ID.get(cid), n]).filter(([c]) => c && c.type !== "Rune")
      .sort(byCurve);
    const side = Object.entries(d.side || {}).map(([cid, n]) => [CARD_BY_ID.get(cid), n]).filter(([c]) => c).sort(byCurve);
    const champ = entries.filter(([c]) => c.id === d.champion);
    const sec = (title, list, z = "main") => (list.length ? `<h3>${title} <small>${list.reduce((s, [, n]) => s + n, 0)}</small></h3><ul class="blist">${list.map(([c, n]) => row(d, c, n, z)).join("")}</ul>` : "");
    const zoneB = (z, n, label) => `<button type="button" class="${n.ok ? "ok" : ""}" data-zone="${z}" aria-pressed="${zone === z}" title="Tiles add to the ${z === "side" ? "sideboard" : "main deck"}"><b>${n.text}</b><small>${label}</small></button>`;
    const head = `<div class="bhead"><button type="button" class="bfold" aria-label="Show the deck">${cardPic(legend, { img: legend && imgIn(d, legend) })}
        <span class="txt"><b>${esc(d.name || (isNew ? legend?.champion : LIB.deck(BUILD.id)?.name) || "New deck")}</b><small>${esc(legend?.name || "")}</small></span></button>
        <span class="bzones" role="group" aria-label="Tiles add to">${zoneB("main", { text: `${k.main}/40`, ok: !checked.problems.length }, "Main")}${zoneB("side", { text: `${k.side}/${SIDE_MAX}` }, "Side")}</span></div>`;
    const sp = panel.querySelector(".bbody")?.scrollTop || 0;
    panel.innerHTML = `${head}<div class="bbody">
      ${isNew ? `<input class="bname" value="${esc(d.name)}" placeholder="${esc(legend?.champion || "Name")}" aria-label="Deck name" autocomplete="off">` : ""}
      ${legend && pickable(legend) ? `<div class="blegend"><span>${esc(legend.name)}</span>${artB(d, legend)}</div>` : ""}
      <div class="bchips">${chip("main", k.main, 40, "min")}${chip("signatures", k.signatures, 3, "max")}${chip("battlefields", k.battlefields, 3, "is")}${miss ? `<span class="bchip over" title="Copies you don't have"><b>${miss}</b> missing</span>` : ""}</div>
      <div class="curve" aria-label="Energy curve">${curve.map((n, e) => `<span><i style="height:${(100 * n) / top}%"></i><small>${n || ""}</small><b>${e === 7 ? "7+" : e}</b></span>`).join("")}</div>
      <div class="bruns">${DRAFT.runes(d).map(([r, n]) => `<span class="brun" data-img="${esc(imgIn(d, r) || "")}">${domainIcons(r)}<span class="own"><span role="button" data-shift="${esc(DRAFT.runes(d).find(([o]) => o.id !== r.id)?.[0].id || "")}" title="One less">−</span><b>${n}</b><span role="button" data-shift="${esc(r.id)}" title="One more">+</span></span>${artB(d, r)}</span>`).join("")}${chip("runes", k.runes, 12, "is")}</div>
      ${problems.length ? `<div class="bproblems">${problems.map((p) => `<span class="bchip over">${esc(p)}</span>`).join("")}</div>` : ""}
      ${champ.length ? sec("Chosen champion", champ) : ""}
      ${TYPES.map(([t, title]) => sec(title, entries.filter(([c]) => c.id !== d.champion && (c.type === t || (t === "Unit" && !TYPES.some(([x]) => x === c.type)))))).join("")}
      ${side.length ? sec("Sideboard", side, "side") : ""}
      ${!entries.length ? `<p class="empty">＋ on a card</p>` : ""}
      <div class="row bactions"><button type="button" class="btn text danger-text discard">Discard</button><a class="btn text" href="goldfish.html#${encodeURIComponent(DRAFT.text(d))}">Goldfish</a><span class="grow"></span><button type="button" class="btn filled save">${isNew ? "Save deck" : "Save version"}</button></div>
    </div>`;
    panel.querySelector(".bbody").scrollTop = sp;
  }
  panel.addEventListener("click", async (e) => {
    const t = e.target.closest("button, [data-shift]");
    if (!t) return;
    const d = draft();
    if (t.dataset.zone) { zone = t.dataset.zone; tiles(); return draw(); }
    if (t.matches(".bfold")) return panel.classList.toggle("open");
    if (t.dataset.shift) return DRAFT.put(BUILD.id, DRAFT.shiftRune(d, t.dataset.shift));
    if (t.dataset.arts) return artSheet(t.dataset.arts, t.dataset.dz);
    if (t.dataset.chosen) return DRAFT.put(BUILD.id, DRAFT.choose(d, t.dataset.chosen));
    if (t.dataset.show) return showCard(FOLDED.find((c) => c.id === t.dataset.show), "");
    if (t.matches(".discard")) {
      if (!(await ask(isNew ? "Throw this deck away?" : "Throw these changes away?", { yes: "Discard", danger: true }))) return;
      DRAFT.drop(BUILD.id); // draw() goes back to the decks
    }
    if (t.matches(".save")) {
      const problems = DRAFT.check(d).problems;
      if (problems.length && !(await ask(`Not legal yet: ${problems.slice(0, 3).join("; ")}${problems.length > 3 ? " …" : ""}. Save it anyway?`, { yes: "Save" }))) return;
      const deck = DRAFT.save(BUILD.id, d);
      location.href = `decks.html#d/${deck}`;
    }
  });
  panel.addEventListener("change", (e) => { if (e.target.matches(".bname")) DRAFT.put(BUILD.id, { ...draft(), name: e.target.value.trim() }); });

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
    if (kinds.has("coll") || kinds.has("deck")) draw();
    if (!kinds.has("draft")) return;
    if (!draft()) return draw();
    tiles();
    if (!panel.contains(document.activeElement) || !document.activeElement.matches("input")) draw();
  });
  draw();
}
