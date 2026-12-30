"use strict";
// The controls every page shares: escaping, sheets, toasts, steppers, chips. No other file needed first.
//
//   sheet({title, cls, html, onClose}) -> <dialog>, open; .close() shuts and removes it
//   ask(text, {yes, no, danger}) -> Promise<bool>     toast(text, {undo: fn}) or toast(text, {act: [label, fn]})
//   stepper(name, value, {min, max, label})           a number with − and +; a named input inside forms
//   tagInput(name, values, known)                     chips to tick and a field to add one; form[name].value is "a, b"
//   fillChips(name, values)                           earlier values that fill the form's input [name]
//   onHold(root, selector, (el) => …)                  a long press (or right click, or the menu key) on one of those
//   seg(legend, name, [[value, label]], current)      one of a few

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// OpenRift's pictures come in 120w, 240w, 400w and full: tiles, thumbnails and previews take 400w (a third of full),
// the card dialog the full one
const sized = (url, w = "400w") => (url && /openrift\.app\/media\/cards\//.test(url) ? url.replace(/-(full|\d+w)\.webp$/, `-${w}.webp`) : url);
const cardImg = (c) => c && (c.printings.find((p) => p.id === c.id)?.img || c.printings.find((p) => p.img)?.img);
// a card as a picture, whole: card-shaped (a battlefield lying, .land, where the box is shaped so); the domains' colours behind it
const cardPic = (c, { img = cardImg(c), cls = "" } = {}) => `<span class="pic${c?.landscape ? " land" : ""}${cls ? ` ${cls}` : ""}" style="${domainStyle(c)}">${img ? `<img src="${esc(sized(img))}" alt="" loading="lazy" draggable="false">` : ""}</span>`;
// a deck's picture: its cover (any printing of any card, deck.cover) or else its legend. -> {card, img}
function deckCover(deck) {
  // the cover chosen, else the legend in the printing the deck has it in (the first of a version's ids)
  const own = !deck?.cover && deck?.version && typeof LIB !== "undefined" && LIB.version(deck.version)?.ids?.split(" ")[0];
  const id = (deck?.cover || own) && String(deck.cover || own).toUpperCase();
  const hit = id && (typeof PRINTS !== "undefined" ? PRINTS.get(id) : CARDS.flatMap((c) => c.printings.map((p) => ({ card: c, p }))).find((x) => x.p.id.toUpperCase() === id));
  const card = hit?.card || (deck?.legend && CARDS.find((c) => c.id === deck.legend)) || null;
  const p = hit?.p || card?.printings.find((x) => x.id === card.id), lang = p && typeof deckLang === "function" && deckLang(deck, card.id, p.id);
  return { card, img: (lang && typeof langImg === "function" && p ? langImg(p, lang) : hit?.p.img) || cardImg(card) };
}
// small badges: a card's errata and ban, as on tiles, lists and the card dialog
const errataBadge = (c) => (c?.errata ? `<span class="errata-b" title="Errata: ${esc(c.errata)}">errata</span>` : "");
const bannedBadge = (c) => (c?.banned ? `<span class="errata-b banned-b" title="Banned since ${esc(String(c.banned).slice(0, 10))}">⦸ banned</span>` : "");
const cardBadges = (c) => (c?.errata || c?.banned ? `<span class="badges">${bannedBadge(c)}${errataBadge(c)}</span>` : "");
const tagText = (t) => `#${t}`;
const coverPic = (deck, cls = "") => { const { card, img } = deckCover(deck); return cardPic(card, { img, cls }); };
const splitTags = (s) => [...new Set(String(s).split(/[,，、]/).map((t) => t.trim()).filter(Boolean))];
// the colour of a legend's game or deck: its domains
const domainStyle = (c) => { const d = (c?.domains || []).map((x) => `var(--${x.toLowerCase()})`); return d.length ? `--c1:${d[0]};--c2:${d[1] || d[0]}` : ""; };
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// change the page inside a view transition where the browser has them
const smoothly = (change) => { if (document.startViewTransition && !reducedMotion()) return document.startViewTransition(change); change(); return null; };

function sheet({ title = "", cls = "", html = "", onClose } = {}) {
  const d = document.createElement("dialog");
  d.className = `sheet ${cls}`;
  d.innerHTML = `<div class="sheet-head"><h2 tabindex="-1" autofocus>${esc(title)}</h2><button type="button" class="icon-btn x" aria-label="Close">✕</button></div><div class="sheet-body">${html}</div>`;
  document.body.append(d);
  $(".x", d).onclick = () => d.close();
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); // the backdrop
  d.addEventListener("close", (e) => { if (e.target !== d) return; d.remove(); onClose?.(); });
  d.showModal();
  return d;
}

function ask(text, { yes = "OK", no = "Cancel", danger = false } = {}) {
  return new Promise((done) => {
    let answer = false;
    const d = sheet({ title: yes, cls: "ask", html: `<p>${esc(text)}</p><div class="row end"><button type="button" class="btn text no">${esc(no)}</button><button type="button" class="btn ${danger ? "danger" : "filled"} yes">${esc(yes)}</button></div>`, onClose: () => done(answer) });
    $(".no", d).onclick = () => d.close();
    $(".yes", d).onclick = () => { answer = true; d.close(); };
    $(".yes", d).focus();
  });
}

let toastTimer;
function toast(text, { undo, act = undo && ["Undo", undo] } = {}) {
  $("#toast")?.remove();
  clearTimeout(toastTimer);
  const t = document.createElement("div");
  t.id = "toast";
  t.setAttribute("role", "status");
  t.innerHTML = `<span>${esc(text)}</span>${act ? `<button type="button">${esc(act[0])}</button>` : ""}`;
  // inside the open sheet, or it would lie under its backdrop
  ([...document.querySelectorAll("dialog[open]")].at(-1) || document.body).append(t);
  if (act) $("button", t).onclick = () => { t.remove(); act[1](); };
  toastTimer = setTimeout(() => t.remove(), act ? 6000 : 3000);
}

function onHold(root, selector, fn) {
  let timer, from = null, held = false;
  const stop = () => { clearTimeout(timer); from = null; };
  const hold = (el) => { stop(); held = true; fn(el); };
  root.addEventListener("pointerdown", (e) => {
    stop();
    held = false;
    const el = e.button === 0 && e.target.closest(selector);
    if (!el) return;
    from = [e.clientX, e.clientY];
    timer = setTimeout(() => { navigator.vibrate?.(25); hold(el); }, 450);
  });
  root.addEventListener("pointermove", (e) => { if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 10) stop(); });
  for (const t of ["pointerup", "pointercancel", "pointerleave"]) root.addEventListener(t, stop);
  root.addEventListener("contextmenu", (e) => {
    const el = e.target.closest(selector);
    if (!el) return;
    e.preventDefault();
    if (!held) hold(el); // a phone sends this during the press too
  });
  // letting go isn't a tap
  root.addEventListener("click", (e) => { if (held && e.detail) { held = false; if (e.target.closest(selector)) { e.preventDefault(); e.stopImmediatePropagation(); } } }, true);
}

const stepper = (name, value, { min = 0, max = 99, label = name } = {}) =>
  `<span class="stepper"><button type="button" data-step="-1" aria-label="${esc(label)}: one less">−</button><input type="number" inputmode="numeric" name="${esc(name)}" value="${esc(value)}" min="${min}" max="${max}" aria-label="${esc(label)}"><button type="button" data-step="1" aria-label="${esc(label)}: one more">+</button></span>`;

const seg = (legend, name, options, current) => `<fieldset class="seg"><legend>${esc(legend)}</legend><div>${options.map(([v, l]) =>
  `<label><input type="radio" name="${esc(name)}" value="${esc(v)}"${String(current ?? "") === String(v) ? " checked" : ""}><span>${esc(l)}</span></label>`).join("")}</div></fieldset>`;

const fillChips = (name, values) => values.length ? `<div class="chips">${values.map((v) => `<button type="button" class="chip-btn" data-fill="${esc(name)}" data-v="${esc(v)}">${esc(v)}</button>`).join("")}</div>` : "";

const tagChip = (t, on) => `<button type="button" class="chip-btn" data-tag="${esc(t)}" aria-pressed="${on}">${esc(t)}</button>`;
function tagInput(name, values, known = []) {
  const all = [...new Set([...values, ...known])];
  return `<div class="tag-input"><input type="hidden" name="${esc(name)}" value="${esc(values.join(", "))}"><div class="chips">${all.map((t) => tagChip(t, values.includes(t))).join("")}<input class="tag-new" placeholder="add a tag" enterkeyhint="done" autocomplete="off" aria-label="Add a tag"></div></div>`;
}
function writeTags(box) {
  const h = $("input[type=hidden]", box);
  h.value = [...box.querySelectorAll('[aria-pressed="true"]')].map((b) => b.dataset.tag).join(", ");
  h.dispatchEvent(new Event("change", { bubbles: true }));
}
function addTag(input) {
  const box = input.closest(".tag-input");
  for (const t of splitTags(input.value)) {
    const old = [...box.querySelectorAll("[data-tag]")].find((b) => b.dataset.tag.toLowerCase() === t.toLowerCase());
    if (old) old.setAttribute("aria-pressed", "true");
    else input.insertAdjacentHTML("beforebegin", tagChip(t, true));
  }
  input.value = "";
  writeTags(box);
}

document.addEventListener("click", (e) => {
  const step = e.target.closest(".stepper [data-step]");
  if (step) {
    const i = $("input", step.parentNode);
    i.value = Math.min(+i.max, Math.max(+i.min, (parseInt(i.value) || 0) + Number(step.dataset.step)));
    i.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const fill = e.target.closest("[data-fill]");
  if (fill) { const i = fill.closest("form").elements[fill.dataset.fill]; i.value = fill.dataset.v; i.dispatchEvent(new Event("change", { bubbles: true })); return; }
  const tag = e.target.closest(".tag-input [data-tag]");
  if (tag) { tag.setAttribute("aria-pressed", tag.getAttribute("aria-pressed") !== "true"); writeTags(tag.closest(".tag-input")); }
});
document.addEventListener("keydown", (e) => {
  if (e.target.matches?.(".tag-new") && (e.key === "Enter" || e.key === ",")) { e.preventDefault(); if (e.target.value.trim()) addTag(e.target); }
}, true);
// a tag typed but not confirmed counts too (before the form's own submit handler reads it)
document.addEventListener("focusout", (e) => { if (e.target.matches?.(".tag-new") && e.target.value.trim()) addTag(e.target); });

// a ⋯ menu (details.more) closes on a click elsewhere or Esc
document.addEventListener("click", (e) => { for (const m of document.querySelectorAll("details.more[open]")) if (!m.contains(e.target)) m.open = false; });
document.addEventListener("keydown", (e) => { if (e.key !== "Escape") return; const m = $("details.more[open]"); if (m) { m.open = false; $("summary", m).focus(); } });

// … and opens inside the window, wherever its button stands (a wrapped toolbar has it on the left on a phone)
document.addEventListener("toggle", (e) => {
  const m = e.target;
  if (!m.matches?.("details.more") || !m.open) return;
  const box = $(".menu", m);
  if (!box) return;
  box.style.translate = box.style.maxHeight = "";
  const r = box.getBoundingClientRect(), gap = 8, nav = $("nav.pages")?.getBoundingClientRect();
  const left = Math.max(gap, Math.min(r.left, document.documentElement.clientWidth - gap - r.width));
  box.style.translate = `${left - r.left}px 0`;
  // down to the page bar at the bottom of a phone; a longer menu scrolls
  const end = nav && nav.top > r.top ? nav.top : innerHeight;
  box.style.maxHeight = `${Math.max(160, end - r.top - gap)}px`;
}, true);

// ---------- what changed between two versions of a deck (library.js diffDecks) ----------

// a card's picture as the deck shows it: that printing, in the deck's language for the card
const deckImg = (deck, c, print) => printImg(c, print || c.id, deckLang(deck, c.id, print)) || cardImg(c);
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "");
// the changes as small chips: +2 Name, −1 Name, ◧ Name for another art; at most `max`, then "and n more"
function diffChips(deck, diff, max = Infinity) {
  const chip = (x) => `<span class="dchip ${x.delta > 0 ? "add" : x.delta < 0 ? "rem" : "art"}" data-img="${esc(deckImg(deck, x.card, Object.keys(x.to)[0] || Object.keys(x.from)[0]) || "")}">${x.delta ? `<b>${signed(x.delta)}</b>` : `<b>◧</b>`}${esc(x.card.name)}${x.section === "side" ? " <small>side</small>" : ""}</span>`;
  return diff.slice(0, max).map(chip).join("") + (diff.length > max ? `<small>and ${diff.length - max} more</small>` : "");
}

// a card's picture while hovering its name in a list ([data-img]): beside it, on the side with room
let peek = null; // made on the first hover
document.addEventListener("mouseover", (e) => {
  const a = e.target.closest?.("[data-img]");
  if (!a || !a.dataset.img || matchMedia("(hover: none)").matches) { if (peek) peek.hidden = true; return; } // also when its row was drawn anew
  if (!peek) { peek = document.createElement("img"); peek.className = "peek"; document.body.append(peek); }
  peek.src = sized(a.dataset.img);
  const r = a.getBoundingClientRect(), w = 240;
  peek.style.top = `${Math.min(window.innerHeight - 340, Math.max(8, r.top - 120))}px`;
  peek.style.left = `${r.right + 16 + w < window.innerWidth ? r.right + 16 : Math.max(8, r.left - w - 16)}px`;
  peek.hidden = false;
});
document.addEventListener("mouseout", (e) => { if (peek && e.target.closest?.("[data-img]")) peek.hidden = true; });
