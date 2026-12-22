"use strict";
// Making your own cards (custom.js has them among the page's cards). The picture is the card's whole face, as it lies on
// the table: yours, or a plain one drawn from the values. The server keeps it (POST /pics), as everybody at the table
// loads it from there. Needs custom.js, cardtext.js and library.js first.

const BIG = 1030, TALL = 1438; // as the table's other cards; lying (a battlefield) the other way round
const TYPE_KINDS = { Unit: ["", "Champion", "Signature", "Token"], Spell: ["", "Signature"], Gear: ["", "Signature", "Token"], Legend: [""], Battlefield: ["", "Token"], Rune: [""] };
// the tokens the table has pictures of (riftbound-tts, cards.json), by the names it finds them by
const TABLE_TOKENS = ["Buff", "Empowered", "XP Tracker", "Recruit", "Gold", "Sprite", "Mech", "Bird", "Sand Soldier", "Reflection", "Tentacle", "Bomb", "Shadow Clone", "Baron Pit", "Brush"];
const costs = (type) => ["Unit", "Spell", "Gear"].includes(type), hasMight = (type) => type === "Unit" || type === "Gear";
// the fonts a face is drawn with, by the names they're installed under on this computer (remembered in this browser);
// only the picture leaves it. Without one, or where it isn't installed, the system's
let FONTS = (() => { try { return JSON.parse(localStorage.getItem("rb-card-fonts")) || {}; } catch { return {}; } })();
const family = (k) => [...(FONTS[k] ? [`"${FONTS[k].replace(/["\\]/g, "")}"`] : []), "system-ui", "sans-serif"].join(", ");
// what a drawn face shows: a card saved again with the same keeps its picture, also on a device without the fonts
const FACE = ["name", "type", "supertype", "domains", "energy", "power", "might", "tags", "text", "flavour", "artist"];
const sameFace = (a, b) => FACE.every((k) => JSON.stringify(a[k] || null) === JSON.stringify(b[k] || null)) && (!(FONTS.name || FONTS.text) || JSON.stringify(FONTS) === JSON.stringify(b.fonts || {}));
const loggedIn = () => SYNC.state().status !== "local";

// ---------- the pictures ----------

const canvasOf = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
// a picture onto a card's face: filling it if it's about that shape, else whole, on black
function fit(img, w, h) {
  const c = canvasOf(w, h), g = c.getContext("2d"), r = img.width / img.height / (w / h);
  g.fillStyle = "#000";
  g.fillRect(0, 0, w, h);
  const s = Math.min(w / img.width, h / img.height), [iw, ih] = r > 0.9 && r < 1.11 ? [w, h] : [img.width * s, img.height * s];
  g.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
  return c;
}
// a quarter turn, left (-1) or right (1)
function turn(c, dir) {
  const out = canvasOf(c.height, c.width), g = out.getContext("2d");
  g.translate(out.width / 2, out.height / 2);
  g.rotate((dir * Math.PI) / 2);
  g.drawImage(c, -c.width / 2, -c.height / 2);
  return out;
}
// a card's face from its picture; a battlefield lies, and one given standing is turned as the table has it: to the left
const faceOf = (img, type) => (type !== "Battlefield" ? fit(img, BIG, TALL) : img.width >= img.height ? fit(img, TALL, BIG) : turn(fit(img, BIG, TALL), 1));

// the game's symbols and keyword banners as pictures to draw: file -> {img: null while it loads, failed, ready}
const pictures = new Map();
function picture(file, then = () => {}) {
  if (!pictures.has(file)) {
    const p = { img: null, failed: false }, i = new Image();
    p.ready = new Promise((done) => { i.onload = () => { if (i.naturalWidth) p.img = i; else p.failed = true; done(); }; i.onerror = () => { p.failed = true; done(); }; });
    i.src = file;
    pictures.set(file, p);
  }
  const p = pictures.get(file);
  if (!p.img && !p.failed) p.ready.then(then);
  return p;
}
const symFile = (s) => { const [kind, what] = s.split("_"); return `icons/${kind === "energy" ? `${what}.svg` : kind === "might" ? "might.webp" : kind === "exhaust" ? "tap.webp" : `${what === "rainbow" ? "rune" : what}.webp`}`; };
const kwFile = (k) => { const low = k.toLowerCase(), base = low.replace(/ \d+$/, ""); return KW_ICONS[low] ? [KW_ICONS[low], ""] : [KW_ICONS[base], low.slice(base.length + 1)]; };
const faceText = (v) => [...textPieces(v.text), ...(v.flavour ? [...(v.text ? [{ br: true }] : []), ...textPieces(v.flavour).map((p) => ({ ...p, note: true }))] : [])];
// all of a card's symbols there, so a face to keep isn't drawn without some
const symbolsReady = (v) => Promise.race([Promise.all(faceText(v).flatMap((p) => [...(p.sym ? [symFile(p.sym)] : []), ...(p.kw ? [kwFile(p.kw)[0], ...p.cost.map(symFile)] : [])]).filter(Boolean).map((f) => picture(f).ready)), new Promise((r) => setTimeout(r, 4000))]);

const CJK = "\\u2e80-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef", CLOSING = "、。，．：；！？）」』】";
const WORDS = new RegExp(`\\s+|[${CLOSING}]+|[${CJK}]|[^\\s${CJK}]+`, "gu");
// The text in rows no wider than wide: [[{draw(x, y), x}]]. A line breaks at spaces, between Chinese characters (never
// before a closing mark), and inside a word only if that is wider than the whole line.
function layText(g, pieces, px, wide, again) {
  const rows = [[]];
  let x = 0, word = [], gap = false, open = false; // open: something without a space may still join the word
  const font = (o) => { g.font = `${o.note ? "italic " : ""}${o.bold ? 700 : 400} ${px}px ${family("text")}`; };
  const flush = () => {
    if (!word.length) return;
    font({});
    const w = word.reduce((s, a) => s + a.w, 0), sp = gap && x ? g.measureText(" ").width : 0;
    if (x && x + sp + w > wide) { rows.push([]); x = 0; } else x += sp;
    for (const a of word) { rows.at(-1).push({ ...a, x }); x += a.w; }
    word = []; gap = false;
  };
  const add = (a, joins) => { if (!joins) flush(); word.push(a); };
  const write = (t, o) => { font(o); return { w: g.measureText(t).width, draw: (ax, y) => { font(o); g.fillStyle = o.kw ? "#f9e2af" : o.note ? "#ffffffb0" : "#fff"; g.fillText(t, ax, y); } }; };
  const image = (file, high, or, o) => {
    const p = picture(file, again), w = p.img ? (high * p.img.naturalWidth) / p.img.naturalHeight : high;
    return p.failed ? write(or, { ...o, bold: true }) : { w: w + px * 0.08, draw: (ax, y) => { if (p.img) g.drawImage(p.img, ax, y - high / 2 - px * 0.04, w, high); } };
  };
  const text = (t, o) => {
    for (const [s] of t.matchAll(WORDS)) {
      if (/^\s/.test(s)) { flush(); gap = true; open = false; continue; }
      const cjk = new RegExp(`^[${CJK}]`, "u").test(s), a = write(s, o);
      if (CLOSING.includes(s[0])) add(a, word.length > 0);
      else if (!cjk && a.w > wide) for (const ch of s) add(write(ch, o), false);
      else add(a, !cjk && open);
      open = !cjk;
    }
  };
  for (const p of pieces) {
    if (p.br) { flush(); rows.push([]); x = 0; gap = false; open = false; }
    else if (p.sym) { add(image(symFile(p.sym), px * 1.08, p.sym.replace(/^\w+_/, ""), p), open); open = true; }
    else if (p.kw) {
      const [file, n] = kwFile(p.kw);
      add(file ? image(file, px * 1.05, p.kw, p) : write(p.kw, { bold: true, kw: true }), open);
      if (n) add(write(n, { bold: true, kw: true }), true);
      for (const c of p.cost) add(image(symFile(c), px * 1.08, c.replace(/^\w+_/, ""), p), true);
      open = true;
    } else text(p.text, p);
  }
  flush();
  return rows;
}
// the plain face of a card without a picture. again: called when a symbol has loaded, to draw it once more
function drawFace(v, again = () => {}) {
  const land = v.type === "Battlefield", w = land ? TALL : BIG, h = land ? BIG : TALL, c = canvasOf(w, h), g = c.getContext("2d");
  const css = getComputedStyle(document.documentElement), col = (n) => css.getPropertyValue(`--${n}`).trim();
  const cols = v.domains.length ? v.domains.map((d) => col(d.toLowerCase())) : [col("surface1")], pad = 56, font = (px, weight = 400, of = "text") => `${weight} ${px}px ${family(of)}`;
  const back = g.createLinearGradient(0, 0, w, h);
  back.addColorStop(0, cols[0]);
  back.addColorStop(1, cols.at(-1));
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#0009";
  g.fillRect(0, 0, w, h);
  const boxY = Math.round(h * (land ? 0.4 : 0.44));
  g.fillStyle = "#11111be6";
  g.beginPath(); g.roundRect(pad / 2, boxY, w - pad, h - boxY - pad / 2, 32); g.fill();
  g.textBaseline = "middle";
  const badge = (x, y, n, fill) => {
    g.beginPath(); g.arc(x, y, 70, 0, 7); g.fillStyle = "#11111b"; g.fill(); g.lineWidth = 8; g.strokeStyle = fill; g.stroke();
    g.fillStyle = "#fff"; g.textAlign = "center"; g.font = font(84, 700, "name"); g.fillText(String(n), x, y + 6); g.textAlign = "left";
  };
  if (costs(v.type) && v.supertype !== "Token") {
    badge(130, 130, v.energy, "#fff");
    for (let i = 0; i < v.power; i++) { g.beginPath(); g.arc(130, 246 + i * 56, 20, 0, 7); g.fillStyle = cols[i % cols.length]; g.fill(); g.lineWidth = 4; g.strokeStyle = "#fff"; g.stroke(); }
  }
  if (v.type === "Unit" || (v.type === "Gear" && v.might)) badge(w - 130, 130, v.type === "Gear" ? `+${v.might}` : v.might, "#e6c229");
  // the name over the box, smaller until it fits
  let px = 92;
  do g.font = font(px, 700, "name"); while (g.measureText(v.name || "Name").width > w - 2 * pad && (px -= 4) > 30);
  g.fillStyle = "#fff";
  g.fillText(v.name || "Name", pad, boxY - 130, w - 2 * pad);
  g.font = font(38, 600); g.fillStyle = "#ffffffc0";
  g.fillText([v.supertype, v.type, ...v.tags.map((t) => `· ${t}`)].filter(Boolean).join(" "), pad, boxY - 52, w - 2 * pad);
  // the text, smaller until it fits
  const room = h - boxY - pad * 2 - 50, wide = w - 2.4 * pad, pieces = faceText(v);
  for (let size = 50; ; size -= 2) {
    const rows = layText(g, pieces, size, wide, again), line = size * 1.38;
    if (rows.length * line > room && size > 14) continue;
    rows.forEach((row, i) => row.forEach((a) => a.draw(pad * 1.2 + a.x, boxY + pad + size / 2 + i * line)));
    break;
  }
  g.font = font(28); g.fillStyle = "#ffffff80";
  g.fillText(["Custom card", v.artist].filter(Boolean).join(" · "), pad * 1.2, h - pad - 12);
  return c;
}
// as the server takes it: a JPEG under 1 MB, in base64
async function upload(canvas) {
  for (const q of [0.9, 0.8, 0.65, 0.5]) {
    const blob = await new Promise((ok) => canvas.toBlob(ok, "image/jpeg", q));
    if (!blob) throw new Error("can't read that picture");
    if (blob.size > 1e6 && q > 0.5) continue;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    try { return (await SYNC.call("POST", "/pics", { data: btoa(s) })).id; }
    catch (e) { throw e.status === 404 ? new Error("this server can't keep pictures yet: it needs the newest server.py") : e; }
  }
}

// ---------- the cards ----------

function draw() {
  const mine = CUSTOM.all().filter((c) => !c.gone);
  $("#find").hidden = !mine.length;
  $("#about").innerHTML = loggedIn() ? (mine.length ? `On the table: <code>rb deck</code> brings the ones in a deck, <code>rb cards</code> all of them for <code>spawn &lt;name&gt;</code>.` : "Your own cards and tokens, to build decks with and to play on Tabletop Simulator.")
    : "Log in first (top right): the server keeps the pictures, so the table can load them.";
  $("#new").disabled = !loggedIn();
  $("#mine").innerHTML = mine.map((r) => {
    const c = CUSTOM.card(r.id, r), img = c.printings[0].img;
    return `<div class="own-card${c.landscape ? " land" : ""}"><button type="button" class="card${c.landscape ? " land" : ""}" data-edit="${esc(r.id)}" title="Change ${esc(c.name)}">${img ? `<img loading="lazy" src="${esc(img)}" alt="${esc(c.name)}">` : `<span class="noimg">${esc(c.name)}</span>`}</button>
      <b>${esc(c.name)}</b><small>${esc([c.supertype, c.type].filter(Boolean).join(" "))} · ${esc(r.id)}${r.replaces ? ` · instead of ${esc(r.replaces)}` : ""}</small>${c.type === "Legend" ? `<span class="more"><a href="./?build=new&legend=${esc(r.id)}">Build a deck</a></span>` : ""}</div>`;
  }).join("");
}

const nameKey = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
const official = new Set(CARDS.filter((c) => !c.custom).map((c) => nameKey(c.name)));

// the form. id: a card to change, or null; from: values to start with (a card not saved, brought back)
function edit(id, from = null) {
  const was = id ? CUSTOM.all().find((c) => c.id === id) : null, v = from || was || {};
  const check = (name, value, on, label) => `<label class="chip-check"><input type="checkbox" name="${name}" value="${esc(value)}"${on ? " checked" : ""}><span>${label}</span></label>`;
  const tokens = [...CUSTOM.all().filter((c) => c.supertype === "Token" && !c.gone && c.id !== id).map((c) => [c.id, c.name]), ...TABLE_TOKENS.map((n) => [n, n])];
  const d = sheet({ title: was ? was.name : "New card", cls: "wide tall own-sheet", onClose: () => { if (dirty && !saved) { const back = values(); toast("Not saved", { act: ["Go back", () => edit(id, { ...back, img })] }); } }, html: `<form class="own-form">
    <div class="face"><canvas></canvas><div class="fields"><label class="btn tonal"><input type="file" name="file" accept="image/*">Choose a picture</label><button type="button" class="btn text plain">Draw a plain one</button><p class="note">Or drop or paste one: the whole card.</p>
      <details class="fonts"><summary>Fonts</summary><label class="field"><span>Name and numbers</span><input name="fontName" value="${esc(FONTS.name || "")}" autocomplete="off" spellcheck="false"></label><label class="field"><span>Text</span><input name="fontText" value="${esc(FONTS.text || "")}" autocomplete="off" spellcheck="false"></label><p class="note">For a drawn card: the names of fonts installed on this computer.</p></details></div></div>
    <div class="fields">
      <label class="field"><span>Name</span><input name="name" maxlength="80" autocomplete="off" required value="${esc(v.name || "")}"></label>
      <label class="field"><span>Type</span><select name="type">${Object.keys(TYPE_KINDS).map((t) => `<option${t === (v.type || "Unit") ? " selected" : ""}>${t}</option>`).join("")}</select></label>
      <div class="kinds"></div>
      <label class="field instead"><span>On the table, instead of</span><select name="replaces"><option value="">nothing: a token of its own</option>${TABLE_TOKENS.map((t) => `<option${t === v.replaces ? " selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="field champ"><span>Champion</span><input name="champion" list="champs" autocomplete="off" value="${esc(v.champion || "")}"></label>
      <datalist id="champs">${[...new Set(LEGENDS.map((l) => l.champion))].sort().map((c) => `<option>${esc(c)}</option>`).join("")}</datalist>
      <fieldset class="field"><legend>Domains</legend><div class="chips">${S.domainOrder.map((x) => check("domains", cap(x), v.domains?.includes(cap(x)), `${ICONS.domain(x)}&nbsp;${esc(cap(x))}`)).join("")}</div></fieldset>
      <div class="nums"><span class="field c"><span>Energy</span>${stepper("energy", v.energy || 0, { max: 20, label: "Energy" })}</span><span class="field c"><span>Power</span>${stepper("power", v.power || 0, { max: 9, label: "Power" })}</span><span class="field m"><span></span>${stepper("might", v.might || 0, { max: 30, label: "Might" })}</span></div>
      <label class="field"><span>Text</span><textarea name="text" rows="4" maxlength="1500" placeholder="[Tank] When I conquer, draw 1.">${esc(v.text || "")}</textarea></label>
      <div class="syms" role="group" aria-label="Put a symbol in the text">${[":rb_might:", ":rb_exhaust:", ":rb_energy_1:", ":rb_energy_2:", ":rb_rune_rainbow:", ...S.domainOrder.map((x) => `:rb_rune_${x.toLowerCase()}:`)].map((x) => `<button type="button" data-sym="${x}">${richText(x, null)}</button>`).join("")}</div>
      <p class="shown"></p>
      <fieldset class="field"><legend>Makes these tokens (✦ on the table)</legend><div class="chips">${tokens.map(([k, n]) => check("makes", k, v.makes?.includes(k), esc(n))).join("")}</div></fieldset>
      <div class="field"><span>Tags</span>${tagInput("tags", v.tags || [], [])}</div>
      <label class="field"><span>Flavour text</span><textarea name="flavour" rows="2" maxlength="500">${esc(v.flavour || "")}</textarea></label>
      <label class="field"><span>Rarity</span><select name="rarity">${RARITY_ORDER.map((r) => `<option${r === (v.rarity || "Common") ? " selected" : ""}>${esc(r)}</option>`).join("")}</select></label>
      <label class="field"><span>Artist</span><input name="artist" maxlength="80" autocomplete="off" value="${esc(v.artist || "")}"></label>
    </div></form>
    <p class="err" role="alert"></p>
    <div class="row end sticky">${was ? `<button type="button" class="btn text danger-text del">Take out</button><span class="grow"></span>` : ""}<button type="button" class="btn filled save">Save</button></div>` });
  const f = $("form", d), err = (t) => { $(".err", d).textContent = t || ""; };
  let img = from?.img || null, dirty = !!from, saved = false; // img: the picture given now; the saved one stays unless one is
  let keeps = !!was && !was.drawn && !img, old = null; // the saved picture, itself loaded to show it
  const several = (name) => [...f.querySelectorAll(`[name=${name}]:checked`)].map((x) => x.value), num = (name) => Math.max(0, Math.round(Number(f[name].value) || 0));
  const values = () => {
    const type = f.type.value, supertype = f.supertype?.value || null;
    return { name: f.name.value.trim().replace(/\s+/g, " "), type, supertype, domains: several("domains"), makes: several("makes"), text: f.text.value.replace(/\r/g, "").trim(), tags: splitTags(f.tags.value), replaces: (supertype === "Token" && f.replaces.value) || null, artist: f.artist.value.trim() || null,
      champion: (type === "Legend" || ["Champion", "Signature"].includes(supertype)) && f.champion.value.trim() ? f.champion.value.trim() : null,
      energy: costs(type) ? num("energy") : 0, power: costs(type) ? num("power") : 0, might: hasMight(type) ? num("might") : 0, rarity: f.rarity.value, flavour: f.flavour.value.replace(/\r/g, "").trim() || null };
  };
  function show() {
    const x = values(), c = $("canvas", d), of = img || (keeps && old), face = of ? faceOf(of, x.type) : keeps ? canvasOf(BIG, TALL) : drawFace(x, () => d.open && show());
    c.width = face.width; c.height = face.height;
    c.getContext("2d").drawImage(face, 0, 0);
    $(".shown", d).innerHTML = x.text ? richText(x.text, null) : "";
    $(".plain", d).hidden = !of;
  }
  function kinds() {
    const type = f.type.value, now = f.supertype ? f.supertype.value : v.supertype || "", list = TYPE_KINDS[type];
    $(".kinds", d).innerHTML = list.length > 1 ? seg("Kind", "supertype", list.map((k) => [k, k || "Plain"]), list.includes(now) ? now : "") : "";
    fields();
  }
  function fields() {
    const type = f.type.value, sup = f.supertype?.value || "";
    d.querySelectorAll(".nums .c").forEach((x) => (x.hidden = !costs(type)));
    $(".nums .m", d).hidden = !hasMight(type);
    $(".nums .m > span", d).textContent = type === "Gear" ? "Might it gives" : "Might";
    $(".instead", d).hidden = sup !== "Token";
    $(".champ", d).hidden = !(type === "Legend" || ["Champion", "Signature"].includes(sup));
  }
  // the tokens the text names are ticked by themselves, until one is ticked or not by hand
  const names = { Buff: /\bbuff/i, Empowered: /\bempower/i, "XP Tracker": /\bXP\b/ };
  const said = (label) => (names[label] || new RegExp(`(^|\\W)${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} ((unit|gear|battlefield) )?tokens?\\b`, "i")).test(f.text.value);
  const boxes = [...f.querySelectorAll("[name=makes]")], label = (b) => b.nextElementSibling.textContent;
  const byHand = new Set(boxes.filter((b) => b.checked !== said(label(b))).map((b) => b.value));
  async function take(file) {
    if (!file || !/^image\//.test(file.type)) return err("That's not a picture");
    try { img = await createImageBitmap(file); keeps = false; dirty = true; err(""); show(); } catch { err("Can't read that picture"); }
  }
  f.addEventListener("input", (e) => {
    if (e.target.name === "file") return;
    if (/^font/.test(e.target.name)) {
      FONTS = Object.fromEntries(Object.entries({ name: f.fontName.value.trim(), text: f.fontText.value.trim() }).filter(([, x]) => x));
      try { localStorage.setItem("rb-card-fonts", JSON.stringify(FONTS)); } catch { /* */ }
      return show();
    }
    dirty = true;
    if (e.target.name === "type") kinds(); else if (e.target.name === "supertype") fields();
    if (e.target.name === "makes") byHand.add(e.target.value);
    if (e.target.name === "text") for (const b of boxes) if (!byHand.has(b.value)) b.checked = said(label(b));
    show();
  });
  f.addEventListener("change", (e) => { if (e.target.name === "tags") { dirty = true; show(); } });
  f.file.onchange = () => { take(f.file.files[0]); f.file.value = ""; };
  $(".plain", d).onclick = () => { img = null; keeps = false; dirty = true; show(); };
  $(".syms", d).onclick = (e) => {
    const b = e.target.closest("[data-sym]"), t = f.text;
    if (!b) return;
    t.setRangeText(b.dataset.sym, t.selectionStart, t.selectionEnd, "end");
    t.focus();
    t.dispatchEvent(new Event("input", { bubbles: true }));
  };
  d.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); f.setAttribute("data-drop", ""); } });
  d.addEventListener("dragleave", () => f.removeAttribute("data-drop"));
  d.addEventListener("drop", (e) => { if (!e.dataTransfer?.files.length) return; e.preventDefault(); f.removeAttribute("data-drop"); take(e.dataTransfer.files[0]); });
  d.addEventListener("paste", (e) => { const x = [...(e.clipboardData?.files || [])].find((y) => /^image\//.test(y.type)); if (x) { e.preventDefault(); take(x); } });
  f.onsubmit = (e) => { e.preventDefault(); $(".save", d).click(); };
  const savedPic = async () => createImageBitmap(await (await fetch(CUSTOM.pic(was.pic))).blob());

  $(".save", d).onclick = async (e) => {
    const x = values(), key = nameKey(x.name), b = e.target;
    if (!x.name) { f.name.focus(); return err("It needs a name"); }
    if (official.has(key) || CUSTOM.all().some((c) => c.id !== id && !c.gone && nameKey(c.name) === key)) { f.name.focus(); return err("There's already a card with that name"); }
    const rival = x.replaces && CUSTOM.all().find((c) => c.id !== id && !c.gone && c.replaces === x.replaces);
    if (rival) { f.replaces.focus(); return err(`${rival.name} already comes instead of ${x.replaces}`); }
    if (x.domains.length > 2 && !(await ask("A legend's deck holds only cards within its domains, two for most. Save it with more?", { yes: "Save" }))) return;
    b.disabled = true;
    b.textContent = "Saving…";
    try {
      const rec = { ...x, drawn: !img && !keeps, created: was?.created || new Date().toISOString(), ...(was?.origin ? { origin: was.origin, mark: was.mark } : {}) };
      const battle = (t) => t === "Battlefield";
      if ((keeps || (rec.drawn && was?.drawn && was.pic && sameFace(x, was))) && battle(was.type) === battle(x.type)) Object.assign(rec, was.fonts ? { fonts: was.fonts } : {}, { pic: was.pic, table: was.table || null });
      else {
        const face = img || keeps ? faceOf(img || old || (await savedPic()), x.type) : (await symbolsReady(x), drawFace(x));
        rec.pic = await upload(face);
        if (rec.drawn && (FONTS.name || FONTS.text)) rec.fonts = { ...FONTS };
        rec.table = battle(x.type) ? await upload(turn(face, -1)) : null;
      }
      if (!was) await SYNC.now(); // the next number, after what other devices made
      const at = id || CUSTOM.nextId();
      STORE.put("card", at, rec);
      saved = true;
      d.close();
      toast(`${x.name} saved`);
      SYNC.now();
    } catch (e2) { err(e2.message); b.disabled = false; b.textContent = "Save"; }
  };
  if (was) $(".del", d).onclick = async () => {
    const used = CUSTOM.used(id);
    if (!(await ask(used ? `${was.name} is in a deck or a game of yours: those keep it, but it can't be found or added any more.` : `Take ${was.name} out for good?`, { yes: "Take out", danger: true }))) return;
    saved = true;
    d.close();
    if (used) STORE.put("card", id, { ...STORE.get("card", id), gone: true }); else STORE.del("card", id);
    toast(`${was.name} taken out`, { undo: () => { const { id: _, ...rec } = was; STORE.put("card", id, rec); } });
  };
  kinds();
  show();
  if (keeps) savedPic().then((x) => { old = x; if (d.open) show(); }).catch(() => err("Its picture can't be loaded now; it stays as it is"));
  if (!was) f.name.focus();
}

$("#new").onclick = () => edit(null);
$("#mine").onclick = (e) => { const b = e.target.closest("[data-edit]"); if (b && loggedIn()) edit(b.dataset.edit); };
// custom.html#CUS-001 (the card dialog's link) opens that card
function openLinked() {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!CUSTOM.IS_ID.test(id) || !loggedIn() || !CUSTOM.all().some((c) => c.id === id && !c.gone)) return;
  history.replaceState(null, "", location.pathname);
  edit(id);
}
addEventListener("hashchange", openLinked);
STORE.on((kinds) => { if (kinds.has("card")) draw(); });
SYNC.onState(() => { if ($("#new").disabled === loggedIn()) draw(); });
$("#synced").textContent = "";
draw();
openLinked();
