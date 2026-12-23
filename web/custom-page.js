"use strict";
// Making your own cards (custom.js has them among the page's cards). The picture is the card's whole face, as it lies on
// the table: a finished one of yours, or drawn here (face.js) from the values, artwork and a frame. The server keeps it
// (POST /pics), as everybody at the table loads it from there; what it's drawn from only you get back (POST /files):
//
//   card   …, frame: id, frameFile, art: {file, at}, front: {file, at}, full, fonts     (at: face.js picAt)
//   frame  "<uid>": {name, types: ["Unit", …], file, created}
//
// Needs face.js and library.js first.

const TYPE_KINDS = { Unit: ["", "Champion", "Signature", "Token"], Spell: ["", "Signature"], Gear: ["", "Signature", "Token"], Legend: [""], Battlefield: ["", "Token"], Rune: [""] };
// the tokens the table has pictures of (riftbound-tts, cards.json), by the names it finds them by
const TABLE_TOKENS = ["Buff", "Empowered", "XP Tracker", "Recruit", "Gold", "Sprite", "Mech", "Bird", "Sand Soldier", "Reflection", "Tentacle", "Bomb", "Shadow Clone", "Baron Pit", "Brush"];
// what a drawn face shows: a card saved again with the same keeps its picture, also on a device without the fonts
const FACE = ["name", "type", "supertype", "domains", "energy", "power", "might", "tags", "text", "flavour", "artist", "copyright", "code", "no", "rarity", "remind", "frame", "frameFile", "art", "front", "full"];
const flat = (x) => JSON.stringify(x && typeof x === "object" && !Array.isArray(x) ? Object.entries(x).sort() : x || null);
// b.fonts: slot -> the font it was drawn with; another one here is a reason to draw it again, one that isn't here is none
const sameFace = (a, b, frame) => FACE.every((k) => flat(a[k]) === flat(b[k])) && Object.entries(fontsUsed(frame)).every(([k, n]) => b.fonts?.[k] === n);
const loggedIn = () => SYNC.state().status !== "local";

// ---------- the pictures ----------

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

// a card's picture on the server, and a battlefield's as the table has it
const kept = async (face, type) => ({ pic: await upload(face), table: type === "Battlefield" ? await upload(turn(face, -1)) : null });

// ---------- what a card is drawn from ----------

const MOST = 5 << 20, files = new Map(); // id -> Promise of its bytes, as an ArrayBuffer
async function putFile(blob) {
  if (blob.size > MOST) throw new Error(`that file is too large: ${(blob.size / (1 << 20)).toFixed(1)} MB, the server keeps up to 5`);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let b = "";
  for (let i = 0; i < bytes.length; i += 32768) b += String.fromCharCode(...bytes.subarray(i, i + 32768));
  try {
    const { id } = await SYNC.call("POST", "/files", { data: btoa(b) });
    files.set(id, Promise.resolve(bytes.buffer));
    return id;
  } catch (e) { throw e.status === 404 ? new Error("this server can't keep artwork and frames yet: it needs the newest server.py") : e; }
}
function getFile(id) {
  if (!files.has(id)) {
    const p = SYNC.call("GET", `/files/${id}`).then(({ data }) => Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0)).buffer);
    p.catch(() => files.delete(id));
    files.set(id, p);
  }
  return files.get(id);
}
// artwork as it's kept: no larger than a card needs, and small enough. -> {img, blob}
async function artwork(file) {
  const src = await createImageBitmap(file), k = Math.min(1, 2400 / Math.max(src.width, src.height)), c = canvasOf(Math.round(src.width * k), Math.round(src.height * k));
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  if (k === 1 && file.size <= 2 << 20 && /^image\/(png|jpeg|webp)$/.test(file.type)) return { img: c, blob: file };
  for (const [type, q] of [["image/webp", 0.92], ["image/webp", 0.8], ["image/png"]]) {
    const blob = await new Promise((ok) => c.toBlob(ok, type, q));
    if (blob?.type === type && blob.size <= MOST) return { img: c, blob };
  }
  throw new Error("that picture is too large to keep");
}
// what of a card's name and numbers a demo font has only its logo for
function demoGone(v, frame) {
  const st = (k) => frame.slots[k] && styleOf(k, frame), all = [[curly(v.name), "name"], [costs(v.type) && v.supertype !== "Token" ? v.energy : "", "energy"], [hasMight(v.type) && v.might ? v.might : "", "might"]];
  return [...new Set(all.flatMap(([t, k]) => { const s = st(k); return s?.demo ? [...String(t)].filter((ch) => dud(s, ch)) : []; }))];
}
const loadArt = async (r) => (r?.file ? { file: r.file, at: r.at || null, img: await createImageBitmap(new Blob([await getFile(r.file)])) } : null);

const frames = () => STORE.all("frame").map(({ id, data }) => ({ id, ...data })).sort((a, b) => a.name.localeCompare(b.name));
// yours, then rb's (face.js); opened as a file, the page can't read those
const allFrames = () => [...frames(), ...(location.protocol === "file:" ? [] : RB_FRAMES)];
const frameOf = (id) => (id ? RB_FRAMES.find((f) => f.id === id) || STORE.get("frame", id) : null);
async function frameBytes(f) {
  if (!f.rb) return getFile(f.file);
  const r = await fetch(f.file);
  if (!r.ok) throw new Error(`${f.file.split("?")[0]} isn't there`);
  return r.arrayBuffer();
}
const read = new Map(); // file id -> the frame read
async function loadFrame(id, type) {
  await loadFonts();
  const f = frameOf(id);
  if (!f) return ownFrame(type === "Battlefield");
  if (!read.has(f.file)) read.set(f.file, Object.assign(FRAME.read(new TextDecoder().decode(await frameBytes(f))), { backdrop: !!f.rb }));
  return read.get(f.file);
}
const framesFor = (type) => allFrames().filter((f) => f.types?.includes(type));
// rb has its own for unit and gear tokens; yours are for any kind
const fits = (f, type, rarity, kind) => !!f?.types?.includes(type) && (!f.rarities?.length || f.rarities.includes(rarity)) && (!f.rb || !!f.token === (kind === "Token" && ["Unit", "Gear"].includes(type)));
// the frame for such a card: yours before rb's, and one for its rarity before one for all
const bestFrame = (type, rarity, kind) => allFrames().filter((f) => fits(f, type, rarity, kind)).sort((a, b) => !!a.rb - !!b.rb || !a.rarities?.length - !b.rarities?.length)[0] || null;
// everything a saved card is drawn from
async function lookOf(rec) {
  const [frame, art, front] = await Promise.all([loadFrame(rec.frame, rec.type), loadArt(rec.art), loadArt(rec.front)]);
  return { frame, art, front, full: !!rec.full };
}
// a face on a canvas of the page, in as many pixels as it has on the screen: by halves, as not every browser shrinks well
function shown(c, face) {
  const w = Math.min(face.width, Math.ceil(c.getBoundingClientRect().width * devicePixelRatio) || face.width);
  let from = face;
  while (from.width >= w * 2) { const h = canvasOf(from.width / 2, from.height / 2); h.getContext("2d").drawImage(from, 0, 0, h.width, h.height); from = h; }
  c.width = w; c.height = Math.round((face.height * w) / face.width);
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(from, 0, 0, c.width, c.height);
}
const stale = (id) => CUSTOM.all().filter((c) => c.frame === id && !c.gone && c.drawn && c.frameFile !== frameOf(id)?.file);
// fonts to ask about before drawing: with rb's frames only those the card had, as not everybody has the game's
const fontsAsked = (frame, id, before) => (frameOf(id)?.rb ? [...new Set(Object.entries(before || {}).filter(([k, n]) => !LIKE_STYLES[n] && (!fontsUsed(frame)[k] || LIKE_STYLES[fontsUsed(frame)[k]])).map(([, n]) => n))] : fontsMissing(frame, before));
const fontsOk = async (missing) => !missing.length || ask(`${missing.join(" and ")} ${missing.length > 1 ? "aren't" : "isn't"} on this device, so the text would be drawn in another font.`, { yes: "Draw it anyway" });

function save(blob, name) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function framesSheet() {
  const kinds = Object.keys(TYPE_KINDS);
  const d = sheet({ title: "Frames", cls: "wide tall", html: `<p>rb has frames like the game's for every type and rarity, and picks the right one. Yours go before them: a frame is an SVG you draw elsewhere, in Affinity for example. The names of its layers say where a card's artwork, name, numbers and text go.</p>
    <div class="row"><label class="btn filled file-btn"><input type="file" accept=".svg,image/svg+xml" multiple>Add frames</label><button type="button" class="btn tonal" data-example="">Example, upright</button><button type="button" class="btn tonal" data-example="1">Example, lying</button></div>
    <p class="err" role="alert"></p><div class="frames mine"></div>
    <details class="layers rb-frames"><summary>rb's frames</summary><div class="frames"></div></details>
    <details class="layers"><summary>The layers' names</summary><dl>
      <dt>art</dt><dd>The artwork's window, in any shape. It's filled where it lies among the layers.</dd>
      <dt>art-front</dt><dd>Where a cut-out goes that reaches over the frame: layers above this one cover it. Any small shape; it isn't drawn.</dd>
      <dt>name, subtitle, text, flavour, artist, copyright, set</dt><dd>Text. A sample text in the layer gives the font, size, colour and place, a shape named <b>box</b> in it the room. Without a sample it's set like the game's cards. The subtitle is what follows the comma in a name. Words after the layer's name: center, right, middle, bottom, upper.</dd>
      <dt>tagline</dt><dd>The type and the tags: in slanted boxes, on epic cards in gold with diamonds between. "tagline boxes" and "tagline diamonds" are always so. A line named <b>line</b> in it ends with the text. Or type and tags, as plain text.</dd>
      <dt>text-flipped</dt><dd>The text once more, upside down, for battlefields.</dd>
      <dt>brush</dt><dd>In the artist layer: a drawing that stays in front of the name.</dd>
      <dt>energy, power, might</dt><dd>Numbers, grouped with their badge; the group is left out when a card has none. Power without a sample text is drawn as runes, on pills if it's named power pill.</dd>
      <dt>icon, type-icon, rarity</dt><dd>The symbols of the card's domains, type and rarity.</dd>
      <dt>emblems</dt><dd>A legend's domains, large, one under the other.</dd>
      <dt>bar</dt><dd>The room for an epic card's name bar. It ends in grains a little after the name.</dd>
      <dt>domain-plate</dt><dd>The room for a name bar like the common cards': rb draws it in the domain's colour, with its sign and grain. "domain-plate-both" has the sign on both halves, as legends do; "domain-plate-clear" lets the artwork through on the right, as rare cards do. A shape named <b>keep-free</b> cuts a gap into it and the tagline's boxes.</dd>
      <dt>grained-paper</dt><dd>The text's paper as on common cards: white, with grains of this shape's colour towards the bottom right.</dd>
      <dt>flavour-band</dt><dd>Behind the flavour text: it grows upwards when the text is longer, and "flavour-band-top" moves along.</dd>
      <dt>domain</dt><dd>Takes the domain's colour: draw it in white or greys, as shapes or a picture. Two domains fade into each other, in grains across a name bar; or use domain 1 and domain 2.</dd>
      <dt>colors</dt><dd>Shapes named fury, calm, mind, body, chaos and order in it: your own domain colours.</dd>
      <dt>stamp</dt><dd>Only drawn on epic and showcase cards, as the golden seal at the bottom left since Legacy.</dd>
      <dt>fury, one-domain, champion, rare, full-art, framed…</dt><dd>Only drawn on cards of that domain, with one domain or two (two-domains), of that kind or rarity, or with the art past its window or not.</dd></dl></details>` });
  const err = (t) => { $(".err", d).textContent = t || ""; };
  const sample = (type, rarity) => ({ id: "CUS-001", name: "Sample, Example", type, supertype: "", domains: ["Fury", "Mind"], energy: 3, power: 1, might: 4, tags: ["Tag"], rarity: rarity || "Rare", artist: "Artist", text: "[Tank] When I conquer, draw 1.", flavour: "Flavour text." });
  async function readFile(file) {
    if (file.size > MOST) throw new Error(`that file is ${(file.size / (1 << 20)).toFixed(1)} MB, the server keeps up to 5: export its pictures smaller`);
    const f = FRAME.read(await file.text());
    if (!f.found.length) throw new Error("no layer in it has a name this page knows: see The layers' names below");
    return f;
  }
  function list() {
    const again = (n) => (n ? `<button type="button" class="btn filled again">Draw ${n === 1 ? "its card" : `its ${n} cards`} again</button>` : "");
    $(".rb-frames .frames", d).innerHTML = RB_FRAMES.map((f) => `<article class="frame" data-id="${esc(f.id)}"><canvas></canvas><div class="fields"><b>${esc(f.name)}</b><p>${f.rarities.length ? f.rarities.map(gem).join(" ") : f.token ? "Tokens" : "Every rarity"}</p><div class="row">${again(stale(f.id).length)}<button type="button" class="btn tonal keep">Save as SVG</button></div></div></article>`).join("");
    $(".frames.mine", d).innerHTML = frames().map((f) => { const n = stale(f.id).length; return `<article class="frame" data-id="${esc(f.id)}"><canvas></canvas><div class="fields"><label class="field"><span>Name</span><input name="frameName" maxlength="80" value="${esc(f.name)}"></label>
      <div class="chips">${kinds.map((t) => `<label class="chip-check"><input type="checkbox" name="types" value="${t}"${f.types?.includes(t) ? " checked" : ""}><span>${t}</span></label>`).join("")}</div>
      <fieldset class="field"><legend>Rarities, if not for all</legend><div class="chips">${RARITY_ORDER.map((t) => `<label class="chip-check" title="${esc(t)}"><input type="checkbox" name="rarities" value="${esc(t)}"${f.rarities?.includes(t) ? " checked" : ""}><span>${gem(t)}</span></label>`).join("")}</div></fieldset><p class="note told"></p>
      <div class="row">${again(n)}<label class="btn tonal file-btn"><input type="file" accept=".svg,image/svg+xml">New version</label><button type="button" class="btn text danger-text del">Take out</button></div></div></article>`; }).join("");
    const rbs = $(".rb-frames", d);
    if (RB_FRAMES.some((f) => stale(f.id).length)) rbs.open = true;
    show(frames());
    if (rbs.open) show(RB_FRAMES);
  }
  function show(list) {
    for (const f of list) (async () => {
      const at = $(`[data-id="${CSS.escape(f.id)}"]`, d), type = f.types?.[0] || "Unit";
      try {
        const frame = await loadFrame(f.id, type), face = await painted({ ...sample(type, f.rarities?.[0]), ...(f.token ? { supertype: "Token", domains: [], rarity: "Common" } : {}) }, { frame }), c = $("canvas", at);
        shown(c, face);
        const missing = fontsMissing(frame);
        if (!f.rb) $(".told", at).textContent = [`Found: ${frame.found.join(", ")}.`, ...frame.notes.map((x) => `${x}.`), ...(missing.length ? [`Not on this device: ${missing.join(", ")}.`] : [])].join(" ");
      } catch (e) { if (at) (f.rb ? $("p", at) : $(".told", at)).textContent = `Can't be shown: ${e.message}`; }
    })();
  }
  $(".rb-frames", d).addEventListener("toggle", (e) => { if (e.target.open) show(RB_FRAMES); });
  const change = (id, x) => STORE.put("frame", id, { ...STORE.get("frame", id), ...x });
  d.addEventListener("change", async (e) => {
    const at = e.target.closest(".frame"), id = at?.dataset.id;
    if (e.target.name === "frameName") return e.target.value.trim() && change(id, { name: e.target.value.trim() });
    if (e.target.type === "checkbox") return change(id, { [e.target.name]: [...at.querySelectorAll(`[name=${e.target.name}]:checked`)].map((x) => x.value) });
    if (e.target.type !== "file" || !e.target.files[0]) return;
    const files = [...e.target.files];
    e.target.value = "";
    err("");
    for (const file of files) try {
      const f = await readFile(file), saved = await putFile(file);
      read.set(saved, f);
      if (id) change(id, { file: saved });
      else STORE.put("frame", crypto.randomUUID(), { name: file.name.replace(/\.svg$/i, "").slice(0, 80), types: f.land ? ["Battlefield"] : [kinds.find((t) => file.name.toLowerCase().includes(t.toLowerCase())) || "Unit"], rarities: RARITY_ORDER.filter((r) => new RegExp(`\\b${r}\\b`, "i").test(file.name.replace(/_/g, " "))), file: saved, created: new Date().toISOString() });
      SYNC.now();
      list();
    } catch (e2) { err(`${file.name}: ${e2.message}`); }
  });
  d.addEventListener("click", async (e) => {
    const b = e.target.closest("button"), id = b?.closest(".frame")?.dataset.id;
    if (b?.dataset.example !== undefined) return save(new Blob([plainFrame(!!b.dataset.example)], { type: "image/svg+xml" }), `rb-frame-${b.dataset.example ? "lying" : "upright"}.svg`);
    if (b?.matches(".keep")) { const f = frameOf(id); return frameBytes(f).then((x) => save(new Blob([x], { type: "image/svg+xml" }), `${EXPORT.fileName(f.name)}.svg`)).catch((e2) => err(e2.message)); }
    if (b?.matches(".del")) {
      const f = STORE.get("frame", id), n = CUSTOM.all().filter((c) => c.frame === id && !c.gone).length;
      if (!(await ask(n ? `${n === 1 ? "A card is" : `${n} cards are`} drawn with ${f.name}. They keep their pictures, but are drawn with another frame once you change them.` : `Take ${f.name} out?`, { yes: "Take out", danger: true }))) return;
      STORE.del("frame", id);
      list();
      toast(`${f.name} taken out`, { undo: () => { STORE.put("frame", id, f); if (d.open) list(); } });
    }
    if (b?.matches(".again")) {
      const cards = stale(id), frame = await loadFrame(id);
      if (!(await fontsOk(fontsAsked(frame, id, cards.find((c) => c.fonts)?.fonts)))) return;
      b.disabled = true;
      let n = 0;
      try {
        for (const c of cards) {
          b.textContent = `Drawing ${++n} of ${cards.length}…`;
          const look = await lookOf(c), pics = await kept(await painted(c, look), c.type), rec = STORE.get("card", c.id), tr = {};
          for (const [l, t] of Object.entries(c.tr || {})) tr[l] = { ...t, ...(await kept(await painted(translated(c, l), look), c.type)) };
          STORE.put("card", c.id, { ...rec, ...pics, ...(c.tr ? { tr } : {}), frameFile: frameOf(id).file, fonts: fontsUsed(frame) });
        }
        toast(`${cards.length === 1 ? "1 card" : `${cards.length} cards`} drawn again`);
      } catch (e2) { err(e2.message); }
      SYNC.now();
      list();
    }
  });
  list();
}

// ---------- the cards ----------

function draw() {
  const mine = CUSTOM.all().filter((c) => !c.gone);
  $("#find").hidden = !mine.length;
  $("#about").innerHTML = loggedIn() ? (mine.length ? `On the table: <code>rb deck</code> brings the ones in a deck, <code>rb cards</code> all of them for <code>spawn &lt;name&gt;</code>.` : "Your own cards and tokens, to build decks with and to play on Tabletop Simulator.")
    : "Log in first (top right): the server keeps the pictures, so the table can load them.";
  $("#new").disabled = $("#frames").disabled = !loggedIn();
  $("#export").hidden = !mine.length;
  $("#mine").innerHTML = mine.map((r) => {
    const c = CUSTOM.card(r.id, r), img = c.printings[0].img;
    return `<div class="own-card${c.landscape ? " land" : ""}"><button type="button" class="card${c.landscape ? " land" : ""}" data-edit="${esc(r.id)}" title="Change ${esc(c.name)}">${img ? `<img loading="lazy" src="${esc(img)}" alt="${esc(c.name)}">` : `<span class="noimg">${esc(c.name)}</span>`}</button>
      <b>${esc(c.name)}</b><small>${esc([c.supertype, c.type].filter(Boolean).join(" "))} · ${esc([c.printed, r.id].filter(Boolean).join(" · "))}${r.replaces ? ` · instead of ${esc(r.replaces)}` : ""}</small>${c.type === "Legend" ? `<span class="more"><a href="./?build=new&legend=${esc(r.id)}">Build a deck</a></span>` : ""}</div>`;
  }).join("");
}

// the set code or copyright of the card made last, for the next one
const last = (k) => CUSTOM.all().filter((c) => !c.gone).sort((a, b) => String(b.created).localeCompare(String(a.created)))[0]?.[k];
// a rarity by its symbol; promo cards have none
// buttons for characters a keyboard hasn't
const SIGNS = { "—": "Long dash; two hyphens become one", "•": "A list item at the start of a line, or a dot between two things", "“”": "Quotes; plain ones become these on the card" };
const signs = (...list) => list.map((x) => `<button type="button" data-sym="${x}" title="${SIGNS[x]}">${x}</button>`).join("");
const gem = (r) => ICONS.rarity(r) || esc(r);
const nameKey = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
const official = new Set(CARDS.filter((c) => !c.custom).map((c) => nameKey(c.name)));

// the form. id: a card to change, or null; from: values to start with (a card not saved, brought back)
function edit(id, from = null) {
  const was = id ? CUSTOM.all().find((c) => c.id === id) : null, v = from || was || {};
  let how = from?.how || (was ? (was.drawn ? "drawn" : "own") : localStorage.getItem("rb-card-how") === "own" ? "own" : "drawn"); // drawn here, or a finished picture
  const check = (name, value, on, label) => `<label class="chip-check"><input type="checkbox" name="${name}" value="${esc(value)}"${on ? " checked" : ""}><span>${label}</span></label>`;
  const tokens = [...CUSTOM.all().filter((c) => c.supertype === "Token" && !c.gone && c.id !== id).map((c) => [c.id, c.name]), ...TABLE_TOKENS.map((n) => [n, n])];
  const d = sheet({ title: was ? was.name : "New card", cls: "wide tall own-sheet", onClose: () => { if (dirty && !saved) { const back = values(); toast("Not saved", { act: ["Go back", () => edit(id, { ...back, full: f.full.checked, img, look, how })] }); } }, html: `<form class="own-form">
    <div class="face">${seg("The picture", "how", [["drawn", "Drawn here"], ["own", "Finished picture"]], how)}<canvas></canvas>
      <div class="fields pic-own"><label class="btn tonal file-btn"><input type="file" name="file" accept="image/*">Choose a picture</label><p class="note">Or drop or paste one: the whole card.</p></div>
      <div class="fields pic-drawn">
        <div class="art-row"><label class="btn tonal file-btn"><input type="file" name="art" accept="image/*"><span>Artwork</span></label><button type="button" class="icon-btn" data-off="art" aria-label="Take the artwork out">✕</button></div>
        <div class="art-row"><label class="btn tonal file-btn"><input type="file" name="front" accept="image/*"><span>Cut-out in front</span></label><button type="button" class="icon-btn" data-off="front" aria-label="Take the cut-out out">✕</button></div>
        <label class="chip-check past"><input type="checkbox" name="full"${v.full ? " checked" : ""}><span>Art past its window</span></label>
        <div class="moves">${seg("Move", "moves", [["art", "Artwork"], ["front", "Cut-out"]], "art")}<label class="field"><span>Size</span><input type="range" name="zoom" min="-2" max="3" step="0.01"></label><button type="button" class="btn text reset">Fit again</button></div>
        <label class="field"><span>Frame</span><select name="frame"></select></label>
        <details class="fonts"><summary>Fonts</summary>${Object.entries(ROLES).map(([k, l]) => `<label class="field"><span>${l}</span><input name="font-${k}" value="${esc(FONTS[k] || "")}" autocomplete="off" spellcheck="false"></label>`).join("")}<p class="note">Names of fonts installed on this computer, to use others. Without the game's fonts, rb draws with free ones that look like them.</p></details>
        <p class="note no-font"></p>
      </div>
      <button type="button" class="btn text download">Download the picture</button></div>
    <div class="fields">
      <div class="tongues tr"></div>
      <label class="field tr"><span>Name</span><input name="name" maxlength="80" autocomplete="off" required value="${esc(v.name || "")}"></label>
      <label class="field"><span>Type</span><select name="type">${Object.keys(TYPE_KINDS).map((t) => `<option${t === (v.type || "Unit") ? " selected" : ""}>${t}</option>`).join("")}</select></label>
      <div class="kinds"></div>
      <label class="field instead"><span>On the table, instead of</span><select name="replaces"><option value="">nothing: a token of its own</option>${TABLE_TOKENS.map((t) => `<option${t === v.replaces ? " selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="field champ"><span>Champion</span><input name="champion" list="champs" autocomplete="off" value="${esc(v.champion || "")}"></label>
      <datalist id="champs">${[...new Set(LEGENDS.map((l) => l.champion))].sort().map((c) => `<option>${esc(c)}</option>`).join("")}</datalist>
      <fieldset class="field"><legend>Domains</legend><div class="chips">${S.domainOrder.map((x) => check("domains", cap(x), v.domains?.includes(cap(x)), `${ICONS.domain(x)}&nbsp;${esc(cap(x))}`)).join("")}</div></fieldset>
      <div class="nums"><span class="field c"><span>Energy</span>${stepper("energy", v.energy || 0, { max: 20, label: "Energy" })}</span><span class="field c"><span>Power</span>${stepper("power", v.power || 0, { max: 9, label: "Power" })}</span><span class="field m"><span></span>${stepper("might", v.might || 0, { max: 30, label: "Might" })}</span></div>
      <label class="field tr"><span>Text</span><textarea name="text" rows="4" maxlength="1500" placeholder="[Tank] When I conquer, draw 1.">${esc(shortText(v.text || ""))}</textarea></label>
      <div class="terms kws tr" role="group" aria-label="Put a keyword in the text" hidden></div>
      <details class="layers words tr" hidden><summary>Word help</summary><p class="note">Words from your English text. Press one to insert it.</p><div class="terms"></div></details>
      <ul class="typing tr" aria-label="What fits here" hidden></ul>
      <div class="syms tr" role="group" aria-label="Put a symbol in the text">${[":might:", ":exhaust:", ":1:", ":2:", ":rainbow:", ...S.domainOrder.map((x) => `:${x.toLowerCase()}:`)].map((x) => `<button type="button" data-sym="${x}" title="${x}">${richText(longText(x), null)}</button>`).join("")}<button type="button" data-sym="→" title="Between when it happens and what happens">→</button><button type="button" data-sym="{}" title="The marked word is a target"><span class="target">unit</span></button>${signs("—", "•")}</div>
      <div class="explains tr"><label class="chip-check"><input type="checkbox" name="remind"${v.remind ? " checked" : ""}><span>Explain the keywords</span></label><button type="button" class="btn text write-out" title="To change them, or keep only some">Write the reminders into the text</button></div>
      <details class="layers tr"><summary>Writing the text</summary><dl><dt>:1:, :might:, :exhaust:, :rainbow:, :fury:</dt><dd>Symbols. A colon shows what there is; Tab takes the first.</dd><dt>[Tank], [Equip :1:]</dt><dd>A keyword's banner, with its cost.</dd><dt>[Reaction][&gt;]</dt><dd>A pointed banner, before what it does. A second one fits into it: [Empowered][&gt;][&gt;&gt;][Deathknell][&gt;].</dd>
        <dt>-&gt; and {gear}</dt><dd>The arrow and the grey box for a target, as on cards since Legacy.</dd><dt>Enter, Shift + Enter</dt><dd>A new paragraph, or only a new line (it shows as ↵ here).</dd><dt>- or •</dt><dd>At the start of a line: a list item. Enter begins the next one, and once more ends the list. An empty line before an item leaves a gap.</dd><dt>--, &quot;</dt><dd>A long dash —, and quotes: they turn into “ ” on the card.</dd><dt>Explain the keywords</dt><dd>Puts the game's reminder texts on the card, for keywords that have none in your text. Your text stays as it is; the button beside it writes them in, to change them.</dd></dl></details>
      <p class="shown tr"></p>
      <fieldset class="field"><legend>Makes these tokens (✦ on the table)</legend><div class="chips">${tokens.map(([k, n]) => check("makes", k, v.makes?.includes(k), esc(n))).join("")}</div></fieldset>
      <div class="field tr tags-field"><span>Tags</span>${tagInput("tags", v.tags || [], [])}</div>
      <label class="field tr"><span>Flavour text</span><textarea name="flavour" rows="2" maxlength="500" placeholder="&quot;Quote&quot;, then --Name on its own line">${esc(v.flavour || "")}</textarea></label>
      <div class="syms tr" data-into="flavour" role="group" aria-label="Put a character in the flavour text">${signs("“”", "—", "•")}</div>
      <fieldset class="field gems"><legend>Rarity: <span class="gem-said"></span></legend><div class="chips">${RARITY_ORDER.map((r) => `<label class="chip-check" title="${esc(r)}"><input type="radio" name="rarity" value="${esc(r)}"${r === (v.rarity || "Common") ? " checked" : ""}><span>${gem(r)}</span></label>`).join("")}</div></fieldset>
      <label class="field"><span>Artist</span><input name="artist" maxlength="80" autocomplete="off" value="${esc(v.artist || "")}"></label>
      <label class="field"><span>Copyright, under the artist</span><input name="copyright" maxlength="60" autocomplete="off" placeholder="(c)2026 Your name: (c) becomes ©" value="${esc((was || from ? v.copyright : last("copyright")) || "")}"></label>
      <div class="nums set-line"><label class="field"><span>Set code</span><input name="code" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CUS" value="${esc((was || from ? v.code : last("code")) || "")}"></label><label class="field"><span>Number in the set</span><input name="no" maxlength="12" autocomplete="off" spellcheck="false" placeholder="${esc(String(Number((id || CUSTOM.nextId()).split("-")[1])).padStart(3, "0"))}" value="${esc(v.no || "")}"></label></div>
    </div></form>
    <p class="err" role="alert"></p>
    <div class="row end sticky">${was ? `<button type="button" class="btn text danger-text del">Take out</button><span class="grow"></span>` : ""}<button type="button" class="btn filled save">Save</button></div>` });
  const f = $("form", d), err = (t) => { $(".err", d).textContent = t || ""; };
  const gemSaid = () => { $(".gem-said", f).textContent = f.rarity.value; };
  gemSaid();
  let img = from?.img || null, dirty = !!from, saved = false; // img: the finished picture given now; the saved one stays unless one is
  let keeps = !!was && !was.drawn && !img, old = null; // keeps the saved finished picture; old: the saved picture, loaded
  // what it's drawn from: {frame (read), id (of the frame), art, front: {img, at, file, or blob until it's saved}}
  let look = from?.look || { frame: null, id: v.frame || (was ? null : bestFrame(v.type || "Unit", v.rarity || "Common", v.supertype)?.id) || null, art: null, front: null };
  const best = () => bestFrame(f.type.value, f.rarity.value, f.supertype?.value)?.id || null;
  let auto = false; // the frame is the one for this type and rarity, and follows them; one chosen by hand stays while it fits
  const several = (name) => [...f.querySelectorAll(`[name=${name}]:checked`)].map((x) => x.value), num = (name) => Math.max(0, Math.round(Number(f[name].value) || 0));
  // what it says in each language; the fields hold the one that's shown
  let tongueNow = "en";
  const says = { en: null, ...Object.fromEntries(Object.entries(v.tr || {}).map(([l, t]) => [l, { name: t.name || "", text: t.text || "", flavour: t.flavour || "", tags: t.tags || [] }])) }, pics = {}; // pics: finished pictures in other languages
  const keep = () => { says[tongueNow] = { name: f.name.value.trim().replace(/\s+/g, " "), text: longText(f.text.value.replace(/\r/g, "").trim()), flavour: f.flavour.value.replace(/\r/g, "").trim(), tags: splitTags(f.tags.value) }; };
  const values = () => {
    keep();
    const type = f.type.value, supertype = f.supertype?.value || null, { en, ...others } = says;
    return { name: en.name, type, supertype, domains: several("domains"), makes: several("makes"), text: en.text, tags: en.tags, remind: f.remind.checked, ...(Object.keys(others).length ? { tr: others } : {}), replaces: (supertype === "Token" && f.replaces.value) || null, artist: f.artist.value.trim() || null, copyright: f.copyright.value.trim() || null, code: f.code.value.trim().toUpperCase() || null, no: f.no.value.trim() || null,
      champion: (type === "Legend" || ["Champion", "Signature"].includes(supertype)) && f.champion.value.trim() ? f.champion.value.trim() : null,
      energy: costs(type) ? num("energy") : 0, power: costs(type) ? num("power") : 0, might: hasMight(type) ? num("might") : 0, rarity: f.rarity.value, flavour: en.flavour || null };
  };
  let pending = null, frame = 0;
  const number = id || CUSTOM.nextId();
  const put = (face) => shown($("canvas", d), face);
  const drawnLook = () => ({ ...look, full: f.full.checked });
  function show() {
    const all = values(), x = translated(all, tongueNow), own = how === "own", moves = f.moves.value === "front" && look.front ? "front" : "art", at = look[moves];
    $(".shown", d).innerHTML = x.text ? richText(x.remind ? explain(x.text, { lang: tongueNow, domains: x.domains }) : x.text, null) : "";
    $(".write-out", d).disabled = explain(x.text, { lang: tongueNow, domains: x.domains }) === x.text;
    $(".pic-own", d).hidden = !own;
    $(".pic-drawn", d).hidden = own;
    if (own) { const of = tongueNow === "en" ? img || old : pics[tongueNow]; put(of ? faceOf(of, x.type) : canvasOf(x.type === "Battlefield" ? TALL : BIG, x.type === "Battlefield" ? BIG : TALL)); $(".download", d).hidden = !of; return; }
    $(".download", d).hidden = !look.frame;
    if (!look.frame) return;
    for (const k of ["art", "front"]) $(`[data-off=${k}]`, d).hidden = !look[k];
    $(".past", d).hidden = !look.art;
    $(".moves", d).hidden = !at;
    $(".moves .seg", d).hidden = !look.art || !look.front;
    $("canvas", d).classList.toggle("moves-art", !!at);
    if (at && document.activeElement !== f.zoom) f.zoom.value = Math.log2(rect(moves).w / fitted(moves).w);
    const missing = fontsAsked(look.frame, look.id, was?.fonts), wait = [], face = paint({ ...x, id: number }, drawnLook(), wait), gone = demoGone(x, look.frame);
    $(".no-font", d).textContent = [missing.length ? `Not on this device: ${missing.join(", ")}. Another font takes its place.` : "", gone.length ? `A demo font has no ${gone.join(" ")}: another font takes over there.` : ""].join(" ").trim();
    for (const k of Object.keys(ROLES)) f[`font-${k}`].placeholder = Object.entries(fontsUsed(look.frame)).find(([y]) => STYLES[y].role === k)?.[1] || "the system's";
    if (!wait.length || !$("canvas", d).dataset.drawn) { put(face); $("canvas", d).dataset.drawn = "1"; }
    if (wait.length && !pending) pending = Promise.all(wait).then(() => { pending = null; if (d.open) show(); });
  }
  // the languages: English, the ones it has, and another. In one the English stands above each field
  const LINES = [["name", "Name"], ["text", "Text"], ["flavour", "Flavour text"]];
  function tongues() {
    const have = Object.keys(says), more = Object.keys(CARD_LANGS).filter((l) => !have.includes(l)), box = $(".tongues", d), en = says.en, other = tongueNow !== "en";
    box.innerHTML = `<div class="pills" role="group" aria-label="Language">${have.map((l) => `<button type="button" class="pill-btn" data-tongue="${l}" aria-pressed="${l === tongueNow}">${CARD_LANGS[l]?.name || l}</button>`).join("")}</div>${more.length ? `<label class="field add-tongue"><span class="sr">Another language</span><select name="tongue"><option value="">+ Language</option>${more.map((l) => `<option value="${l}">${CARD_LANGS[l].name}</option>`).join("")}</select></label>` : ""}${other ? `<label class="chip-check"><input type="checkbox" name="blind"${localStorage.getItem("rb-card-blind") ? " checked" : ""}><span>Hide the English</span></label><button type="button" class="btn text danger-text drop-tongue">Take ${esc(CARD_LANGS[tongueNow]?.name || tongueNow)} out</button>` : ""}`;
    f.classList.toggle("in-tongue", other);
    f.classList.toggle("blind", other && !!localStorage.getItem("rb-card-blind"));
    f.querySelectorAll(".orig").forEach((o) => o.remove());
    if (other) for (const [k] of LINES) if (en[k]) f[k].closest(".field").insertAdjacentHTML("beforebegin", `<p class="orig tr" tabindex="0" lang="en">${k === "name" ? esc(en[k]) : richText(en[k], null)}</p>`);
    for (const [k] of LINES) f[k].lang = tongueNow === "zh" ? "zh-Hans" : tongueNow === "tc" ? "zh-Hant" : tongueNow;
    // the keywords the English has, and its words for whoever is stuck
    const terms = other && TERMS[tongueNow] && en.text ? TERMS[tongueNow].filter(([e], i, all) => new RegExp(`\\b${e}s?\\b`, "i").test(all.slice(0, i).reduce((t, [x]) => t.replace(new RegExp(`\\b${x}s?\\b`, "gi"), "·"), straight(en.text)))) : [];
    const kws = other ? [...new Map([...en.text.matchAll(/\[(\p{L}[\p{L} -]*?)(?: ?\d+)?(?: ?:rb_\w+?:)*\]/gu)].map((m) => [m[1].toLowerCase(), m])).values()].map((m) => [m[0], `${kwIn(m[1], tongueNow)}`]) : [];
    const chip = (put, say, en) => `<button type="button" data-put="${esc(put)}"><b>${esc(say)}</b> <small>${esc(en)}</small></button>`;
    $(".kws", d).hidden = !kws.length;
    $(".words", d).hidden = !terms.length;
    $(".kws", d).innerHTML = kws.map(([put, say]) => chip(put, say, put.replace(/ ?:rb_\w+:/g, ""))).join("");
    $(".words .terms", d).innerHTML = terms.map(([e, w]) => chip(w.replace(/…/g, ""), w, e.replace(/s?\?/g, ""))).join("");
  }
  function speak(l) {
    if (l === tongueNow) return;
    keep();
    tongueNow = l;
    const t = (says[l] ||= { name: "", text: "", flavour: "", tags: [] });
    f.name.value = t.name; f.text.value = shortText(t.text); f.flavour.value = t.flavour;
    const auto = l === "en" ? [] : (says.en.tags || []).map((x) => tagIn(x, l));
    $(".tags-field", d).innerHTML = `<span>Tags</span>${tagInput("tags", t.tags, [])}${auto.length ? `<p class="note">Without any: ${esc(auto.join(", "))}</p>` : ""}`;
    f.name.placeholder = l === "en" ? "" : says.en.name;
    if (how === "own" && l !== "en" && !pics[l] && was?.tr?.[l]?.pic) fetch(CUSTOM.pic(was.tr[l].pic)).then((r) => r.blob()).then(createImageBitmap).then((x) => { pics[l] ||= x; if (d.open && tongueNow === l) show(); }).catch(() => err("Its picture in this language can't be loaded now; it stays as it is"));
    hints.at = null; typed.hidden = true;
    tongues();
    show();
  }
  f.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (b?.dataset.tongue) return speak(b.dataset.tongue);
    if (b?.dataset.put) { const at = f.text.selectionStart; f.text.setRangeText(b.dataset.put, at, f.text.selectionEnd, "end"); f.text.focus(); f.text.dispatchEvent(new Event("input", { bubbles: true })); return; }
    if (b?.matches(".write-out")) { const x = translated(values(), tongueNow), lang = tongueNow; f.text.value = shortText(explain(says[lang].text || x.text, { lang, domains: x.domains })); f.remind.checked = false; f.text.dispatchEvent(new Event("input", { bubbles: true })); return; }
    if (b?.matches(".drop-tongue")) {
      const l = tongueNow, t = (keep(), says[l]);
      if ((t.name || t.text || t.flavour) && !(await ask(`Take what it says in ${CARD_LANGS[l]?.name || l} out?`, { yes: "Take out", danger: true }))) return;
      speak("en"); delete says[l]; delete pics[l]; dirty = true; tongues(); show();
    }
  });
  const soon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => d.open && show()); };
  const rect = (k) => (k === "front" ? frontAt(drawnLook()) : picAt(look.art.img, look.art.at, look.frame, f.full.checked));
  const fitted = (k) => (k === "front" ? frontAt({ ...drawnLook(), front: { ...look.front, at: null } }) : picAt(look.art.img, null, look.frame, f.full.checked));
  const moving = () => (how === "drawn" && look.frame ? (f.moves.value === "front" && look.front ? "front" : look.art ? "art" : look.front ? "front" : null) : null);
  // moves by card pixels, sizes around the picture's middle
  function move(dx, dy, scale = 1) {
    const k = moving();
    if (!k) return;
    const r = rect(k), w = Math.min(look.frame.W * 12, Math.max(40, r.w * scale)), h = (w * r.h) / r.w;
    look[k] = { ...look[k], at: placed({ x: r.x + dx - (w - r.w) / 2, y: r.y + dy - (h - r.h) / 2, w, h }, look.frame) };
    dirty = true;
    soon();
  }
  const reading = new Set(); // pictures and frames still being read: saving waits for them
  // the frame chosen, or one for the type; what was read last counts
  let asked = 0;
  function framed(changed) {
    const job = frameIt(changed).finally(() => reading.delete(job));
    reading.add(job);
  }
  // did it load?
  async function frameIt(changed = false) {
    const type = f.type.value, list = framesFor(type), n = ++asked, now = list.find((x) => x.id === look.id);
    // another type or rarity: the frame for it, unless this one is for it too
    if (changed ? auto || (look.id && !fits(now, type, f.rarity.value, f.supertype?.value)) : look.id && !now) look.id = best();
    auto = look.id === best();
    const opts = (l) => l.map((x) => `<option value="${esc(x.id)}"${x.id === look.id ? " selected" : ""}>${esc(x.name)}</option>`).join(""), [own, rbs] = [list.filter((x) => !x.rb), list.filter((x) => x.rb)];
    f.frame.innerHTML = `<option value="">Plain</option>${own.length ? `<optgroup label="Yours">${opts(own)}</optgroup><optgroup label="rb's">${opts(rbs)}</optgroup>` : opts(rbs)}`;
    try { const got = await loadFrame(look.id, type); if (n === asked && d.open) { look.frame = got; show(); } return true; }
    catch (e) { if (n === asked && d.open) { err(`That frame can't be loaded: ${e.message}`); look.id = null; look.frame = ownFrame(type === "Battlefield"); f.frame.value = ""; show(); } return n !== asked; }
  }
  function kinds(changed = false) {
    const type = f.type.value, now = f.supertype ? f.supertype.value : v.supertype || "", list = TYPE_KINDS[type];
    $(".kinds", d).innerHTML = list.length > 1 ? seg("Kind", "supertype", list.map((k) => [k, k || "Plain"]), list.includes(now) ? now : "") : "";
    fields();
    framed(changed);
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
  function take(file, as = how === "own" ? "own" : look.art && !look.front && file?.type === "image/png" ? "front" : "art") {
    if (!file || !/^image\//.test(file.type)) return err("That's not a picture");
    const job = read(file, as).finally(() => reading.delete(job));
    reading.add(job);
  }
  // was it one?
  async function read(file, as) {
    try {
      if (as === "own" && tongueNow !== "en") pics[tongueNow] = await createImageBitmap(file);
      else if (as === "own") { img = await createImageBitmap(file); keeps = false; }
      else { look[as] = { ...(await artwork(file)), at: null }; if (as === "front") f.moves.value = "front"; }
      dirty = true; err(""); show();
      return true;
    } catch (e) { err(e.message && !/decode|source image/i.test(e.message) ? e.message : "Can't read that picture"); return false; }
  }
  f.addEventListener("input", (e) => {
    if (e.target.type === "file") return;
    if (e.target.name === "moves") return show();
    if (e.target.name === "tongue") { const l = f.tongue.value; dirty = true; if (l) speak(l); return f.name.focus(); }
    if (e.target.name === "blind") { try { if (f.blind.checked) localStorage.setItem("rb-card-blind", "1"); else localStorage.removeItem("rb-card-blind"); } catch { /* */ } return f.classList.toggle("blind", f.blind.checked); }
    if (e.target.name === "zoom") { const k = moving(); return k && move(0, 0, (fitted(k).w * 2 ** Number(f.zoom.value)) / rect(k).w); }
    if (e.target.name === "how") {
      how = f.how.value;
      try { localStorage.setItem("rb-card-how", how); } catch { /* */ }
      dirty = dirty || !!was;
      return show();
    }
    if (e.target.name === "frame") { look.id = f.frame.value || null; dirty = true; return framed(); }
    if (/^font/.test(e.target.name)) {
      FONTS = Object.fromEntries(Object.keys(ROLES).map((k) => [k, f[`font-${k}`].value.trim()]).filter(([, x]) => x));
      try { localStorage.setItem("rb-card-fonts", JSON.stringify(FONTS)); } catch { /* */ }
      return show();
    }
    dirty = true;
    if (e.target.name === "rarity") gemSaid();
    if (e.target.name === "type") kinds(true); else if (e.target.name === "rarity") framed(true); else if (e.target.name === "supertype") { fields(); framed(true); }
    if (e.target.name === "makes") byHand.add(e.target.value);
    if (e.target.name === "text" && tongueNow === "en") for (const b of boxes) if (!byHand.has(b.value)) b.checked = said(label(b));
    show();
  });
  f.addEventListener("change", (e) => { if (e.target.name === "tags" || e.target.type === "number") { dirty = true; show(); } }); // the − and + of a number say only "change"
  for (const [k, as] of [["file", "own"], ["art", "art"], ["front", "front"]]) f[k].onchange = () => { const x = f[k].files[0]; f[k].value = ""; if (x) take(x, as); };
  for (const b of d.querySelectorAll("[data-off]")) b.onclick = () => { look[b.dataset.off] = null; dirty = true; show(); };
  $(".reset", d).onclick = () => { const k = moving(); if (k) { look[k] = { ...look[k], at: null }; dirty = true; show(); } };
  $(".download", d).onclick = async () => {
    try { const x = translated(values(), tongueNow), of = how === "own" ? faceOf(tongueNow === "en" ? img || old : pics[tongueNow], x.type) : await painted({ ...x, id: number }, drawnLook()); cut(of).toBlob((b) => save(b, `${x.name || "card"}.png`)); } catch (e) { err(e.message); }
  };
  // the artwork moves with the pointer, the arrow keys and the wheel
  const canvas = $("canvas", d);
  canvas.tabIndex = 0;
  canvas.onpointerdown = (e) => { if (moving() && e.button === 0) { canvas.setPointerCapture(e.pointerId); canvas.dataset.at = `${e.clientX} ${e.clientY}`; e.preventDefault(); canvas.focus({ preventScroll: true }); } };
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId) || !canvas.dataset.at) return;
    const [x, y] = canvas.dataset.at.split(" ").map(Number), k = look.frame.W / canvas.getBoundingClientRect().width;
    canvas.dataset.at = `${e.clientX} ${e.clientY}`;
    move((e.clientX - x) * k, (e.clientY - y) * k);
  };
  canvas.onpointerup = canvas.onpointercancel = () => { delete canvas.dataset.at; };
  canvas.addEventListener("wheel", (e) => { if (moving() && (document.activeElement === canvas || e.ctrlKey)) { e.preventDefault(); move(0, 0, 2 ** (-e.deltaY / 600)); } }, { passive: false });
  canvas.onkeydown = (e) => { const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], n = e.shiftKey ? 40 : 5; if (by && moving()) { e.preventDefault(); move(by[0] * n, by[1] * n); } };
  // Shift and Enter: a new line in the same paragraph
  f.copyright.addEventListener("input", () => {
    const t = f.copyright, at = t.selectionStart;
    if (/\(c\)/i.test(t.value)) { t.value = t.value.replace(/\(c\)/gi, "©"); t.setSelectionRange(at - 2, at - 2); }
  });
  const typed = $(".typing", f), hints = { at: null, sel: -1 };
  // wide letters turn narrow once a Japanese or Chinese word is confirmed, or on leaving the text; not in the middle of one
  const tidy = () => { const t = f.text, a = t.selectionStart, b = t.selectionEnd, v = narrow(t.value); if (v !== t.value) { t.value = v; t.setSelectionRange(a, b); } };
  const hint = (e) => {
    if (e?.isComposing) return;
    const t = f.text, x = t.selectionStart === t.selectionEnd && document.activeElement === t ? typing(t.value.slice(0, t.selectionStart)) : null;
    Object.assign(hints, { at: x, sel: -1 });
    typed.hidden = !x;
    if (x) typed.innerHTML = x.items.map((i, n) => `<li data-n="${n}">${i.show}${i.say ? ` ${esc(i.say)}` : ""}</li>`).join("");
  };
  const take1 = (n) => {
    const t = f.text, { from, items } = hints.at, { put, number } = items[n], end = from + put.length;
    t.setRangeText(put, from, t.selectionStart + (t.value[t.selectionStart] === put.at(-1) ? 1 : 0), "end");
    if (number) t.setSelectionRange(end - 2, end - 1);
    t.dispatchEvent(new Event("input", { bubbles: true }));
  };
  for (const k of ["input", "click", "blur"]) f.text.addEventListener(k, hint);
  f.text.addEventListener("compositionend", () => setTimeout(() => { tidy(); hint(); }));
  f.text.addEventListener("change", tidy);
  typed.onmousedown = (e) => { const li = e.target.closest("li"); if (li) { e.preventDefault(); take1(Number(li.dataset.n)); } }; // mousedown keeps the focus in the text
  // two hyphens become a dash as they're typed
  for (const k of ["text", "flavour", "copyright"]) f[k].addEventListener("input", (e) => {
    const t = e.target, at = t.selectionStart;
    if (!e.isComposing && !/^delete/.test(e.inputType || "") && t.value.slice(at - 2, at) === "--") t.setRangeText("—", at - 2, at, "end");
  }, true);
  f.text.onkeydown = (e) => {
    if (e.isComposing) return; // the keys choose among the words of a Japanese keyboard
    if (hints.at) {
      const n = hints.at.items.length, by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (by) { e.preventDefault(); hints.sel = (hints.sel + by + (hints.sel < 0 && by < 0 ? 1 : 0) + n) % n; typed.querySelectorAll("li").forEach((li, i) => li.classList.toggle("on", i === hints.sel)); return; }
      if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && hints.sel >= 0)) { e.preventDefault(); take1(Math.max(hints.sel, 0)); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hints.at = null; typed.hidden = true; return; }
    }
    const at = f.text.selectionStart, from = f.text.value.lastIndexOf("\n", at - 1) + 1, item = e.key === "Enter" && !e.shiftKey && at === f.text.selectionEnd && /^(?:• *|- +)/.exec(f.text.value.slice(from, at));
    if (item) { // the next item of a list, or its end after an empty one
      e.preventDefault();
      if (/^\n?$/.test(f.text.value.slice(at, at + 1)) && from + item[0].length === at) f.text.setRangeText("", from, at, "end"); else f.text.setRangeText(`\n${item[0]}`, at, at, "end");
      f.text.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); f.text.setRangeText("↵\n", f.text.selectionStart, f.text.selectionEnd, "end"); f.text.dispatchEvent(new Event("input", { bubbles: true })); }
  };
  for (const box of d.querySelectorAll(".syms")) box.onclick = (e) => {
    const b = e.target.closest("[data-sym]"), t = f[box.dataset.into || "text"];
    if (!b) return;
    if (b.dataset.sym === "“”") t.setRangeText(`“${t.value.slice(t.selectionStart, t.selectionEnd)}”`, t.selectionStart, t.selectionEnd, t.selectionStart === t.selectionEnd ? "start" : "end");
    else if (b.dataset.sym === "{}") t.setRangeText(`{${t.value.slice(t.selectionStart, t.selectionEnd).trim() || "unit"}}`, t.selectionStart, t.selectionEnd, "end");
    else t.setRangeText(b.dataset.sym === "•" && t === f.text && /(^|\n)$/.test(t.value.slice(0, t.selectionStart)) ? "• " : b.dataset.sym, t.selectionStart, t.selectionEnd, "end");
    if (/^“”/.test(t.value.slice(t.selectionStart)) && b.dataset.sym === "“”") t.selectionStart = t.selectionEnd = t.selectionStart + 1;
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
    const b = e.target;
    while (reading.size) {
      b.disabled = true;
      const read = await Promise.all(reading);
      b.disabled = false;
      if (!d.open || read.includes(false)) return;
    }
    const x = values(), key = nameKey(x.name);
    if (!x.name || official.has(key)) speak("en");
    if (!x.name) { f.name.focus(); return err("It needs a name"); }
    if (official.has(key) || CUSTOM.all().some((c) => c.id !== id && !c.gone && nameKey(c.name) === key)) { f.name.focus(); return err("There's already a card with that name"); }
    const rival = x.replaces && CUSTOM.all().find((c) => c.id !== id && !c.gone && c.replaces === x.replaces);
    if (rival) { f.replaces.focus(); return err(`${rival.name} already comes instead of ${x.replaces}`); }
    if (x.domains.length > 2 && !(await ask("A legend's deck holds only cards within its domains, two for most. Save it with more?", { yes: "Save" }))) return;
    err("");
    b.disabled = true;
    b.textContent = "Saving…";
    try {
      if (!was) await SYNC.now(); // the next number, after what other devices made
      const at = id || CUSTOM.nextId(), rec = { ...x, drawn: how === "drawn", created: was?.created || new Date().toISOString(), ...(was?.origin ? { origin: was.origin, mark: was.mark } : {}) };
      const battle = (t) => t === "Battlefield";
      if (rec.drawn) {
        for (const k of ["art", "front"]) if (look[k]) { look[k].file ||= await putFile(look[k].blob); rec[k] = { file: look[k].file, at: look[k].at }; }
        Object.assign(rec, { frame: look.id, frameFile: frameOf(look.id)?.file || null, full: !!rec.art && f.full.checked });
      } else if (!img && !old && !was?.pic) throw new Error("Choose a picture first, or have it drawn here");
      const same = was?.pic && battle(was.type) === battle(x.type) && (rec.drawn ? was.drawn && sameFace(rec, was, look.frame) : keeps);
      if (same) Object.assign(rec, was.fonts ? { fonts: was.fonts } : {}, { pic: was.pic, table: was.table || null });
      else {
        if (rec.drawn && !(await fontsOk(fontsAsked(look.frame, look.id, was?.fonts)))) { b.disabled = false; b.textContent = "Save"; return; }
        Object.assign(rec, await kept(rec.drawn ? await painted({ ...x, id: at }, drawnLook()) : faceOf(img || old || (await savedPic()), x.type), x.type));
        if (rec.drawn) rec.fonts = fontsUsed(look.frame);
      }
      // the same in its other languages: drawn anew if something on it changed
      if (x.tr) rec.tr = {};
      for (const [l, t] of Object.entries(x.tr || {})) {
        const before = was?.tr?.[l], texts = (q) => flat([q?.name, q?.text, q?.flavour, q?.tags].map((y) => y || "")), stays = before?.pic && battle(was.type) === battle(x.type) && (rec.drawn ? was.drawn && same && texts(before) === texts(t) : !pics[l]);
        rec.tr[l] = { ...t, ...(stays ? { pic: before.pic, table: before.table || null } : rec.drawn ? await kept(await painted({ ...translated(x, l), id: at }, drawnLook()), x.type) : pics[l] ? await kept(faceOf(pics[l], x.type), x.type) : {}) };
      }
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
  $(".save", d).disabled = !!was?.drawn && !from && !!(was.art || was.front); // until it's there, or it would be saved without its artwork
  keep();
  tongues();
  kinds();
  show();
  if (was?.drawn && !from) Promise.all([loadArt(was.art), loadArt(was.front)]).then(([art, front]) => { look.art ||= art; look.front ||= front; $(".save", d).disabled = false; if (d.open) show(); }).catch((e) => err(`Its artwork can't be loaded now: ${e.message}`));
  if (was?.pic) savedPic().then((x) => { old = x; if (d.open && how === "own") show(); }).catch(() => keeps && err("Its picture can't be loaded now; it stays as it is"));
  if (!was) f.name.focus({ preventScroll: true });
}

$("#new").onclick = () => edit(null);
$("#frames").onclick = framesSheet;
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
