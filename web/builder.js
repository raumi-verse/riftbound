"use strict";
// Building a deck on the search page. ?build=<draft id> (a deck's id, or new-…) searches only what the legend may
// play, puts − n + for the deck on every tile, and the deck beside the results (below them on a phone).
// ?build=new&legend=<card id> starts a deck; ?build=<deck id> changes that deck, from its current version.
// Needs draft.js, match.js and cardview.js first; app.js asks BUILD for the query and the tiles' control.

const BUILD = (() => {
  const params = new URLSearchParams(location.search);
  let id = params.get("build");
  if (id === "new") {
    const l = CARD_BY_ID.get(params.get("legend"));
    id = l?.type === "Legend" ? `new-${STORE.uid()}` : null;
    if (id) DRAFT.put(id, DRAFT.fresh(l.id));
  } else if (id && !DRAFT.get(id) && LIB.deck(id)) DRAFT.put(id, DRAFT.ofDeck(id));
  if (id && !DRAFT.get(id)) id = null;
  if (id !== params.get("build")) history.replaceState(null, "", `${location.pathname}${id ? `?build=${id}` : ""}${location.hash}`);
  return { id, on: !!id };
})();

if (BUILD.on) {
  const draft = () => DRAFT.get(BUILD.id);
  const isNew = BUILD.id.startsWith("new-");
  const owned = (c) => c.printings.reduce((s, p) => s + COLL.n(p.id), 0);
  const tracking = () => STORE.all("coll").length > 0;

  BUILD.query = (q) => `${DRAFT.query(draft())} ${q}`.trim();
  // − n + of a card in the deck
  BUILD.ctl = (r) => {
    const d = draft(), n = d ? DRAFT.n(d, r.id) : 0, short = tracking() && n > owned(r);
    return `<span class="own deckc${n ? "" : " none"}${short ? " short" : ""}" data-dk="${esc(r.id)}"${r.p ? ` data-dp="${esc(r.p.id)}"` : ""}><span role="button" tabindex="-1" data-dd="-1" title="One less in the deck">−</span><b>${n}</b><span role="button" tabindex="-1" data-dd="1" title="One more in the deck">+</span></span>`;
  };

  const why = (d, c) => c.type === "Rune" ? "12 runes" : c.type === "Battlefield" ? (DRAFT.n(d, c.id) ? "One of each battlefield" : "3 battlefields") : "3 of a card";
  // one more or less of a card; from a tile showing another printing (an alt art), of that printing
  function change(cardId, delta, print) {
    const d = draft(), c = CARD_BY_ID.get(cardId);
    if (!d || !c) return;
    const alt = print && print !== c.id && DRAFT.artPrints(c).some((p) => p.id === print);
    let next = alt && delta < 0 ? DRAFT.moveArt(d, c.id, print, -1) : d;
    next = DRAFT.add(next, c, delta);
    if (next === d || DRAFT.n(next, c.id) === DRAFT.n(d, c.id)) { if (delta > 0) toast(why(d, c)); return; }
    if (alt && delta > 0) next = DRAFT.moveArt(next, c.id, print, 1);
    DRAFT.put(BUILD.id, next);
  }
  // which printing each copy is: − n + on each picture; the legend is one of them
  function artSheet(cardId) {
    const c = CARD_BY_ID.get(cardId);
    if (!c) return;
    const legend = c.type === "Legend", prints = DRAFT.artPrints(c);
    const s = sheet({ title: c.name, cls: "wide", html: `<div class="art-pick"></div>` });
    const fill = () => {
      const d = draft();
      if (!d) return s.close();
      $(".art-pick", s).innerHTML = prints.map((p) => {
        const n = legend ? +((d.legendArt || c.id) === p.id) : DRAFT.artN(d, c.id, p.id);
        return `<div class="art-opt${n ? " on" : ""}"><button type="button" data-pp="${esc(p.id)}" title="${esc(p.id)}">${cardPic(c, { img: p.img })}</button>
          <small>${esc(p.id)}${p.rarity === "Showcase" || p.alt ? " · alt" : ""}</small>
          ${legend || p.id === c.id ? `<b class="n">${legend ? (n ? "✓" : "") : n}</b>` : `<span class="own"><span role="button" data-pd="-1" data-pp="${esc(p.id)}">−</span><b>${n}</b><span role="button" data-pd="1" data-pp="${esc(p.id)}">+</span></span>`}</div>`;
      }).join("");
    };
    $(".art-pick", s).onclick = (e) => {
      const b = e.target.closest("[data-pp]"), d = draft();
      if (!b || !d) return;
      const p = b.dataset.pp;
      if (legend) DRAFT.put(BUILD.id, { ...d, legendArt: p === c.id ? null : p });
      else if (p !== c.id) {
        // the picture: all copies (that the card's own printing still has) into it; − and +: one
        const delta = b.dataset.pd ? Number(b.dataset.pd) : DRAFT.artN(d, c.id, c.id);
        let next = d;
        for (let i = 0; i < Math.abs(delta); i++) next = DRAFT.moveArt(next, c.id, p, Math.sign(delta));
        if (next !== d) DRAFT.put(BUILD.id, next);
      } else { // the card's own printing: every copy back to it
        DRAFT.put(BUILD.id, { ...d, arts: Object.fromEntries(Object.entries(d.arts || {}).filter(([k]) => k !== c.id)) });
      }
      fill();
    };
    fill();
  }
  // the picture of a card in the deck: its first other printing, if it has copies in one
  const imgIn = (d, c) => printImg(c, c.type === "Legend" ? d.legendArt : Object.keys(d.arts?.[c.id] || {})[0]) || cardImg(c);
  const artB = (d, c) => DRAFT.artPrints(c).length > 1
    ? `<button type="button" class="artb${(c.type === "Legend" ? d.legendArt : DRAFT.altN(d, c.id)) ? " on" : ""}" data-arts="${esc(c.id)}" title="Printing">◧</button>` : "";
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dk] [data-dd]");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const k = b.closest("[data-dk]");
    change(k.dataset.dk, Number(b.dataset.dd), k.dataset.dp);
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
  const row = (d, c, n) => {
    const chosen = d.champion === c.id, can = DRAFT.canChampion(d, c), have = owned(c), alt = DRAFT.altN(d, c.id);
    return `<li${chosen ? ' class="chosen"' : ""}${tracking() && have < n ? ` title="You have ${have} of ${n}"` : ""}>${c.energy != null && !["Battlefield", "Rune"].includes(c.type) ? `<img class="ic" src="icons/${c.energy}.svg" alt="${c.energy}">` : `<span class="ic"></span>`}
      <button type="button" class="nm" data-show="${esc(c.id)}" data-img="${esc(imgIn(d, c) || "")}">${c.power ? `<span class="pw">${powerIcons(c)}</span> ` : ""}${esc(c.name)}${alt ? ` <small class="alt-n" title="${alt} in another printing">◧${alt < n ? alt : ""}</small>` : ""}</button><span class="doms">${domainIcons(c)}${c.banned ? ` <span class="errata-b banned-b" title="Banned since ${esc(c.banned.slice(0, 10))}">banned</span>` : ""}</span><span class="art-slot">${artB(d, c)}</span>
      <span class="star-slot">${can ? `<button type="button" class="star${chosen ? " on" : ""}" data-chosen="${esc(c.id)}" title="${chosen ? "The chosen champion" : "Make this the chosen champion"}" aria-pressed="${chosen}">★</button>` : ""}</span>
      ${BUILD.ctl(c)}</li>`;
  };
  function draw() {
    const d = draft();
    if (!d) { location.href = isNew ? "decks.html" : `decks.html#d/${BUILD.id}`; return; }
    const legend = CARD_BY_ID.get(d.legend), k = DRAFT.counts(d), curve = DRAFT.curve(d), top = Math.max(1, ...curve);
    const checked = DRAFT.check(d), miss = tracking() ? missing(DRAFT.text(d)).reduce((s, x) => s + x.need - x.have, 0) : 0;
    const problems = checked.problems.filter((p) => !/^main deck has|runes \(needs|battlefields \(needs/.test(p));
    const entries = Object.entries(d.cards).map(([cid, n]) => [CARD_BY_ID.get(cid), n]).filter(([c]) => c && c.type !== "Rune")
      .sort(([a], [b]) => (a.energy ?? 99) - (b.energy ?? 99) || a.name.localeCompare(b.name));
    const champ = entries.filter(([c]) => c.id === d.champion);
    const sec = (title, list) => (list.length ? `<h3>${title} <small>${list.reduce((s, [, n]) => s + n, 0)}</small></h3><ul class="blist">${list.map(([c, n]) => row(d, c, n)).join("")}</ul>` : "");
    const head = `<button type="button" class="bfold" aria-label="Show the deck">${cardPic(legend, { img: legend && imgIn(d, legend) })}
        <span class="txt"><b>${esc(d.name || (isNew ? legend?.champion : LIB.deck(BUILD.id)?.name) || "New deck")}</b><small>${esc(legend?.name || "")}</small></span>
        <span class="bsum${!checked.problems.length ? " ok" : ""}">${k.main}/40</span></button>`;
    const sp = panel.querySelector(".bbody")?.scrollTop || 0;
    panel.innerHTML = `${head}<div class="bbody">
      ${isNew ? `<input class="bname" value="${esc(d.name)}" placeholder="${esc(legend?.champion || "Name")}" aria-label="Deck name" autocomplete="off">` : ""}
      ${legend && DRAFT.artPrints(legend).length > 1 ? `<div class="blegend"><span>${esc(legend.name)}</span>${artB(d, legend)}</div>` : ""}
      <div class="bchips">${chip("main", k.main, 40, "min")}${chip("signatures", k.signatures, 3, "max")}${chip("battlefields", k.battlefields, 3, "is")}${miss ? `<span class="bchip over" title="Copies you don't have"><b>${miss}</b> missing</span>` : ""}</div>
      <div class="curve" aria-label="Energy curve">${curve.map((n, e) => `<span><i style="height:${(100 * n) / top}%"></i><small>${n || ""}</small><b>${e === 7 ? "7+" : e}</b></span>`).join("")}</div>
      <div class="bruns">${DRAFT.runes(d).map(([r, n]) => `<span class="brun" data-img="${esc(imgIn(d, r) || "")}">${domainIcons(r)}<span class="own"><span role="button" data-shift="${esc(DRAFT.runes(d).find(([o]) => o.id !== r.id)?.[0].id || "")}" title="One less">−</span><b>${n}</b><span role="button" data-shift="${esc(r.id)}" title="One more">+</span></span>${artB(d, r)}</span>`).join("")}${chip("runes", k.runes, 12, "is")}</div>
      ${problems.length ? `<div class="bproblems">${problems.map((p) => `<span class="bchip over">${esc(p)}</span>`).join("")}</div>` : ""}
      ${champ.length ? sec("Chosen champion", champ) : ""}
      ${TYPES.map(([t, title]) => sec(title, entries.filter(([c]) => c.id !== d.champion && (c.type === t || (t === "Unit" && !TYPES.some(([x]) => x === c.type)))))).join("")}
      ${!entries.length ? `<p class="empty">＋ on a card</p>` : ""}
      <div class="row bactions"><button type="button" class="btn text danger-text discard">Discard</button><a class="btn text" href="goldfish.html#${encodeURIComponent(DRAFT.text(d))}">Goldfish</a><span class="grow"></span><button type="button" class="btn filled save">${isNew ? "Save deck" : "Save version"}</button></div>
    </div>`;
    panel.querySelector(".bbody").scrollTop = sp;
  }
  panel.addEventListener("click", async (e) => {
    const t = e.target.closest("button, [data-shift]");
    if (!t) return;
    const d = draft();
    if (t.matches(".bfold")) return panel.classList.toggle("open");
    if (t.dataset.shift) return DRAFT.put(BUILD.id, DRAFT.shiftRune(d, t.dataset.shift));
    if (t.dataset.arts) return artSheet(t.dataset.arts);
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

  // the counts on the tiles and the panel follow the draft (here, another tab, another device)
  STORE.on((kinds) => {
    if (kinds.has("coll") || kinds.has("deck")) draw();
    if (!kinds.has("draft")) return;
    if (!draft()) return draw();
    const d = draft();
    document.querySelectorAll("#results [data-dk], #detail [data-dk]").forEach((el) => {
      const c = CARD_BY_ID.get(el.dataset.dk), n = DRAFT.n(d, c.id);
      $("b", el).textContent = n;
      el.classList.toggle("none", !n);
      el.classList.toggle("short", tracking() && n > owned(c));
    });
    if (!panel.contains(document.activeElement) || !document.activeElement.matches("input")) draw();
  });
  draw();
}
