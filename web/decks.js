"use strict";
// The Decks page: your decks (pinned, active, archived), one deck with its list, versions, notes, record and matches.
// #            the list
// #tag/<tag>   the decks with that tag
// #d/<id>      one deck (#d/<id>/<version id> shows an older version)
// #s/<id>      a deck somebody shares with a link, #o/<id> one a friend sent (share.js)

const main = $("#lib");

function route() {
  const [, how, key] = location.hash.match(/^#([so])\/([\w-]+)$/) || [];
  if (how) return sharedView(how, key);
  const [, id, ver] = location.hash.match(/^#d\/([^/]+)(?:\/(.+))?/) || [];
  const tag = (location.hash.match(/^#tag\/(.+)/) || [])[1];
  if (id && LIB.deck(id)) deckView(id, ver); else listView(tag && decodeURIComponent(tag));
}
// moving between the list and a deck: the deck's picture travels along
const artOf = (id) => [...main.querySelectorAll("[data-deck]")].find((x) => x.dataset.deck === id)?.querySelector(".pic");
let here = location.hash;
function go() {
  const from = (here.match(/^#d\/([^/]+)/) || [])[1], to = (location.hash.match(/^#d\/([^/]+)/) || [])[1];
  here = location.hash;
  if (from === to) return route();
  // only one picture may have the name: not the tile the last way back ended on
  main.querySelectorAll("[data-deck] .pic").forEach((x) => (x.style.viewTransitionName = ""));
  const a = !from && to && artOf(to);
  if (a) a.style.viewTransitionName = "deck-art";
  smoothly(() => { route(); scrollTo(0, 0); const b = from && !to && artOf(from); if (b) b.style.viewTransitionName = "deck-art"; });
}

// ---------- the list ----------

function deckTile(d) {
  const legend = CARD_BY_ID.get(d.legend), ms = LIB.matches(d.id), r = record(seriesOf(ms)), v = d.version && LIB.version(d.version);
  const miss = v ? missing(v.list).reduce((n, x) => n + x.need - x.have, 0) : 0;
  return `<a class="deck-tile" href="#d/${esc(d.id)}" data-deck="${esc(d.id)}" style="${domainStyle(legend)}">
    ${coverPic(d)}
    <span class="body"><b>${esc(d.name)}</b><small>${esc(legend?.name || "no legend")}${v ? ` · v${v.n}` : ""}</small>
      <span class="rec">${recordText(r)}${r.n ? ` <small>${pct(r.pct)}</small>` : ""}${ms[0] ? ` <small>· ${day(ms[0].date)}</small>` : ""}</span>
      ${miss ? `<span class="pillnote miss" title="cards you have fewer copies of than the deck needs">${miss} missing</span>` : ""}
      ${ms.some((m) => m.needsNotes) ? `<span class="pillnote todo" title="games from the table without notes yet">notes to write</span>` : ""}${DRAFT.get(d.id) ? `<span class="pillnote todo">being built</span>` : ""}${outActs(d, v)}${(d.tags || []).length ? `<span class="tile-tags">${d.tags.map((t) => `<span class="chip tag">${esc(tagText(t))}</span>`).join("")}</span>` : ""}</span>
    <button type="button" class="pin${d.status === "pinned" ? " on" : ""}" data-pin="${esc(d.id)}" title="${d.status === "pinned" ? "Unpin" : "Pin: your main decks, on top everywhere"}">★</button></a>`;
}

// ---------- what changed between versions ----------

const artOnly = (x) => !x.delta && Object.keys(x.to).length;
const printsText = (o) => Object.entries(o).map(([p, n]) => `${n > 1 ? `${n}× ` : ""}${p}`).join(", ");
// version b against version a (by default the one before it), as a list or as pictures
let cmpMode = (() => { try { return localStorage.getItem("rb-diff-view") || "arts"; } catch { return "arts"; } })();
function compareSheet(deckId, bId, aId) {
  const deck = LIB.deck(deckId), versions = LIB.versions(deckId), bi = versions.findIndex((v) => v.id === bId);
  aId ||= versions[bi - 1]?.id;
  const opts = (sel) => versions.map((v) => `<option value="${esc(v.id)}"${v.id === sel ? " selected" : ""}>v${v.n} · ${day(v.created)}</option>`).join("");
  const d = sheet({ title: "Compare versions", cls: "wide tall", html: `<form class="row cmp-pick"><select name="a" aria-label="From">${opts(aId)}</select><span>→</span><select name="b" aria-label="To">${opts(bId)}</select><span class="grow"></span>${seg("", "mode", [["list", "List"], ["arts", "Cards"]], cmpMode)}</form><div class="cmp"></div>` });
  const f = $("form", d);
  const draw = () => {
    const a = LIB.version(f.a.value), b = LIB.version(f.b.value), diff = a && b ? diffDecks(a.list, b.list) : [];
    const groups = [["In", diff.filter((x) => x.delta > 0)], ["Out", diff.filter((x) => x.delta < 0)], ["Other art", diff.filter(artOnly)]].filter(([, l]) => l.length);
    const ofV = (v) => v && record(seriesOf(LIB.matches(deckId)).filter((m) => m.deckver === v.id)), ra = ofV(a), rb = ofV(b);
    const sum = (l) => l.reduce((s, x) => s + Math.abs(x.delta), 0);
    const head = `<p class="cmp-sum">${groups.map(([t, l]) => `<span class="dchip ${t === "In" ? "add" : t === "Out" ? "rem" : "art"}"><b>${t === "Other art" ? l.length : sum(l)}</b>${t.toLowerCase()}</span>`).join("")}
      ${ra?.n || rb?.n ? `<small>v${a.n} ${recordText(ra)}${ra.n ? ` ${pct(ra.pct)}` : ""} → v${b.n} ${recordText(rb)}${rb.n ? ` ${pct(rb.pct)}` : ""}</small>` : ""}</p>`;
    const art = (x) => {
      const p = Object.keys(x.to)[0] || Object.keys(x.from)[0], cls = x.delta > 0 ? "add" : x.delta < 0 ? "rem" : "art";
      return `<a class="art-item cmp-${cls}${x.card.landscape ? " land" : ""}" href="./#${encodeURIComponent(`id=${x.card.id}`)}" title="${esc(`${x.card.name}: ${x.before} → ${x.after}${Object.keys(x.from).length ? `\nwas ${printsText(x.from)}` : ""}${Object.keys(x.to).length ? `\nnow ${printsText(x.to)}` : ""}`)}">
        ${cardPic(x.card, { img: deckImg(deck, x.card, p) })}<span class="n">${x.delta ? signed(x.delta) : "◧"}</span><span class="was">${x.before}→${x.after}</span></a>`;
    };
    // the printings only where an art changed, not for copies of the card's own printing coming or going
    const arts = (x) => [...Object.keys(x.from), ...Object.keys(x.to)].some((p) => p !== x.card.id);
    const row = (x) => `<li class="cmp-${x.delta > 0 ? "add" : x.delta < 0 ? "rem" : "art"}${x.after ? "" : " gone"}"><b class="d">${x.delta ? signed(x.delta) : "◧"}</b>
      ${x.card.energy != null && !["Legend", "Battlefield", "Rune"].includes(x.card.type) ? `<img class="ic" src="icons/${x.card.energy}.svg" alt="${x.card.energy}">` : `<span class="ic"></span>`}<span class="pw">${powerIcons(x.card)}</span>
      <a href="./#${encodeURIComponent(`id=${x.card.id}`)}" data-img="${esc(deckImg(deck, x.card, Object.keys(x.to)[0]) || "")}">${esc(x.card.name)}</a>${x.section === "side" ? " <small>side</small>" : ""}
      <small class="was">${x.before} → ${x.after}${arts(x) ? ` · ${[Object.keys(x.from).length ? `was ${printsText(x.from)}` : "", Object.keys(x.to).length ? `now ${printsText(x.to)}` : ""].filter(Boolean).join(", ")}` : ""}</small></li>`;
    $(".cmp", d).innerHTML = !diff.length ? `<p class="empty">The same list.</p>` : head + (cmpMode === "arts" ? `<div class="cmp-cols">` : "") + groups.map(([t, l]) => cmpMode === "arts"
      ? `<div class="dsec wide"><h3>${t} <small>${t === "Other art" ? l.length : sum(l)}</small></h3><div class="deck-arts">${l.map(art).join("")}</div></div>`
      : `<div class="dsec"><h3>${t} <small>${t === "Other art" ? l.length : sum(l)}</small></h3><ul class="cards cmp-list">${l.map(row).join("")}</ul></div>`).join("") + (cmpMode === "arts" ? "</div>" : "");
  };
  f.onchange = (e) => {
    if (e.target.name === "mode") { cmpMode = e.target.value; try { localStorage.setItem("rb-diff-view", cmpMode); } catch { /* */ } }
    draw();
  };
  draw();
}

// taking a deck elsewhere: its deck code to copy (Piltover Archive, the TTS table, other tools), and Rift Atlas, the
// browser simulator, opened with the deck loaded (its hub reads ?deckCode=)
const riftAtlas = (code) => `https://play.riftatlas.com/?deckCode=${encodeURIComponent(code)}`;
const outActs = (d, v, cls = "chip-btn") => (v?.code ? `<span class="tile-acts"><button type="button" class="${cls}" data-copyc="${esc(v.code)}" data-what="Deck code" title="Copy the deck code (Piltover Archive, the TTS table, other tools)">⧉ Code</button><button type="button" class="${cls}" data-open="${esc(riftAtlas(v.code))}" title="Play it on Rift Atlas, the browser simulator">▶ Rift Atlas</button></span>` : "");
main.addEventListener("click", (e) => {
  const b = e.target.closest("[data-open]"); // a button, as a tile is a link already
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  window.open(b.dataset.open, "_blank", "noopener");
});
main.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-copyc]");
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  try { await navigator.clipboard.writeText(b.dataset.copyc); toast(`Copied · ${b.dataset.what}`); } catch { toast("Couldn't copy"); }
});

// a deck's tags, each a link to the decks with it
const tagChips = (tags = [], on = "") => tags.map((t) => `<a class="chip-btn tag" href="#tag/${encodeURIComponent(t)}" aria-pressed="${t === on}">${esc(tagText(t))}</a>`).join("");

// Whether a field's text may be saved as a deck: not without a card in it (the field says why), and only when asked if
// some of its lines are no cards here, as those would be lost
async function readable(field) {
  const d = readDeck(field.value), cards = [d.legend, d.champion, ...d.main, ...d.battlefields, ...d.runes, ...d.side].some(Boolean);
  field.parentElement.querySelector(".err")?.remove();
  if (!cards) {
    field.insertAdjacentHTML("afterend", `<p class="err" role="alert">${esc(d.unread.slice(0, 3).join(" · ") || "no cards in it")}</p>`);
    field.focus();
    return false;
  }
  const n = d.unread.length;
  return !n || ask(`${n === 1 ? "One line isn't" : `${n} lines aren't`} a card here and would be left out: ${d.unread.slice(0, 5).join(" · ")}${n > 5 ? " …" : ""}`, { yes: "Save without" });
}

function listView(tag = "") {
  document.title = "Riftbound decks";
  const tags = usual(LIB.decks().flatMap((x) => x.tags || []), 30);
  if (tag && !tags.includes(tag)) tag = "";
  const decks = LIB.decks().filter((d) => !tag || (d.tags || []).includes(tag)).sort((a, b) => (LIB.matches(b.id)[0]?.date || b.created || "").localeCompare(LIB.matches(a.id)[0]?.date || a.created || ""));
  const by = (s) => decks.filter((d) => d.status === s);
  const recent = seriesOf(LIB.matches()).slice(0, 12);
  const building = DRAFT.all().filter((x) => x.id.startsWith("new-"));
  const draftTile = (x) => { const l = CARD_BY_ID.get(x.legend), k = DRAFT.counts(x); return `<a class="deck-tile" href="./?build=${esc(x.id)}" style="${domainStyle(l)}">${cardPic(l)}<span class="body"><b>${esc(x.name || l?.champion || "New deck")}</b><small>${esc(l?.name || "")}</small><span class="todo">${k.main}/40</span></span></a>`; };
  main.innerHTML = `
    <div class="toolbar"><button type="button" class="btn filled" id="new-open">＋ New deck</button><a class="btn tonal" href="goldfish.html">Goldfish</a><button type="button" class="btn tonal" id="dice">🎲 Domains</button>
      ${tags.length ? `<span class="grow"></span><span class="tags"><a class="chip-btn" href="#" aria-pressed="${!tag}">All</a>${tagChips(tags, tag)}</span>` : ""}</div>
    ${tag ? "" : SHARE.offersHtml("deck")}
    ${building.length && !tag ? `<h2>Being built</h2><div class="decks">${building.map(draftTile).join("")}</div>` : ""}
    ${by("pinned").length ? `<h2>Pinned</h2><div class="decks">${by("pinned").map(deckTile).join("")}</div>` : ""}
    ${by("active").length ? `<h2>${by("pinned").length ? "Others" : "Decks"}</h2><div class="decks">${by("active").map(deckTile).join("")}</div>` : ""}
    ${by("archived").length ? `<details class="archived"><summary>Archived (${by("archived").length})</summary><div class="decks">${by("archived").map(deckTile).join("")}</div></details>` : ""}
    ${recent.length && !tag ? `<h2>Recent games</h2>${matchTable(recent, true)}` : ""}`;
  $("#dice").onclick = domainDice;
  $("#new-open").onclick = () => {
    const d = sheet({ title: "New deck", cls: "wide", html: `<button type="button" class="list-row build"><span class="lead" aria-hidden="true">＋</span><span><b>Build one</b></span></button><form class="fields">
      <label class="field"><span>or paste a deck code or list</span><textarea name="list" rows="9" class="mono" spellcheck="false" required placeholder="Legend:&#10;1 Jinx, Loose Cannon&#10;MainDeck:&#10;3 Blazing Scorcher&#10;…"></textarea></label>
      <label class="field"><span>Name</span><input name="name" placeholder="the legend's name" autocomplete="off"></label>
      <div class="row end"><button class="btn filled big">Save deck</button></div></form>` });
    const form = $("form", d);
    $(".build", d).onclick = () => { d.close(); pickLegend("", (id) => { if (id) location.href = `./?build=new&legend=${encodeURIComponent(id)}`; }, { title: "Legend", unknown: false }); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!(await readable(form.list))) return;
      const name = form.elements.name.value.trim(), r = LIB.save(null, form.list.value, name ? { name } : {});
      d.close();
      location.hash = `#d/${r.deck}`;
    };
  };
}

// ---------- domain dice: one or two domains at random, spun on slot-machine reels ----------

let diceCount = "any"; // "1", "2" or "any" (one or two)

function domainDice() {
  const d = sheet({ title: "Domains", cls: "dice", html: `
    ${seg("How many", "count", [["1", "One"], ["2", "Two"], ["any", "One or two"]], diceCount)}
    <div class="reels" aria-hidden="true"><div class="reel"><div class="strip"></div></div><div class="reel"><div class="strip"></div></div></div>
    <p class="dice-out" aria-live="polite"></p>
    <div class="row end"><button type="button" class="btn tonal legend-go" disabled>Find a legend</button><button type="button" class="btn filled roll">🎲 Roll</button></div>` });
  const reels = [...d.querySelectorAll(".reel")], out = $(".dice-out", d), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const icon = (x) => `<span class="face" style="--c:var(--${x})"><img src="icons/${x}.webp" alt=""></span>`;
  let picked = [], spinning = 0;
  const roll = () => {
    if (spinning) return;
    const n = diceCount === "any" ? 1 + (Math.random() < .5) : +diceCount;
    const pool = [...DOMAINS];
    picked = Array.from({ length: n }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    d.style.cssText = "";
    d.classList.remove("landed");
    out.textContent = "";
    $(".legend-go", d).disabled = true;
    reels.forEach((reel, i) => {
      reel.hidden = i >= n;
      if (i >= n) return;
      reel.classList.remove("hit");
      reel.style.setProperty("--c", `var(--${picked[i]})`);
      // a run of random faces ending on the pick; the strip slides up until the pick sits in the window
      const run = Array.from({ length: 18 + i * 8 }, () => DOMAINS[Math.floor(Math.random() * DOMAINS.length)]);
      const strip = $(".strip", reel);
      strip.getAnimations().forEach((a) => a.cancel());
      strip.innerHTML = [...run, picked[i]].map(icon).join("");
      const done = () => { reel.classList.add("hit"); if (!--spinning) land(); };
      spinning++;
      if (still) { strip.style.transform = `translateY(calc(var(--s) * -${run.length}))`; done(); return; }
      strip.animate([{ transform: "translateY(0)", filter: "blur(2px)" }, { offset: .7, filter: "blur(1px)" }, { transform: `translateY(calc(var(--s) * -${run.length}))`, filter: "blur(0)" }],
        { duration: 1300 + i * 550, easing: "cubic-bezier(.12,.75,.25,1.06)", fill: "forwards" }).finished.then(done);
    });
  };
  const land = () => {
    d.style.cssText = domainStyle({ domains: picked });
    d.classList.add("landed");
    out.innerHTML = picked.map((x) => `<b style="color:var(--${x})">${cap(x)}</b>`).join(" + ");
    $(".legend-go", d).disabled = false;
  };
  d.addEventListener("change", (e) => { if (e.target.name === "count") { diceCount = e.target.value; roll(); } });
  $(".roll", d).onclick = roll;
  $(".legend-go", d).onclick = () => {
    const q = picked.join(" ");
    d.close();
    pickLegend("", (id) => { if (id) location.href = `./?build=new&legend=${encodeURIComponent(id)}`; }, { title: "Legend", unknown: false, query: q });
  };
  roll();
}

// pin / unpin from a tile without opening it
main.addEventListener("click", (e) => {
  const b = e.target.closest("[data-pin]");
  if (!b) return;
  e.preventDefault();
  const d = LIB.deck(b.dataset.pin);
  LIB.setDeck(d.id, { status: d.status === "pinned" ? "active" : "pinned" });
});

// ---------- matches ----------

// matches as seriesOf has them, so a best of 3 is always there with all its games
function matchTable(units, withDeck = false) {
  if (!units.length) return `<p class="note">No games${withDeck ? "" : " with these filters"}.</p>`;
  const vers = new Map();
  const vn = (id) => { if (!id) return ""; if (!vers.has(id)) vers.set(id, LIB.version(id)?.n); return vers.get(id) ? `v${vers.get(id)}` : ""; };
  const game = (m, inSeries) => {
    const opp = cardOf(m.oppLegend);
    const about = [inSeries ? "" : withDeck ? LIB.deck(m.deck)?.name || (m.deck ? "deleted deck" : "no deck") : vn(m.deckver), inSeries ? "" : day(m.date), m.game ? `game ${m.game}` : "", m.first == null ? "" : m.first ? "went first" : "went second", inSeries ? "" : m.event, SOURCES[m.source]].filter(Boolean);
    const score = m.me || m.opp ? `${scoreOf(m.me)}–${scoreOf(m.opp)}` : "";
    return `<li><button type="button" class="list-row ${esc(m.result || "")}" data-m="${esc(m.id)}">
      ${inSeries ? "" : cardPic(opp)}
      <span class="txt"><b>${inSeries ? `Game ${m.game || "?"}` : opp ? esc(opp.name) : "Unknown legend"}${m.oppName && !inSeries ? ` <small>${esc(m.oppName)}</small>` : ""}</b><small>${esc(about.filter((x) => !inSeries || !/^game /.test(x)).join(" · "))}</small>
        ${m.needsNotes || (m.tags || []).length || m.notes ? `<span class="notes">${m.needsNotes ? `<span class="todo">write notes</span> ` : ""}${(m.tags || []).map((t) => `<span class="chip tag">${esc(tagText(t))}</span>`).join(" ")} ${esc((m.notes || "").slice(0, 90))}${(m.notes || "").length > 90 ? "…" : ""}</span>` : ""}</span>
      <span class="res" title="${["me", "opp"].map((w) => `${w === "me" ? "me" : "opponent"}: ${KINDS.map((k) => `${m[w]?.[k] || 0} ${k}`).join(", ")}`).join("\n")}"><b>${esc(m.result || "?")}</b><small>${score}</small></span></button></li>`;
  };
  // a best of 3: one row for the series, its games under it
  const series = (s) => {
    const opp = cardOf(s.oppLegend);
    const about = [withDeck ? LIB.deck(s.deck)?.name || (s.deck ? "deleted deck" : "no deck") : vn(s.deckver), day(s.date), `best of 3`, s.event, SOURCES[s.source]].filter(Boolean);
    return `<li class="series"><div class="list-row ${esc(s.result)}">${cardPic(opp)}
      <span class="txt"><b>${opp ? esc(opp.name) : "Unknown legend"}${s.oppName ? ` <small>${esc(s.oppName)}</small>` : ""}</b><small>${esc(about.join(" · "))}</small>${s.needsNotes ? `<span class="notes"><span class="todo">write notes</span></span>` : ""}</span>
      <span class="res" title="Best of 3: games won and lost"><b>${esc(s.result)}</b><small class="bo3">Bo3 · ${s.wins.me}–${s.wins.opp}</small></span></div>
      <ul class="games sub">${s.games.map((m) => game(m, true)).join("")}</ul></li>`;
  };
  return `<ul class="games">${units.map((u) => (u.series ? series(u) : game(u, false))).join("")}</ul>`;
}
main.addEventListener("click", (e) => {
  const tr = e.target.closest("[data-m]");
  if (!tr) return;
  const id = tr.dataset.m;
  matchDialog({ id, ...STORE.get("match", id) });
});

// ---------- one deck ----------

// the list as text (in columns) or as the cards' pictures, each with its count
let listMode = (() => { try { return localStorage.getItem("rb-deck-view") || "list"; } catch { return "list"; } })();
// another's custom card (CUSTOM.look) is on this page only
const cardHref = (c) => (c.guest ? "" : `href="./#${encodeURIComponent(`id=${c.id}`)}"`);
// maybe: the cards considered too (a deck of yours, at its current version)
function listHtml(list, deck, { arts = listMode === "arts", maybe = false } = {}) {
  const d = readDeck(list);
  // "have" only once there is a collection; against the copies of the whole deck (chosen champion and sideboard included)
  const tracking = STORE.all("coll").length > 0, need = new Map();
  for (const c of [d.legend, d.champion, ...d.main, ...d.battlefields, ...d.runes, ...(d.side || [])].filter(Boolean)) need.set(c.id, (need.get(c.id) || 0) + 1);
  // copies grouped by card and printing: [[card, n, printing id]]
  const inOrder = (copies) => {
    const m = new Map();
    for (const [c, p] of copies) { const e = m.get(p) || [c, 0, p]; e[1]++; m.set(p, e); }
    return [...m.values()];
  };
  const group = (copies) => sortDeck(inOrder(copies));
  const banned = (c) => (c.banned ? ` ${bannedBadge(c)}` : "");
  const row = ([c, n, p]) => {
    const have = c.printings.reduce((s, p) => s + COLL.n(p.id), 0), want = need.get(c.id) || n;
    return `<li><span class="n">${n}</span>${c.energy != null && !["Legend", "Battlefield", "Rune"].includes(c.type) ? `<img class="ic" src="icons/${c.energy}.svg" alt="${c.energy}">` : `<span class="ic"></span>`}<span class="pw">${powerIcons(c)}</span>
      <a ${cardHref(c)} data-img="${esc(deckImg(deck, c, p) || "")}">${esc(c.name)}</a>${p !== c.id ? ` <small class="prt">${esc(p)}</small>` : ""}${domainIcons(c)}${banned(c)}${c.errata ? ` <button type="button" class="errata-b" data-card="${esc(c.id)}" title="Errata: ${esc(c.errata)}">errata</button>` : ""}${rulingsOf(c.id).length ? ` <button type="button" class="errata-b ruled" data-card="${esc(c.id)}" title="Your rulings">§ ${rulingsOf(c.id).length}</button>` : ""}${tracking && have < want ? ` <small class="miss" title="the deck needs ${want}, you have ${have}">have ${have}</small>` : ""}</li>`;
  };
  const art = ([c, n, p]) => {
    const have = c.printings.reduce((s, p) => s + COLL.n(p.id), 0), want = need.get(c.id) || n;
    return `<a class="art-item${c.landscape ? " land" : ""}" ${cardHref(c)} title="${esc(`${c.name}${p !== c.id ? ` · ${p}` : ""}`)}">${cardPic(c, { img: deckImg(deck, c, p) })}<span class="n">${n}</span>${c.banned ? `<span class="miss">banned</span>` : ""}${tracking && have < want ? `<span class="miss" title="you have ${have}">have ${have}</span>` : ""}</a>`;
  };
  const k = deckCopies(d);
  const sec = (title, cards) => {
    if (!cards.length) return "";
    const rows = group(cards);
    return arts ? `<div class="dsec wide"><h3>${title} <small>${cards.length}</small></h3><div class="deck-arts">${rows.map(art).join("")}</div></div>`
      : `<div class="dsec"><h3>${title} <small>${cards.length}</small></h3><ul class="cards">${rows.map(row).join("")}</ul></div>`;
  };
  const mainCards = d.champion ? [d.champion, ...d.main] : d.main;
  k.maybe = maybe ? withArts(Object.entries(deck?.maybe || {}).flatMap(([id, n]) => (CARD_BY_ID.has(id) ? Array(n).fill(CARD_BY_ID.get(id)) : [])), clonePool(deck?.maybeArts)) : [];
  const own = d.custom?.length ? `<p class="note">Custom cards: ${esc(d.custom.join(", "))}</p>` : "";
  const ok = own + (d.problems.length ? `<ul class="problems">${d.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : `<p class="legal-ok">✓ ${mainCards.length}</p>`);
  // the pictures: the main deck in curve order, then what sits beside it on the table
  if (arts) {
    const block = (title, cards, sorted = true) => cards.length ? `<div class="dsec wide"><h3>${title} <small>${cards.length}</small></h3><div class="deck-arts">${(sorted ? group(cards) : inOrder(cards)).map(art).join("")}</div></div>` : "";
    return `${block("Legend and champion", [...k.legend, ...k.champion], false)}${block("Deck", k.main)}${block("Runes", k.runes, false)}${block("Battlefields", k.battlefields, false)}${block("Sideboard", k.side)}${ok}${block("Considering", k.maybe)}`;
  }
  return `${sec("Legend", k.legend)}${sec("Chosen champion", k.champion)}
    ${groupDeck(inOrder(k.main)).map((g) => `<div class="dsec"><h3>${esc(g.title || "Main deck")} <small>${g.n}</small></h3><ul class="cards">${g.entries.map(row).join("")}</ul></div>`).join("")}
    ${sec("Battlefields", k.battlefields)}${sec("Runes", k.runes)}${sec("Sideboard", k.side)}
    ${ok}${sec("Considering", k.maybe)}`;
}

// ---------- a deck of somebody else's ----------

async function sharedView(how, key) {
  const at = location.hash, offer = how === "o" ? STORE.get("sent", key) : null;
  if (how === "o" && !offer?.deck) return void (location.hash = "");
  let data = offer?.deck;
  if (!data) {
    if (!main.querySelector(`[data-shared="${key}"]`)) main.innerHTML = `<p class="empty">Loading…</p>`;
    data = await SHARE.get(key);
    if (location.hash !== at) return;
  }
  if (data.kind === "coll") return location.replace(`collection.html#s/${key}`);
  const back = `<a class="btn tonal" href="#" aria-label="Back to the decks">←<span class="lbl"> Decks</span></a>`;
  if (data.error) { main.innerHTML = `<div class="toolbar">${back}</div><p class="empty">${esc(data.error)}</p>`; return; }
  const list = CUSTOM.look(data), r = readDeck(list), legend = r.legend, from = offer?.from || data.by, name = String(data.name || "A deck"), code = typeof data.code === "string" ? data.code : "";
  const had = data.origin && LIB.decks().find((d) => d.origin === data.origin), mine = data.mine && LIB.deck(data.mine);
  const customs = [...new Set([r.legend, r.champion, ...r.main, ...r.battlefields, ...r.side].filter((c) => c?.guest))];
  const swaps = CUSTOM.swaps(data);
  document.title = `${name} · Riftbound decks`;
  main.innerHTML = `
    <div class="toolbar" data-shared="${esc(key)}">${back}<span class="grow"></span>
      ${outActs({}, { code }, "btn tonal")}
      ${customs.length ? "" : `<a class="btn tonal" href="goldfish.html#${encodeURIComponent(code || list)}">Goldfish</a>`}
      ${mine ? `<a class="btn filled" href="#d/${esc(mine.id)}">Your deck</a>`
        : had ? `<button type="button" class="btn tonal" id="add-new">Add as another deck</button><button type="button" class="btn filled" id="add-to">Update your copy</button>` : `<button type="button" class="btn filled" id="add-new">Add to my decks</button>`}
    </div>
    <div class="deck-head"><span class="cover-b">${cardPic(legend, { cls: "legend" })}</span>
      <div class="grow"><h2 class="title">${esc(name)}</h2>
        <p class="sub">${esc(legend?.name || "no legend")}${data.date ? ` · ${SHARE.date(data.date)}` : ""}${from ? ` · from ${esc(from)}` : ""}</p>
        ${offer?.note ? `<p><q>${esc(offer.note)}</q></p>` : ""}${mine ? `<p class="note">As others see it.</p>` : ""}
        ${swaps.length ? `<p class="note">Its own tokens on Tabletop Simulator: ${swaps.map(([t, , n]) => `<b>${esc(n)}</b> instead of ${esc(t)}`).join(", ")}.</p>` : ""}</div></div>
    <section class="deck-list"><h2>List<span class="grow"></span><form id="view-form">${seg("", "view", [["list", "List"], ["arts", "Cards"]], listMode)}</form></h2>
      <div id="list" class="${listMode}">${listHtml(list, null)}</div></section>
    ${customs.length ? `<section><h2>Custom cards</h2><div class="own-shown">${customs.map((c) => `<figure>${cardPic(c)}<figcaption><b>${esc(c.name)}</b><small>${esc([c.supertype, c.type].filter(Boolean).join(" "))}</small><p>${richText(c.text, null)}</p></figcaption></figure>`).join("")}</div></section>` : ""}`;
  $("#view-form").onchange = (e) => { listMode = e.target.value; $("#list").className = listMode; $("#list").innerHTML = listHtml(list, null); };
  const add = (into) => async (e) => {
    e.target.disabled = true;
    const x = await SHARE.add(data, into);
    location.hash = `#d/${x.deck}`;
    if (offer) STORE.del("sent", key);
    toast(into ? (x.created ? `Now v${LIB.version(x.version)?.n}` : "Your copy is up to date") : "Added to your decks");
  };
  if ($("#add-new")) $("#add-new").onclick = add(null);
  if ($("#add-to")) $("#add-to").onclick = add(had.id);
}

const filters = { deck: null, ver: "", opp: "", first: "", tag: "" }; // of the deck shown
function deckView(id, verId) {
  const d = LIB.deck(id), versions = LIB.versions(id);
  if (filters.deck !== id) Object.assign(filters, { deck: id, ver: "", opp: "", first: "", tag: "" });
  const cur = LIB.version(d.version), shown = (verId && LIB.version(verId)) || cur;
  const legend = CARD_BY_ID.get(d.legend), all = LIB.matches(id);
  document.title = `${d.name} · Riftbound decks`;
  const fits = (m) => (!filters.ver || m.deckver === filters.ver) && (!filters.opp || cardIdOf(m.oppLegend) === filters.opp)
    && (filters.first === "" || String(m.first) === filters.first) && (!filters.tag || (m.tags || []).includes(filters.tag));
  // a best of 3 counts once (seriesOf), and is shown whole if one of its games fits; going first or second is a game's
  const matches = seriesOf(all), ms = matches.filter((u) => (u.games || [u]).some(fits)), r = record(matches), rg = record(all), bo3 = matches.some((m) => m.series);
  const statRows = (rows, label) => rows.map((x) => `<tr><td>${label(x.key)}</td><td class="n">${recordText(x)}</td><td class="n">${pct(x.pct)}</td></tr>`).join("");
  const tags = [...new Set(all.flatMap((m) => m.tags || []))].sort();
  const opps = [...new Set(all.map((m) => cardIdOf(m.oppLegend)).filter(Boolean))];
  const listNow = () => (shown ? listHtml(shown.list, LIB.deck(id), { maybe: shown === cur }) : "");
  const pick = (key, options, label) => `<select name="${key}" aria-label="${label}"${key === "group" && listMode === "arts" ? " hidden" : ""}>${options.map(([v, l]) => `<option value="${esc(v)}"${v === DECK_VIEW[key] ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  main.innerHTML = `
    <div class="toolbar">
      <a class="btn tonal" href="#" aria-label="Back to the decks">←<span class="lbl"> Decks</span></a><span class="grow"></span>
      <a class="btn filled" href="play.html#deck=${esc(id)}">▶ Play</a>
      ${outActs(d, cur, "btn tonal")}
      <a class="btn tonal" href="./?build=${esc(id)}">${DRAFT.get(id) ? "Go on building" : "Build"}</a>
      <button type="button" class="btn tonal" id="log">Log a game</button>
      ${cur ? `<a class="btn tonal" href="goldfish.html#${encodeURIComponent(cur.code || cur.list)}">Goldfish</a>` : ""}
      <details class="more"><summary class="icon-btn" aria-label="More" title="More">⋯</summary><div class="menu">
        <button type="button" data-act="pin">${d.status === "pinned" ? "Unpin" : "★ Pin"}</button>
        <button type="button" data-act="archive">${d.status === "archived" ? "Take out of the archive" : "Archive"}</button>
        <button type="button" data-act="tags">Tags…</button>
        ${cur ? `<button type="button" data-act="share">Share…</button>` : ""}
        <hr>
        ${cur?.code ? `<button type="button" data-copy="${esc(cur.code)}">Copy deck code</button>` : ""}
        ${cur ? `<button type="button" data-copy="${esc(cur.list)}">Copy list</button>` : ""}
        ${cur ? `<button type="button" data-act="rules">Rulings</button>` : ""}
        ${cur ? `<button type="button" data-act="edit">Edit as text</button>` : ""}
        <hr>
        <button type="button" data-act="del" class="danger-text">Delete</button>
      </div></details>
    </div>
    <div class="deck-head">
      <button type="button" class="cover-b" id="cover" title="Cover card">${coverPic(d, "legend")}</button>
      <div class="grow">
        <input class="title" id="name" value="${esc(d.name)}" aria-label="Deck name">
        <p class="sub">${esc(legend?.name || "no legend")} · ${recordText(r)}${r.n ? ` · ${pct(r.pct)}` : ""}${bo3 ? ` · games ${recordText(rg)}` : ""}</p>
        <div class="tags">${d.status === "pinned" ? `<span class="chip">★ Pinned</span>` : d.status === "archived" ? `<span class="chip">Archived</span>` : ""}${tagChips(d.tags || [])}</div>
      </div>
    </div>
    <section class="deck-list">
        <h2>${shown === cur ? "List" : "Version"} ${shown ? `<small>v${shown.n} · ${day(shown.created)}</small>` : ""}<span class="grow"></span>
          ${shown && shown !== cur ? `<a class="btn tonal" href="#d/${esc(id)}">Current</a><button type="button" class="btn filled" id="restore">Use this version again</button>` : ""}
          <form id="view-form">${pick("group", DECK_GROUPS, "Groups")}${pick("sort", DECK_SORTS, "Sort")}${seg("", "view", [["list", "List"], ["arts", "Cards"]], listMode)}</form></h2>
        ${shown?.notes ? `<p class="vnote">${esc(shown.notes)}</p>` : ""}
        <form id="edit-form" hidden><textarea name="list" rows="14" class="mono" spellcheck="false">${esc(cur?.list || "")}</textarea>
          <div class="row"><button type="button" class="btn text cancel">Cancel</button><button class="btn filled">Save as new version</button></div></form>
        <div id="list" class="${listMode}">${listNow()}</div>
    </section>
    ${cur ? tokensHtml(d, cur) : ""}
    <div class="cols3">
      <section>
        <h2>Notes</h2>
        <textarea id="notes" rows="8" placeholder="Plan, mulligans, matchups…">${esc(d.notes || "")}</textarea>
      </section>
      <section>
        <h2>Versions</h2>
        <ol class="versions" reversed>${versions.slice().reverse().map((v, i, arr) => {
          const prev = arr[i + 1], diff = prev ? diffDecks(prev.list, v.list) : [], vr = record(matches.filter((m) => m.deckver === v.id));
          return `<li class="${v.id === shown?.id ? "on" : ""}"><div class="vhead"><a href="#d/${esc(id)}/${esc(v.id)}">v${v.n}</a> <small>${day(v.created)}${vr.n ? ` · ${recordText(vr)} ${pct(vr.pct)}` : ""}</small>
            ${prev ? `<button type="button" class="btn text small" data-cmp="${esc(v.id)}" title="v${v.n} against v${prev.n}, as a list or as pictures">Compare</button>` : ""}<button type="button" class="btn text small" data-note="${esc(v.id)}">${v.notes ? "Edit note" : "Add note"}</button></div>
            ${v.notes ? `<p class="vnote">${esc(v.notes)}</p>` : ""}
            <div class="diff">${prev ? diffChips(d, diff, 8) || "<small>same list</small>" : "<small>first version</small>"}</div></li>`;
        }).join("")}</ol>
      </section>
      <section>
        ${r.n ? `<h2>Record</h2>` : ""}
        ${r.n ? `<table class="gf-table rec"><tbody>
          <tr class="cur"><th>${bo3 ? "Matches" : "All games"}</th><td class="n">${recordText(r)}</td><td class="n">${pct(r.pct)}</td></tr>
          ${bo3 ? `<tr><td>Games</td><td class="n">${recordText(rg)}</td><td class="n">${pct(rg.pct)}</td></tr>` : ""}
          ${statRows(recordBy(all.filter((m) => m.first != null), (m) => m.first), (k) => (k ? "Going first" : "Going second"))}
          <tr><th colspan="3">By version</th></tr>${statRows(recordBy(matches, (m) => m.deckver), (k) => `v${LIB.version(k)?.n ?? "?"}`)}
          <tr><th colspan="3">Against</th></tr>${statRows(recordBy(matches, (m) => cardIdOf(m.oppLegend) || ""), (k) => esc(legendName(k)))}
        </tbody></table>` : ""}
        <h2>Games</h2>
        ${all.length ? `<div class="row filters">
          <select data-f="ver"><option value="">all versions</option>${versions.map((v) => `<option value="${esc(v.id)}"${filters.ver === v.id ? " selected" : ""}>v${v.n}</option>`).join("")}</select>
          <select data-f="opp"><option value="">any opponent</option>${opps.map((o) => `<option value="${esc(o)}"${filters.opp === o ? " selected" : ""}>${esc(legendName(o))}</option>`).join("")}</select>
          <select data-f="first"><option value="">first or second</option><option value="true"${filters.first === "true" ? " selected" : ""}>going first</option><option value="false"${filters.first === "false" ? " selected" : ""}>going second</option></select>
          ${tags.length ? `<select data-f="tag"><option value="">any tag</option>${tags.map((t) => `<option${filters.tag === t ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>` : ""}
        </div>` : ""}
        ${matchTable(ms)}
      </section>
    </div>`;

  $("#view-form").onchange = (e) => {
    if (e.target.name !== "view") DECK_VIEW.set(e.target.name, e.target.value);
    else {
      listMode = e.target.value;
      try { localStorage.setItem("rb-deck-view", listMode); } catch { /* */ }
      e.currentTarget.elements.group.hidden = listMode === "arts";
    }
    $("#list").className = listMode;
    $("#list").innerHTML = listNow();
  };
  $("#name").onchange = (e) => LIB.setDeck(id, { name: e.target.value.trim() || d.name });
  let t;
  $("#notes").oninput = (e) => { clearTimeout(t); t = setTimeout(() => LIB.setDeck(id, { notes: e.target.value }), 600); };
  $("#notes").onblur = (e) => { clearTimeout(t); if (e.target.value !== (LIB.deck(id).notes || "")) LIB.setDeck(id, { notes: e.target.value }); };
  main.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast("Copied"); } catch { toast("Couldn't copy"); }
    b.closest("details").open = false;
  }));
  main.querySelectorAll(".filters select").forEach((s) => (s.onchange = () => { filters[s.dataset.f] = s.value; route(); }));
  $("#log").onclick = () => matchDialog({ deck: id, deckver: d.version });
  const del = async () => {
    if (await ask(`Delete "${d.name}" and its ${versions.length} versions? Its ${all.length} games stay (as "deleted deck"). Archiving keeps it all, just out of the way.`, { yes: "Delete", danger: true })) {
      LIB.removeDeck(id); location.hash = "";
    }
  };
  $("#cover").onclick = () => coverSheet(id);
  main.querySelectorAll("[data-token]").forEach((s) => (s.onchange = () => {
    LIB.noteTokens(id);
    LIB.setDeck(id, { instead: { ...LIB.deck(id).instead, [s.dataset.token]: s.value || null } });
    route();
    main.querySelector(`[data-token="${s.dataset.token}"]`)?.focus();
  }));
  const ef = $("#edit-form");
  const acts = {
    pin: () => LIB.setDeck(id, { status: d.status === "pinned" ? "active" : "pinned" }),
    archive: () => LIB.setDeck(id, { status: d.status === "archived" ? "active" : "archived" }),
    tags: () => tagsSheet(id),
    share: () => SHARE.open("deck", { ref: id, name: LIB.deck(id).name }),
    rules: () => rulingsSheet(cardsOfList(cur.list)),
    edit: () => { ef.hidden = false; $("#list").hidden = true; ef.list.focus(); },
    del,
  };
  main.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => { b.closest("details").open = false; acts[b.dataset.act](); }));
  ef.querySelector(".cancel").onclick = () => { ef.hidden = true; $("#list").hidden = false; };
  ef.onsubmit = async (e) => { e.preventDefault(); if (await readable(ef.list)) { LIB.save(id, ef.list.value); route(); } };
  main.querySelectorAll("[data-cmp]").forEach((b) => (b.onclick = () => compareSheet(id, b.dataset.cmp)));
  main.querySelectorAll("[data-note]").forEach((b) => (b.onclick = () => noteSheet(b.dataset.note)));
  if ($("#restore")) $("#restore").onclick = () => { LIB.save(id, shown.list); location.hash = `#d/${id}`; };
}

// the table's tokens its cards make, and which of yours comes instead of each on Tabletop Simulator
function tokensHtml(d, v) {
  const own = CUSTOM.all().filter((c) => c.supertype === "Token"), made = own.some((c) => !c.gone) ? tokensMade(readDeck(v.list)) : [];
  return made.length ? `<section class="deck-tokens"><h2>Tokens <small>on Tabletop Simulator</small></h2><div>${made.map((t) => {
    const at = LIB.tokenIn(d, t), first = (c) => (c.replaces === t ? 0 : 1);
    return `<label class="field"><span>${esc(t)}</span><select data-token="${esc(t)}"><option value="">the table's</option>${own.filter((c) => !c.gone || c.id === at)
      .sort((a, b) => first(a) - first(b) || a.name.localeCompare(b.name)).map((c) => `<option value="${esc(c.id)}"${c.id === at ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select>${at ? cardPic(CARD_BY_ID.get(at)) : ""}</label>`;
  }).join("")}</div></section>` : "";
}

// a version's note: what's new in it and why
function noteSheet(verId) {
  const v = LIB.version(verId);
  const d = sheet({ title: `Note on v${v.n}`, html: `<form><textarea name="notes" rows="6" placeholder="What's new in it, and why…" aria-label="Note">${esc(v.notes || "")}</textarea><div class="row end"><button class="btn filled">Save</button></div></form>` });
  const f = $("form", d);
  f.notes.focus();
  f.onsubmit = (e) => { e.preventDefault(); d.close(); LIB.noteVersion(verId, f.notes.value.trim()); };
}

// a deck's tags: ticked chips of the usual ones, and a field for a new one
function tagsSheet(id) {
  const d = sheet({ title: "Tags", html: `<form>${tagInput("tags", LIB.deck(id).tags || [], usual(LIB.decks().flatMap((x) => x.tags || [])))}<div class="row end"><button class="btn filled">Save</button></div></form>` });
  const f = $("form", d);
  f.onsubmit = (e) => {
    e.preventDefault();
    const typed = $(".tag-new", f);
    if (typed.value.trim()) addTag(typed); // typed and not taken with Enter
    const tags = splitTags(f.elements.tags.value); d.close(); LIB.setDeck(id, { tags });
  };
}

// the deck's picture: any printing of its cards first, or any card at all
function coverSheet(id) {
  const deck = LIB.deck(id), v = deck.version && LIB.version(deck.version), r = v ? readDeck(v.list) : null;
  const own = [...new Set([CARD_BY_ID.get(deck.legend), r?.champion, ...(r?.main || []), ...(r?.battlefields || [])].filter(Boolean))];
  const d = sheet({ title: "Cover", cls: "wide tall", html: `<input type="search" class="find" placeholder="Any card" aria-label="Find a card" autocomplete="off" spellcheck="false"><div class="cover-grid"></div>
    <div class="row end sticky"><button type="button" class="btn text legend"${deck.cover ? "" : " disabled"}>The legend</button></div>` });
  const tile = (c, p) => `<button type="button" data-p="${esc(p.id)}" aria-pressed="${deck.cover === p.id}" title="${esc(`${c.name} · ${p.id}`)}">${cardPic(c, { img: langImg(p, deckLang(deck, c.id, p.id)) })}</button>`;
  const draw = () => {
    const words = $(".find", d).value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const cards = words.length ? CARDS.filter((c) => c.supertype !== "Token" && !c.gone && words.every((w) => c.name.toLowerCase().includes(w))).slice(0, 40) : own;
    $(".cover-grid", d).innerHTML = cards.flatMap((c) => c.printings.filter((p) => p.img).map((p) => tile(c, p))).join("") || `<p class="empty">No card like that.</p>`;
  };
  let t;
  $(".find", d).oninput = () => { clearTimeout(t); t = setTimeout(draw, 150); };
  const set = (cover) => { d.close(); LIB.setDeck(id, { cover }); };
  $(".cover-grid", d).onclick = (e) => { const b = e.target.closest("[data-p]"); if (b) set(b.dataset.p); };
  $(".legend", d).onclick = () => set(null);
  draw();
}

main.addEventListener("click", (e) => { const b = e.target.closest("[data-card]"); if (b) cardRulings(CARD_BY_ID.get(b.dataset.card)); });


window.addEventListener("hashchange", go);
// edits from another tab or device; not while typing in this one
STORE.on((kinds) => {
  if (!["deck", "deckver", "match", "coll", "ruling", "draft", "sent"].some((k) => kinds.has(k))) return;
  if (document.activeElement?.matches("input:not([type=radio]), textarea") && main.contains(document.activeElement)) return;
  if ($("dialog[open]")) return;
  route();
});
route();
