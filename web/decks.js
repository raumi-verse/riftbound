"use strict";
// The Decks page: your decks (pinned, active, archived), one deck with its list, versions, notes, record and matches.
// #            the list
// #d/<id>      one deck (#d/<id>/<version id> shows an older version)

const main = $("#lib");

function route() {
  const [, id, ver] = location.hash.match(/^#d\/([^/]+)(?:\/(.+))?/) || [];
  if (id && LIB.deck(id)) deckView(id, ver); else listView();
}
// moving between the list and a deck: the deck's picture travels along
const artOf = (id) => [...main.querySelectorAll("[data-deck]")].find((x) => x.dataset.deck === id)?.querySelector(".pic");
let here = location.hash;
function go() {
  const from = (here.match(/^#d\/([^/]+)/) || [])[1], to = (location.hash.match(/^#d\/([^/]+)/) || [])[1];
  here = location.hash;
  if (from === to) return route();
  const a = !from && to && artOf(to);
  if (a) a.style.viewTransitionName = "deck-art";
  smoothly(() => { route(); scrollTo(0, 0); const b = from && !to && artOf(from); if (b) b.style.viewTransitionName = "deck-art"; });
}

// ---------- the list ----------

function deckTile(d) {
  const legend = CARD_BY_ID.get(d.legend), ms = LIB.matches(d.id), r = record(ms), v = d.version && LIB.version(d.version);
  const miss = v ? missing(v.list).reduce((n, x) => n + x.need - x.have, 0) : 0;
  return `<a class="deck-tile" href="#d/${esc(d.id)}" data-deck="${esc(d.id)}" style="${domainStyle(legend)}">
    ${coverPic(d)}
    <span class="body"><b>${esc(d.name)}</b><small>${esc(legend?.name || "no legend")}${v ? ` · v${v.n}` : ""}</small>
      <span class="rec">${recordText(r)}${r.n ? ` <small>${pct(r.pct)}</small>` : ""}${ms[0] ? ` <small>· ${day(ms[0].date)}</small>` : ""}</span>
      ${miss ? `<span class="miss" title="cards you have fewer copies of than the deck needs">${miss} missing</span>` : ""}
      ${ms.some((m) => m.needsNotes) ? `<span class="todo" title="games from the table without notes yet">notes to write</span>` : ""}${DRAFT.get(d.id) ? `<span class="todo">being built</span>` : ""}</span>
    <button type="button" class="pin${d.status === "pinned" ? " on" : ""}" data-pin="${esc(d.id)}" title="${d.status === "pinned" ? "Unpin" : "Pin: your main decks, on top everywhere"}">★</button></a>`;
}

function listView() {
  document.title = "Riftbound decks";
  const decks = LIB.decks().sort((a, b) => (LIB.matches(b.id)[0]?.date || b.created || "").localeCompare(LIB.matches(a.id)[0]?.date || a.created || ""));
  const by = (s) => decks.filter((d) => d.status === s);
  const recent = LIB.matches().slice(0, 12);
  const building = DRAFT.all().filter((x) => x.id.startsWith("new-"));
  const draftTile = (x) => { const l = CARD_BY_ID.get(x.legend), k = DRAFT.counts(x); return `<a class="deck-tile" href="./?build=${esc(x.id)}" style="${domainStyle(l)}">${cardPic(l)}<span class="body"><b>${esc(x.name || l?.champion || "New deck")}</b><small>${esc(l?.name || "")}</small><span class="todo">${k.main}/40</span></span></a>`; };
  main.innerHTML = `
    <div class="head"><h1>Decks</h1><span class="grow"></span><a class="btn text" href="goldfish.html">Goldfish</a><button type="button" class="btn filled" id="new-open">＋ New deck</button></div>
    ${building.length ? `<h2>Being built</h2><div class="decks">${building.map(draftTile).join("")}</div>` : ""}
    ${by("pinned").length ? `<h2>Pinned</h2><div class="decks">${by("pinned").map(deckTile).join("")}</div>` : ""}
    ${by("active").length ? `<h2>${by("pinned").length ? "Others" : "Decks"}</h2><div class="decks">${by("active").map(deckTile).join("")}</div>` : ""}
    ${by("archived").length ? `<details class="archived"><summary>Archived (${by("archived").length})</summary><div class="decks">${by("archived").map(deckTile).join("")}</div></details>` : ""}
    ${recent.length ? `<h2>Recent games</h2>${matchTable(recent, true)}` : ""}`;
  $("#new-open").onclick = () => {
    const d = sheet({ title: "New deck", cls: "wide", html: `<button type="button" class="list-row build"><span class="lead" aria-hidden="true">＋</span><span><b>Build one</b></span></button><form class="fields">
      <label class="field"><span>or paste a deck code or list</span><textarea name="list" rows="9" class="mono" spellcheck="false" required placeholder="Legend:&#10;1 Jinx, Loose Cannon&#10;MainDeck:&#10;3 Blazing Scorcher&#10;…"></textarea></label>
      <label class="field"><span>Name</span><input name="name" placeholder="the legend's name" autocomplete="off"></label>
      <div class="row end"><button class="btn filled big">Save deck</button></div></form>` });
    const form = $("form", d);
    $(".build", d).onclick = () => { d.close(); pickLegend("", (id) => { if (id) location.href = `./?build=new&legend=${encodeURIComponent(id)}`; }, { title: "Legend", unknown: false }); };
    form.onsubmit = (e) => {
      e.preventDefault();
      const name = form.elements.name.value.trim(), r = LIB.save(null, form.list.value, name ? { name } : {});
      d.close();
      location.hash = `#d/${r.deck}`;
    };
  };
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

function matchTable(ms, withDeck = false) {
  if (!ms.length) return `<p class="note">No games${withDeck ? "" : " with these filters"}.</p>`;
  const vers = new Map();
  const vn = (id) => { if (!id) return ""; if (!vers.has(id)) vers.set(id, LIB.version(id)?.n); return vers.get(id) ? `v${vers.get(id)}` : ""; };
  return `<ul class="games">${ms.map((m) => {
    const opp = cardOf(m.oppLegend);
    const about = [withDeck ? LIB.deck(m.deck)?.name || (m.deck ? "deleted deck" : "no deck") : vn(m.deckver), day(m.date), m.game ? `game ${m.game}` : "", m.first == null ? "" : m.first ? "went first" : "went second", m.event, m.source === "tts" ? "TTS" : ""].filter(Boolean);
    const score = m.me || m.opp ? `${scoreOf(m.me)}–${scoreOf(m.opp)}` : "";
    return `<li><button type="button" class="list-row ${esc(m.result || "")}" data-m="${esc(m.id)}">
      ${cardPic(opp)}
      <span class="txt"><b>${opp ? esc(opp.name) : "Unknown legend"}${m.oppName ? ` <small>${esc(m.oppName)}</small>` : ""}</b><small>${esc(about.join(" · "))}</small>
        ${m.needsNotes || (m.tags || []).length || m.notes ? `<span class="notes">${m.needsNotes ? `<span class="todo">write notes</span> ` : ""}${(m.tags || []).map((t) => `<span class="chip">${esc(t)}</span>`).join(" ")} ${esc((m.notes || "").slice(0, 90))}${(m.notes || "").length > 90 ? "…" : ""}</span>` : ""}</span>
      <span class="res" title="${["me", "opp"].map((w) => `${w === "me" ? "me" : "opponent"}: ${KINDS.map((k) => `${m[w]?.[k] || 0} ${k}`).join(", ")}`).join("\n")}"><b>${esc(m.result || "?")}</b><small>${score}</small></span></button></li>`;
  }).join("")}</ul>`;
}
main.addEventListener("click", (e) => {
  const tr = e.target.closest("[data-m]");
  if (!tr) return;
  const id = tr.dataset.m;
  matchDialog({ id, ...STORE.get("match", id) });
});

// ---------- one deck ----------

const TYPE_ORDER_DECK = ["Unit", "Spell", "Gear"];
function listHtml(list) {
  const d = readDeck(list);
  // "have" only once there is a collection; against the copies of the whole deck (chosen champion included)
  const tracking = STORE.all("coll").length > 0, need = new Map();
  for (const c of [d.legend, d.champion, ...d.main, ...d.battlefields, ...d.runes].filter(Boolean)) need.set(c.id, (need.get(c.id) || 0) + 1);
  const group = (cards) => {
    const m = new Map();
    for (const c of cards) m.set(c, (m.get(c) || 0) + 1);
    return [...m].sort(([a], [b]) => (a.energy ?? 99) - (b.energy ?? 99) || a.name.localeCompare(b.name));
  };
  const row = ([c, n]) => {
    const have = c.printings.reduce((s, p) => s + COLL.n(p.id), 0), want = need.get(c.id) || n;
    return `<li><span class="n">${n}</span>${c.energy != null && !["Legend", "Battlefield", "Rune"].includes(c.type) ? `<img class="ic" src="icons/${c.energy}.svg" alt="${c.energy}">` : `<span class="ic"></span>`}
      <a href="./#${encodeURIComponent(`id=${c.id}`)}" data-img="${esc(cardImg(c) || "")}">${esc(c.name)}</a>${domainIcons(c)}${c.errata ? ` <button type="button" class="errata-b" data-card="${esc(c.id)}" title="Errata: ${esc(c.errata)}">errata</button>` : ""}${rulingsOf(c.id).length ? ` <button type="button" class="errata-b ruled" data-card="${esc(c.id)}" title="Your rulings">§ ${rulingsOf(c.id).length}</button>` : ""}${tracking && have < want ? ` <small class="miss" title="the deck needs ${want}, you have ${have}">have ${have}</small>` : ""}</li>`;
  };
  const sec = (title, cards) => {
    if (!cards.length) return "";
    const rows = group(cards);
    return `<h3>${title} <small>${cards.length}</small></h3><ul class="cards${rows.length > 3 ? " two" : ""}">${rows.map(row).join("")}</ul>`;
  };
  const mainCards = d.champion ? [d.champion, ...d.main] : d.main;
  return `${sec("Legend", d.legend ? [d.legend] : [])}${sec("Chosen champion", d.champion ? [d.champion] : [])}
    ${TYPE_ORDER_DECK.map((t) => sec(t + "s", d.main.filter((c) => c.type === t || (t === "Unit" && !TYPE_ORDER_DECK.includes(c.type))))).join("")}
    ${sec("Battlefields", d.battlefields)}${sec("Runes", d.runes)}${sec("Sideboard", d.side || [])}
    ${d.problems.length ? `<ul class="problems">${d.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : `<p class="legal-ok">✓ ${mainCards.length}</p>`}`;
}

const filters = { ver: "", opp: "", first: "", tag: "" };
function deckView(id, verId) {
  const d = LIB.deck(id), versions = LIB.versions(id);
  const cur = LIB.version(d.version), shown = (verId && LIB.version(verId)) || cur;
  const legend = CARD_BY_ID.get(d.legend), all = LIB.matches(id);
  document.title = `${d.name} · Riftbound decks`;
  const ms = all.filter((m) => (!filters.ver || m.deckver === filters.ver) && (!filters.opp || cardIdOf(m.oppLegend) === filters.opp)
    && (filters.first === "" || String(m.first) === filters.first) && (!filters.tag || (m.tags || []).includes(filters.tag)));
  const r = record(all);
  const statRows = (rows, label) => rows.map((x) => `<tr><td>${label(x.key)}</td><td class="n">${recordText(x)}</td><td class="n">${pct(x.pct)}</td></tr>`).join("");
  const tags = [...new Set(all.flatMap((m) => m.tags || []))].sort();
  const opps = [...new Set(all.map((m) => cardIdOf(m.oppLegend)).filter(Boolean))];
  main.innerHTML = `
    <p><a href="#">← Decks</a></p>
    <div class="deck-head">
      <button type="button" class="cover-b" id="cover" title="Cover card">${coverPic(d, "legend")}</button>
      <div class="grow">
        <input class="title" id="name" value="${esc(d.name)}" aria-label="Deck name">
        <p class="note">${esc(legend?.name || "no legend")} · ${recordText(r)}${r.n ? ` · ${pct(r.pct)}` : ""}</p>
        <form class="status">${seg("", "status", STATUSES.map((s) => [s, { pinned: "★ Pinned", active: "Active", archived: "Archived" }[s]]), d.status)}</form>
        <form id="tag-form">${tagInput("tags", d.tags || [], usual(LIB.decks().flatMap((x) => x.tags || [])))}</form>
        <div class="row actions">
          <a class="btn filled big" href="play.html#deck=${esc(id)}">Play</a>
          <button type="button" class="btn tonal" id="log">Log a game</button>
          ${cur ? `<a class="btn tonal" href="goldfish.html#${encodeURIComponent(cur.code || cur.list)}">Goldfish</a>` : ""}
          ${cur?.code ? `<button type="button" class="btn text" data-copy="${esc(cur.code)}">Copy deck code</button>` : ""}
          ${cur ? `<button type="button" class="btn text" data-copy="${esc(cur.list)}">Copy list</button>` : ""}
          ${cur ? `<button type="button" class="btn text" id="rules">Rulings</button>` : ""}
          <button type="button" id="del" class="btn text danger-text">Delete</button>
        </div>
      </div>
    </div>
    <div class="cols">
      <section>
        <h2>${shown === cur ? "List" : "Version"} ${shown ? `<small>v${shown.n} · ${day(shown.created)}</small>` : ""}
          ${shown && shown !== cur ? `<button type="button" class="btn tonal" id="restore">Use this version again</button> <a href="#d/${esc(id)}">current</a>` : `<a class="btn tonal" href="./?build=${esc(id)}">${DRAFT.get(id) ? "Go on building" : "Build"}</a><button type="button" class="btn text" id="edit">Edit as text</button>`}</h2>
        <form id="edit-form" hidden><textarea name="list" rows="14" class="mono" spellcheck="false">${esc(cur?.list || "")}</textarea>
          <div class="row"><button type="button" class="btn text cancel">Cancel</button><button class="btn filled">Save as new version</button></div></form>
        <div id="list">${shown ? listHtml(shown.list) : ""}</div>
        <h2>Versions</h2>
        <ol class="versions" reversed>${versions.slice().reverse().map((v, i, arr) => {
          const prev = arr[i + 1], diff = diffLists(prev?.list, v.list), vr = record(all.filter((m) => m.deckver === v.id));
          return `<li class="${v.id === shown?.id ? "on" : ""}"><a href="#d/${esc(id)}/${esc(v.id)}">v${v.n}</a> <small>${day(v.created)}${vr.n ? ` · ${recordText(vr)} ${pct(vr.pct)}` : ""}</small>
            <div class="diff">${prev ? diff.map((x) => `<span class="${x.delta > 0 ? "add" : "rem"}">${x.delta > 0 ? "+" : ""}${x.delta} ${esc(x.name)}</span>`).join(" ") || "<small>same list</small>" : "<small>first version</small>"}</div></li>`;
        }).join("")}</ol>
      </section>
      <section>
        <h2>Notes</h2>
        <textarea id="notes" rows="6" placeholder="Plan, mulligans, matchups…">${esc(d.notes || "")}</textarea>
        ${r.n ? `<h2>Record</h2>` : ""}
        ${r.n ? `<table class="gf-table rec"><tbody>
          <tr class="cur"><th>All games</th><td class="n">${recordText(r)}</td><td class="n">${pct(r.pct)}</td></tr>
          ${statRows(recordBy(all.filter((m) => m.first != null), (m) => m.first), (k) => (k ? "Going first" : "Going second"))}
          <tr><th colspan="3">By version</th></tr>${statRows(recordBy(all, (m) => m.deckver), (k) => `v${LIB.version(k)?.n ?? "?"}`)}
          <tr><th colspan="3">Against</th></tr>${statRows(recordBy(all, (m) => cardIdOf(m.oppLegend) || ""), (k) => esc(legendName(k)))}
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

  $("#name").onchange = (e) => LIB.setDeck(id, { name: e.target.value.trim() || d.name });
  const tf = $("#tag-form");
  tf.onsubmit = (e) => e.preventDefault();
  tf.onchange = (e) => { if (e.target.name === "tags") LIB.setDeck(id, { tags: splitTags(e.target.value) }); };
  let t;
  $("#notes").oninput = (e) => { clearTimeout(t); t = setTimeout(() => LIB.setDeck(id, { notes: e.target.value }), 600); };
  $("#notes").onblur = (e) => { clearTimeout(t); if (e.target.value !== (LIB.deck(id).notes || "")) LIB.setDeck(id, { notes: e.target.value }); };
  $("form.status").onchange = (e) => LIB.setDeck(id, { status: e.target.value });
  main.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Copied"; } catch { b.textContent = "Couldn't copy"; }
  }));
  main.querySelectorAll(".filters select").forEach((s) => (s.onchange = () => { filters[s.dataset.f] = s.value; route(); }));
  $("#log").onclick = () => matchDialog({ deck: id, deckver: d.version });
  $("#del").onclick = async () => {
    if (await ask(`Delete "${d.name}" and its ${versions.length} versions? Its ${all.length} games stay (as "deleted deck"). Archiving keeps it all, just out of the way.`, { yes: "Delete", danger: true })) {
      LIB.removeDeck(id); location.hash = "";
    }
  };
  $("#cover").onclick = () => coverSheet(id);
  if ($("#rules")) $("#rules").onclick = () => rulingsSheet(cardsOfList(cur.list));
  const ef = $("#edit-form");
  if ($("#edit")) $("#edit").onclick = () => { ef.hidden = false; $("#list").hidden = true; ef.list.focus(); };
  ef.querySelector(".cancel").onclick = () => { ef.hidden = true; $("#list").hidden = false; };
  ef.onsubmit = (e) => { e.preventDefault(); LIB.save(id, ef.list.value); route(); };
  if ($("#restore")) $("#restore").onclick = () => { LIB.save(id, shown.list); location.hash = `#d/${id}`; };
}

// the deck's picture: any printing of its cards first, or any card at all
function coverSheet(id) {
  const deck = LIB.deck(id), v = deck.version && LIB.version(deck.version), r = v ? readDeck(v.list) : null;
  const own = [...new Set([CARD_BY_ID.get(deck.legend), r?.champion, ...(r?.main || []), ...(r?.battlefields || [])].filter(Boolean))];
  const d = sheet({ title: "Cover", cls: "wide tall", html: `<input type="search" class="find" placeholder="Any card" aria-label="Find a card" autocomplete="off" spellcheck="false"><div class="cover-grid"></div>
    <div class="row end sticky"><button type="button" class="btn text legend"${deck.cover ? "" : " disabled"}>The legend</button></div>` });
  const tile = (c, p) => `<button type="button" data-p="${esc(p.id)}" aria-pressed="${deck.cover === p.id}" title="${esc(`${c.name} · ${p.id}`)}">${cardPic(c, { img: p.img })}</button>`;
  const draw = () => {
    const words = $(".find", d).value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const cards = words.length ? CARDS.filter((c) => c.supertype !== "Token" && words.every((w) => c.name.toLowerCase().includes(w))).slice(0, 40) : own;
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

// a card's picture while hovering its name in a list
const peek = document.createElement("img");
peek.className = "peek";
document.body.append(peek);
main.addEventListener("mouseover", (e) => {
  const a = e.target.closest("a[data-img]");
  if (!a || !a.dataset.img || matchMedia("(hover: none)").matches) return;
  peek.src = a.dataset.img;
  const r = a.getBoundingClientRect();
  peek.style.top = `${Math.min(window.innerHeight - 330, Math.max(8, r.top - 120))}px`;
  peek.style.left = `${r.right + 16}px`;
  peek.hidden = false;
});
main.addEventListener("mouseout", (e) => { if (e.target.closest("a[data-img]")) peek.hidden = true; });
peek.hidden = true;

window.addEventListener("hashchange", go);
// edits from another tab or device; not while typing in this one
STORE.on((kinds) => {
  if (!["deck", "deckver", "match", "coll", "ruling", "draft"].some((k) => kinds.has(k))) return;
  if (document.activeElement?.matches("input:not([type=radio]), textarea") && main.contains(document.activeElement)) return;
  if ($("dialog[open]")) return;
  route();
});
route();
