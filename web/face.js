"use strict";
// A card's face: a picture of the whole card, or one drawn from the card's values, its artwork and a frame. A frame is an
// SVG drawn elsewhere (Affinity, Inkscape, Illustrator) whose layers' names say what goes where:
//
//   art          the artwork's window, in any shape, at its place among the other layers (none: under the whole frame)
//   art-front    where a cut-out lies that reaches over the frame; layers above it cover it (none: over all but the slots)
//   a slot: name, subtitle, tagline, type, tags, text, flavour, energy, power, might, artist, copyright, set, icon, rarity
//                the card's value goes here. A sample text in it gives the font, size, colour and place, a shape named
//                "box" the room it has; what else is in it is drawn, and left out with the value (a badge without a cost).
//                After the name: center, right, top, middle, bottom, upper ("name center upper"); pill: runes on their colour,
//                the power's with a ring in the colour of the line around the shape named box.
//                subtitle: what follows the comma in "Jinx, Demolitionist"; a legend has that as its name. tagline: the type and
//                the tags in slanted boxes, on epic cards in a line with diamonds; "tagline boxes" and "tagline diamonds" are
//                always so, and a line named line in it ends with the text. Its first box begins at the shape named box, the text at the sample's; layers above cover it.
//                text-flipped: the text once more, upside down (battlefields). type-icon: the type's symbol.
//                set: the sample ("CUS • 001 • EN") with the card's own set code for its first word and its number for the first
//                digits; a card without them has the frame's code and its number here. artist: the sample with the
//                artist for the word "Artist"; a layer named brush in it stays in front of the text
//                copyright: without one the line goes under the artist's
//   domain       drawn in one colour or greys, it takes the domain's; with two domains one fades into the other. domain 1 and
//                domain 2: each its own
//   bar          the room for an epic card's name bar, a shape from its beginning to as far as it may go: it ends a little after
//                the name, in grains, in the domain's colour or half in each of two. Drawn over the art, under the slots
//   domain-plate the room for a name's plate as on common cards: in the domain's colour with its sign engraved on the right
//                half, dark in grains towards both ends. domain-plate-both: engraved on both halves, as on legends. domain-plate-clear: the
//                right half lets the artwork through, as on rare cards. Layers above it cover it
//   grained-paper  the text's paper as on common cards: white, in grains of the shape's colour towards the bottom and the right
//   keep-free    never drawn: a shape the plate and the tagline's boxes stay out of
//   flavour-band behind the flavour text: it grows upwards with the text, and the rules text gets less room. flavour-band-top: what
//                stands on its upper edge and moves along
//   grain        never drawn: a shape as large as the name's bar, if that is a picture for each domain. Two domains meet in it
//   emblems      a legend's domains, large, one under the other, each on its shaded disc
//   colors       shapes named fury, calm, …: the colours to take. Never drawn
//   fury, calm, …; one-domain, two-domains; champion, signature, token; common, rare, …; full-art, framed      only drawn on such cards
//   stamp        only on epic and showcase cards: the golden seal they have at the bottom left since Legacy
//
// Everything else is drawn as it is. Needs ui.js, custom.js, query.js, cardtext.js and plates.js first.

const BIG = 1030, TALL = 1438; // as the table's other cards; lying (a battlefield) the other way round
const costs = (type) => ["Unit", "Spell", "Gear"].includes(type), hasMight = (type) => type === "Unit" || type === "Gear";

// the domains' colours, measured on the game's cards; the page's own are lighter
const CARD_COLORS = { fury: "#d80618", calm: "#4e8a2a", mind: "#0c6ca2", body: "#e47200", chaos: "#663c90", order: "#ccb400" };
const CARD_DARK = { fury: "#8a0306", calm: "#2a5d24", mind: "#003c66", body: "#ba3c12", chaos: "#3c216f", order: "#9f7215" }; // what they darken to

const canvasOf = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
// Grains as on the game's cards: white dots where chance(x, y) is above a random number, the same ones every time. One is a
// pixel of the card's canvas; x and y are 744ths of its width, as everything about grain was measured on pictures that wide
const GRAIN = 744 / 1030;
function grains(w, h, chance) {
  w = Math.ceil(w); h = Math.ceil(h);
  const c = canvasOf(w, h), g = c.getContext("2d"), data = g.createImageData(w, h);
  for (let y = 0, seed = 7; y < h; y++) for (let x = 0; x < w; x++) {
    seed = (seed + 0x6d2b79f5) | 0;
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    if (((r ^ (r >>> 14)) >>> 0) / 2 ** 32 < chance(x * GRAIN, y * GRAIN)) data.data.fill(255, (y * w + x) * 4, (y * w + x) * 4 + 4);
  }
  g.putImageData(data, 0, 0);
  return c;
}
// a picture's shape in one colour
function filled(c, color) { const q = c.getContext("2d"); q.globalCompositeOperation = "source-in"; q.fillStyle = color; q.fillRect(0, 0, c.width, c.height); return c; }
// how likely the second colour is u grains past the edge: measured on Legacy's; soft: how far it reaches
const edge = (u, soft = 3.6) => { const p = 1 / (1 + Math.exp(-u / soft)); return Math.abs(u) < soft * 12 ? 0.015 + p * 0.97 : p; };
// a picture onto a card's face: filling it if it's about that shape, else whole, on black
function fit(img, w, h) {
  const c = canvasOf(w, h), g = c.getContext("2d"), r = img.width / img.height / (w / h);
  g.fillStyle = "#000";
  g.fillRect(0, 0, w, h);
  const s = Math.min(w / img.width, h / img.height), [iw, ih] = r > 0.9 && r < 1.11 ? [w, h] : [img.width * s, img.height * s];
  g.drawImage(shrunk(img, ih), (w - iw) / 2, (h - ih) / 2, iw, ih);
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

// ---------- type ----------

// How the game's cards are set, in points at their size (63 × 88 mm). A frame's sample text counts more than this, and the
// fonts named in this browser more than both. Fonts are only ever those installed on the computer: the page has none, and
// only the picture leaves it
const PT = ((BIG / 63) * 25.4) / 72, LEAD = 8.5 / 8, PARA = 2 / 8; // measured on Legacy's cards, whose lists are set at 8 pt with no gap // the lines' distance and what a paragraph adds, in font sizes
const STYLES = {
  name: { role: "title", weight: 700, pt: 10 }, subtitle: { role: "title", weight: 600, italic: true, upper: true, pt: 6 },
  energy: { role: "title", weight: 700, pt: 15 }, power: { role: "title", weight: 700, pt: 15 }, might: { role: "title", weight: 700, pt: 15 },
  tagline: { role: "narrow", weight: 700, italic: true, upper: true, pt: 6.5 }, type: { role: "narrow", weight: 700, italic: true, upper: true, pt: 6 }, tags: { role: "narrow", weight: 700, italic: true, upper: true, pt: 6 },
  text: { role: "body", weight: 500, pt: 8 }, flipped: { role: "body", weight: 500, pt: 8 }, flavour: { role: "body", weight: 300, italic: true, pt: 8 },
  artist: { role: "small", weight: 400, pt: 5 }, copyright: { role: "small", weight: 400, pt: 5 }, set: { role: "small", weight: 400, pt: 5 },
};
const KEYWORD = { role: "narrow", weight: 700, italic: true, size: 7 / 8, tall: 0.9 }; // in a banner; of the text's size
// the names they go by: the full version, then trial ones
function families(role, weight) {
  if (role === "title") return weight === 600 ? ["Arpona SemiBold", "FONTSPRING DEMO - Arpona SemiBold", "FSP DEMO - Arpona SemiBold", "Arpona"] : ["Arpona", "FSP DEMO - Arpona", "FONTSPRING DEMO - Arpona"];
  return { body: ["Lorimer No 2", "Lorimer No2", "Lorimer No 2 Trial"], narrow: ["Lorimer No 2 Condensed", "Lorimer No2 Condensed", "Lorimer No 2 Trial Condensed"], small: ["Bell Centennial Std Address", "Bell Centennial Std", "Bell Centennial"] }[role];
}
// Look-alikes for whoever has none of those: free fonts, fitted to the game's (fonts/OFL.txt). family -> its styles
const LIKE = { title: "rb Names", body: "rb Text", narrow: "rb Keywords", small: "rb Small" };
const LIKE_STYLES = { "rb Names": ["700", "600i"], "rb Text": ["500", "500i", "300i"], "rb Keywords": ["700i"], "rb Small": ["400"] };
const ROLES = { title: "Name and numbers", body: "Text", narrow: "Tags and keywords", small: "Artist and set" };
let FONTS = (() => { try { return JSON.parse(localStorage.getItem("rb-card-fonts")) || {}; } catch { return {}; } })(); // role -> name

const GENERIC = /^(system-ui|sans-serif|serif|monospace|cursive|fantasy|ui-\w+|-apple-system|blinkmacsystemfont)$/i;
const fontNames = (list) => (list || "").split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter((x) => x && !GENERIC.test(x));
const quoted = (names) => names.map((n) => (GENERIC.test(n) ? n : `"${n.replace(/["\\]/g, "")}"`)).join(", ");
const once = (fn) => { const known = new Map(); return (...a) => { const k = a.join("\n"); if (!known.has(k)) known.set(k, fn(...a)); return known.get(k); }; };
const loaded = new Set(); // the families loadFonts() brought
const hasFont = (name) => loaded.has(name) || installed(name);
const installed = once((name) => {
  const g = document.createElement("canvas").getContext("2d"), wide = (f) => { g.font = `72px ${f}`; return g.measureText("Hamburgefonstiv 0123 mmmWWWiii").width; };
  return ["monospace", "serif"].some((b) => wide(`${quoted([name])}, ${b}`) !== wide(b));
});
// how a character looks in a font; a demo version has the same logo for every one it lacks, # and @ among them
const look1 = once((name, how, ch) => {
  const g = Object.assign(document.createElement("canvas"), { width: 64, height: 56 }).getContext("2d", { willReadFrequently: true });
  g.font = `${how} 32px ${quoted([name])}`;
  g.fillText(ch, 8, 40);
  return g.getImageData(0, 0, 64, 56).data.join();
});
const demo = once((name, how) => hasFont(name) && look1(name, how, "#") === look1(name, how, "@"));
const dud = (st, ch) => ch.trim() && look1(st.used, st.how, ch) === look1(st.used, st.how, "#");

// a style ready to draw with: {fonts: for a canvas, used: the font there is or null, demo, stand: fonts for what a demo lacks, want}
function fontFor({ role, weight, italic }, sample) {
  const mine = FONTS[role] ? [FONTS[role]] : sample?.length ? sample : null, want = mine || families(role, weight), how = `${italic ? "italic " : ""}${weight}`;
  const there = want.filter(hasFont), full = there.find((n) => !demo(n, how)), used = full || there.at(-1) || (loaded.has(LIKE[role]) ? LIKE[role] : null);
  const stand = quoted([...(loaded.has(LIKE[role]) ? [LIKE[role]] : role === "title" ? families("body").filter(hasFont) : []), "system-ui", "sans-serif"]);
  return { fonts: `${used ? `${quoted([used])}, ` : ""}${stand}`, used, demo: !!there.length && !full, like: !there.length, stand, want, asked: !!mine, how, weight, italic: !!italic };
}
// The language of the card being drawn (lang.js), null for English. Its fonts come before the latin ones, but not for numbers
// and the small print, which every language has as English does
let TONGUE = null;
const tongue = (st, role) => { const f = CARD_LANGS[TONGUE]?.fonts?.[role]; return f ? { ...st, fonts: `${quoted([f[0]])}, ${st.fonts}`, weight: f[1], demo: false } : st; };
function styleOf(k, frame) {
  const d = STYLES[k], s = frame.slots[k], st = s?.style || {};
  const own = { ...fontFor({ role: d.role, weight: st.weight || d.weight, italic: st.italic ?? d.italic }, fontNames(st.family)), color: st.color || "#fff" };
  return d.role === "small" || /^(energy|power|might)$/.test(k) ? own : tongue(own, /^(subtitle|flavour)$/.test(k) ? k : d.role);
}
const typed = (frame) => Object.keys(frame.slots).filter((k) => STYLES[k] && !(["type", "tags"].includes(k) && frame.slots.tagline));
// slot -> the font it's drawn with here; what is drawn in the system's isn't in it
const fontsUsed = (frame) => Object.fromEntries(typed(frame).map((k) => [k, styleOf(k, frame).used]).filter((x) => x[1]));
// Those that should be here and aren't: named by hand or by the frame, or what the card was drawn with before
function fontsMissing(frame, before = {}) {
  return [...new Set(typed(frame).flatMap((k) => { const st = styleOf(k, frame); return !st.like ? [] : st.asked ? [st.want.at(-1)] : before?.[k] && !LIKE_STYLES[before[k]] ? [before[k]] : []; }))];
}

// Loads the look-alikes, and from the server the fonts it keeps for a group of its users, unless they're installed here
let fontsReady;
function loadFonts() {
  const add = async (family, how, url) => {
    const [, weight, italic] = /^(\d+)(i?)$/.exec(how), css = document.createElement("style");
    css.textContent = `@font-face { font-family: ${quoted([family])}; font-weight: ${weight}; font-style: ${italic ? "italic" : "normal"}; src: url("${url}"); }`;
    document.head.append(css);
    if ((await document.fonts.load(`${italic ? "italic " : ""}${weight} 20px ${quoted([family])}`)).length) loaded.add(family);
  };
  const kept = async () => {
    if (!SYNC.state().name || Object.keys(ROLES).every((r) => families(r).some(installed))) return;
    const { fonts } = await SYNC.call("GET", "/fonts");
    await Promise.all(fonts.map((f) => add(f.family, `${f.weight}${f.italic ? "i" : ""}`, `data:font/otf;base64,${f.data}`)));
  };
  const likes = Object.entries(LIKE_STYLES).flatMap(([n, styles]) => styles.map((s) => add(n, s, `fonts/${n.slice(3).toLowerCase()}-${s}.woff2`)));
  return (fontsReady ??= Promise.allSettled([...likes, kept()]));
}

// ---------- pictures and text ----------

// the game's symbols and keyword banners: file -> {img: null while it loads, failed, ready}
const pictures = new Map();
function picture(file, wait = []) {
  if (!pictures.has(file)) {
    const p = { img: null, failed: false }, i = new Image();
    p.ready = new Promise((done) => { i.onload = () => { if (i.naturalWidth) p.img = i; else p.failed = true; done(); }; i.onerror = () => { p.failed = true; done(); }; });
    i.src = file;
    pictures.set(file, p);
  }
  const p = pictures.get(file);
  if (!p.img && !p.failed) wait.push(p.ready);
  return p;
}
const symFile = (s) => { const [kind, what] = s.split("_"); return `icons/${kind === "energy" ? `${what}.svg` : kind === "might" ? "might.webp" : kind === "exhaust" ? "tap.webp" : what === "rainbow" ? "rune.webp" : `rune-${what}.svg`}`; };
const NEW_KW = { united: "#c9346c" }; // keywords there's no picture of yet: their banner's colour
const kwFile = (k) => { const low = k.toLowerCase(), base = low.replace(/ \d+$/, ""); return KW_ICONS[low] ? [KW_ICONS[low], ""] : [KW_ICONS[base], low.slice(base.length + 1)]; };
// A picture halved until it's less than twice as high as it's drawn. Browsers shrink a large one roughly: the thin parts of
// a symbol vanish and artwork turns jagged.
const smaller = new WeakMap(); // picture -> {how often halved: canvas}
function shrunk(img, high) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, times = Math.floor(Math.log2(h / Math.max(high, 1)));
  if (!(times > 0)) return img;
  if (!smaller.has(img)) smaller.set(img, {});
  const all = smaller.get(img);
  if (!all[times]) {
    let from = img;
    for (let i = 1; i <= times; i++) {
      const c = canvasOf(Math.max(1, Math.round(w / 2 ** i)), Math.max(1, Math.round(h / 2 ** i)));
      c.getContext("2d").drawImage(from, 0, 0, c.width, c.height);
      from = c;
    }
    all[times] = from;
  }
  return all[times];
}
// how many of the canvas's pixels n is, as g draws now
const pixels = (g, n) => { const m = g.getTransform(); return n * Math.hypot(m.a, m.b); };
// a symbol to be drawn high; the white ones (energy, might, exhaust) in the text's colour
const inked = new WeakMap(); // a small picture -> {colour: canvas}
function ink(g, img, sym, color, high, always) {
  const s = shrunk(img, pixels(g, high));
  if (!always && (/^rune_/.test(sym) || /^(#fff(fff)?|rgb\(255, 255, 255\))$/i.test(color))) return s;
  if (!inked.has(s)) inked.set(s, {});
  const all = inked.get(s);
  if (!all[color]) {
    const c = canvasOf(s.naturalWidth || s.width, s.naturalHeight || s.height);
    c.getContext("2d").drawImage(s, 0, 0, c.width, c.height);
    all[color] = filled(c, color);
  }
  return all[color];
}
// How high the game's cards have a symbol in the text, for the text's size, how much of its picture is empty on the left and
// right (beside it there's only the text's own space), and how far its middle is below the line's. Measured on 150 cards.
const SYMBOLS = { might: [0.92, 0.125, 0.096, -0.01], exhaust: [0.965, 0.059, 0.046, -0.02], energy: [0.92, 0.026, 0.028, -0.02], rainbow: [0.925, 0.167, 0.14, -0.02],
  fury: [0.834, 0, 0, -0.05], calm: [0.837, 0, 0, -0.03], mind: [0.858, 0, 0, -0.01], body: [0.744, 0, 0, 0.015], chaos: [0.837, 0, 0, -0.02], order: [0.693, 0, 0, 0.035] };
const symbolOf = (s) => SYMBOLS[s.replace(/^rune_|_\d+$/g, "")];
// a domain's or the rainbow rune in one colour, its middle at x, y; high: how high a line of text would be that has it so large
function rune(g, sym, x, y, high, color, wait) {
  const p = picture(symFile(sym), wait).img, h = high * symbolOf(sym)[0];
  if (p) { const w = (h * p.naturalWidth) / p.naturalHeight; g.drawImage(ink(g, p, sym, color, h, true), x - w / 2, y - h / 2, w, h); }
}

const CJK = "\\u2e80-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef", CLOSING = "、。，．：；！？）」』】”’…〜ー々ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ", OPENING = "（「『【“‘"; // what doesn't begin a line, and what doesn't end one
const WORDS = new RegExp(`\\s+|[${CLOSING}]+|[${CJK}]|[^\\s${CJK}]+`, "gu");
const fontOf = (st, px, o = {}) => `${o.note || st.italic ? "italic " : ""}${o.bold ? 700 : st.weight} ${px}px ${st.fonts}`;
// a piece of text: {w, draw(x, y)}. What a demo font lacks is drawn in the stand-in, a number wholly so (o.whole)
function write(g, t, st, px, o = {}) {
  const runs = [];
  for (const ch of st.demo ? t : [t]) {
    const fonts = st.demo && dud(st, ch) ? st.stand : st.fonts;
    if (runs.at(-1)?.fonts === fonts) runs.at(-1).t += ch; else runs.push({ t: ch, fonts });
  }
  if (o.whole && runs.some((r) => r.fonts === st.stand)) runs.splice(0, runs.length, { t, fonts: st.stand });
  for (const r of runs) { r.font = g.font = fontOf({ ...st, fonts: r.fonts }, px, o); r.w = g.measureText(r.t).width; }
  return { w: runs.reduce((a, r) => a + r.w, 0), draw: (x, y, on = g) => { on.fillStyle = o.color || st.color; for (const r of runs) { on.font = r.font; on.fillText(r.t, x, y); x += r.w; } } };
}
const HANGS = 0.18; // how far a banner or an exhaust symbol at the start of a line sticks out, for the text's size
const SLANT = 0.266; // of a box's height: measured on 87 banners
// a slanted box, as the banners are
function slanted(g, x, y, w, h, by, color) { g.fillStyle = color; g.beginPath(); g.moveTo(x + by, y); g.lineTo(x + w, y); g.lineTo(x + w - by, y + h); g.lineTo(x, y + h); g.fill(); }
const isLight = (css) => { const [r, gr, b] = FRAME.numbers(css); return (r * 0.3 + gr * 0.59 + b * 0.11) / 255 > 0.55; };
const bannerColor = once((file) => {
  const i = pictures.get(file).img, c = canvasOf(88, 40), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(i, 0, 0, 88, 40);
  // the colour most of it has besides white: browsers don't agree where a picture without a size of its own lies on the canvas
  const all = g.getImageData(0, 0, 88, 40).data, seen = new Map();
  for (let k = 0; k < all.length; k += 4) if (all[k + 3] > 250 && Math.min(all[k], all[k + 1], all[k + 2]) < 200) { const c = `${all[k]},${all[k + 1]},${all[k + 2]}`; seen.set(c, (seen.get(c) || 0) + 1); }
  const [r, gr, b] = ([...seen].sort((x, y) => y[1] - x[1])[0]?.[0] || "107,111,112").split(",").map(Number);
  return r < 60 ? "#0f735f" : r > 110 && gr > 160 ? "#91b428" : `rgb(${r}, ${gr}, ${b})`; // the green ones are darker on cards than in their pictures
});
// The text in rows no wider than wide: [[{draw(x, y), x, w}]], one that begins a paragraph with .para. A line breaks at
// spaces, between Chinese characters (never before a closing mark), and inside a word only if that is wider than the line.
function layText(g, pieces, px, wide, st, wait) {
  const rows = [[]], big = px * (CARD_LANGS[TONGUE]?.big || 1); // big: for banners and symbols
  // hang: where a list's lines begin; bare: nothing in the row yet but a bullet; open: what comes without a space joins the word
  let x = 0, hang = 0, bare = true, word = [], gap = false, open = false, glue = false;
  const flush = () => {
    if (!word.length) return;
    g.font = fontOf(st, px);
    const w = word.reduce((s, a) => s + a.w, 0), sp = gap && !bare ? g.measureText(" ").width : 0;
    if (!bare && x + sp + w > wide) { rows.push(Object.assign([], { list: hang && rows.at(-1).list })); x = hang; } else x += sp;
    if (x === hang && word[0].out) x -= px * HANGS;
    for (const a of word) { rows.at(-1).push({ ...a, x }); x += a.w; }
    word = []; gap = false; bare = false;
  };
  const add = (a, joins = open) => { if (!joins) flush(); word.push(a); open = true; };
  const image = (file, high, or, o, sym = "rune_", [left, right, down] = [0, 0, -0.04]) => {
    const p = picture(file, wait), w = p.img ? (high * p.img.naturalWidth) / p.img.naturalHeight : high;
    const air = TONGUE && CARD_LANGS[TONGUE].size && sym !== "rune_" ? px * 0.07 : 0; // no spaces beside it in Chinese and Japanese
    return p.failed ? write(g, or, st, px, { ...o, bold: true }) : { w: w - high * (left + right) + air * 2, draw: (ax, y) => { ax += air; if (p.img) g.drawImage(ink(g, p.img, sym, CARD_COLORS[or] || st.color, high, or in CARD_COLORS), ax - high * left, y - high / 2 + px * down, w, high); } };
  };
  // A keyword's banner: the game's picture, or drawn like it, in the colour of its family's ("Assault 4" as Assault's) or
  // grey, with its cost inside and pointed before what it does; the next one of two fits into the point
  const keyword = (p, next, px = big) => {
    const [file, n] = kwFile(p.kw), known = file && picture(file, wait);
    if (file && !n && !p.cost.length && !p.arrow && !p.joined && !fontFor(KEYWORD).used) return image(file, px, p.kw, p);
    const color = known?.img ? bannerColor(file) : NEW_KW[p.kw.toLowerCase()] || "#6b6f70", on = isLight(color) ? "#14180c" : "#ffffff", size = px * KEYWORD.size, by = px * SLANT, tip = px * 0.27;
    // its cost: symbols as large as in the text, only energy smaller
    const t = write(g, (p.say || p.kw).toUpperCase(), { ...tongue(fontFor(KEYWORD), KEYWORD.role), color: on }, size), pad = size * 0.32, from = pad + (p.joined ? tip * 0.8 : 0);
    let end = from + t.w + (p.cost.length ? px * 0.04 : 0);
    const costs = p.cost.map((c) => {
      const q = picture(symFile(c), wait), [size, left, right] = symbolOf(c), high = px * size * (/^energy/.test(c) ? 0.86 : 1), wide = q.img ? (high * q.img.naturalWidth) / q.img.naturalHeight : high, at = end + px * 0.13 - high * left;
      end = at + wide - high * right;
      return { q, c, high, wide, at };
    });
    const w = end + (p.cost.length ? px * 0.1 : 0) + pad * (p.arrow ? 0.7 : 1) + (p.arrow ? tip : 0);
    return { w: p.arrow && next?.joined ? w - tip + px * 0.07 : w, draw: (ax, y) => {
      const a = y - px * 0.54, b = a + px;
      g.fillStyle = color; g.beginPath();
      if (p.joined) { g.moveTo(ax, a); } else g.moveTo(ax + by, a);
      if (p.arrow) { g.lineTo(ax + w - tip, a); g.lineTo(ax + w, a + px / 2); g.lineTo(ax + w - tip, b); } else { g.lineTo(ax + w, a); g.lineTo(ax + w - by, b); }
      g.lineTo(ax, b);
      if (p.joined) g.lineTo(ax + tip, a + px / 2);
      g.fill();
      g.save(); g.translate(ax + from, y - px * 0.02); g.scale(1, KEYWORD.tall); t.draw(0, 0); g.restore();
      for (const { q, c, high, wide, at } of costs) if (q.img) g.drawImage(ink(g, q.img, c, on, high, true), ax + at, y - high / 2 - px * 0.05, wide, high);
    } };
  };
  const symbol = (s, o, px = big) => { const [size, ...rest] = symbolOf(s); return image(symFile(s), px * size, s.replace(/^\w+_/, ""), o, s, rest); };
  const target = (p) => {
    const t = write(g, p.text, { ...st, color: "#101014" }, px, p), pad = px * 0.16;
    return { w: t.w + 2 * pad, draw: (ax, y) => { g.fillStyle = "#c9c9cd"; g.beginPath(); g.roundRect(ax, y - px * 0.53, t.w + 2 * pad, px, px * 0.14); g.fill(); t.draw(ax + pad, y); } };
  };
  const arrow = { w: px * 0.68, draw: (ax, y) => {
    const m = y - px * 0.03, e = ax + px * 0.62;
    g.strokeStyle = st.color; g.lineWidth = px * 0.075; g.lineCap = "round"; g.lineJoin = "round";
    g.beginPath(); g.moveTo(ax + px * 0.05, m); g.lineTo(e, m); g.moveTo(e - px * 0.2, m - px * 0.19); g.lineTo(e, m); g.lineTo(e - px * 0.2, m + px * 0.19); g.stroke();
  } };
  const text = (t, o) => {
    for (const [s] of t.matchAll(WORDS)) {
      if (/^\s/.test(s)) { flush(); gap = true; open = false; continue; }
      const cjk = new RegExp(`^[${CJK}]`, "u").test(s), a = write(g, s, st, px, o);
      if (CLOSING.includes(s[0])) add(a, word.length > 0);
      else if (cjk && glue) add(a, true);
      else if (!cjk && a.w > wide - hang) for (const ch of s) add(write(g, ch, st, px, o), false);
      else add(a, !cjk && open);
      open = !cjk;
      glue = OPENING.includes(s.at(-1));
    }
  };
  pieces.forEach((p, i) => {
    if (p.br) { flush(); rows.push(Object.assign([], p.soft ? {} : { para: true })); x = hang = 0; bare = true; gap = open = false; }
    else if (p.bullet) { // a list's lines are closer, unless there's a gap before its item
      const row = rows.at(-1), dot = write(g, "•", st, px * 0.93);
      row.list = !row.para;
      row.push({ ...dot, x: px * 0.325 - dot.w / 2 });
      x = hang = px;
      bare = true;
    }
    else if (p.go) add(arrow);
    else if (p.target) add(target(p));
    else if (p.sym) add({ ...symbol(p.sym, p), out: p.sym === "exhaust" });
    else if (p.kw) add({ ...keyword(p, pieces[i + 1]), out: true }, p.joined || open);
    else if (pieces[i + 1]?.sym === "might" && /\d\s*$/.test(p.text)) { // "+1" and its might stay together, a space between
      text(p.text.trimEnd(), p);
      g.font = fontOf(st, px);
      add({ w: g.measureText(" ").width, draw() {} }, true);
    }
    else text(p.text, p);
  });
  flush();
  return rows;
}

// ---------- reading a frame ----------

const FRAME = (() => {
  const SLOTS = ["name", "subtitle", "tagline", "type", "tags", "text", "flipped", "flavour", "energy", "power", "might", "artist", "copyright", "set", "icon", "emblems", "typeicon", "rarity"], NUMBERS = ["energy", "power", "might"];
  const OPTIONS = { left: ["align", "left"], center: ["align", "center"], centre: ["align", "center"], right: ["align", "right"], top: ["valign", "top"], middle: ["valign", "middle"], bottom: ["valign", "bottom"], upper: ["upper", true], pill: ["pill", true], boxes: ["line", "boxes"], diamonds: ["line", "diamonds"], diamond: ["line", "diamonds"] };
  const DOMAINS = ["fury", "calm", "mind", "body", "chaos", "order"], KINDS = ["champion", "signature", "token", "one domain", "two domains"], RARITIES = ["common", "uncommon", "rare", "epic", "showcase", "promo"];
  const LEAVES = "path,rect,circle,ellipse,line,polyline,polygon,image,use,text", DEFS = "defs,clipPath,mask,symbol,pattern,marker";

  // a layer's name: Affinity has it in serif:id if it can't be an id, Inkscape in inkscape:label, Illustrator in data-name
  const nameOf = (el) => (el.getAttribute("serif:id") || el.getAttribute("inkscape:label") || el.getAttribute("data-name") || el.id || "")
    .replace(/_x([0-9a-f]{2})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).toLowerCase().replace(/([a-z])(\d+)$/, "$1 $2").replace(/[^a-z0-9]+/g, " ").trim();
  // -> {is: "art" | "front" | "box" | "domain" (n) | "colors" | "slot" (k, options) | "only" (what)}, or null: just drawn
  function meaning(name) {
    const m = name.match(/^domain(?: ([12]))?$/);
    if (m) return { is: "domain", n: Number(m[1]) || 0 };
    const [k, ...more] = name.replace(/( \d+)+$/, "").replace(/^type icon\b/, "typeicon").replace(/^text flipped\b/, "flipped").split(" "), all = [k, ...more].join(" ");
    if (all === "art") return { is: "art" };
    if (all === "art front") return { is: "front" };
    if (/^(box|brush|line|grain|bar)$/.test(all)) return { is: all };
    if (/^domain plate( both| clear)?$/.test(all)) return { is: "plate", how: all.slice(13) };
    if (all === "keep free") return { is: "gap" };
    if (all === "grained paper") return { is: "paper" };
    if (/^flavour band( top)?$/.test(all)) return { is: all.slice(8) };
    if (/^colou?rs$/.test(all)) return { is: "colors" };
    if (all === "full art") return { is: "only", what: "full" };
    if (all === "stamp") return { is: "only", what: "stamp" };
    if (all === "framed" || [...DOMAINS, ...KINDS, ...RARITIES].includes(all)) return { is: "only", what: all };
    if (SLOTS.includes(k) && more.every((x) => Object.hasOwn(OPTIONS, x))) return { is: "slot", k, options: Object.fromEntries(more.map((x) => OPTIONS[x])) };
    return null;
  }

  // nothing that runs or loads from elsewhere: it's put into the page for a moment, to measure it
  function parse(text) {
    const root = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    if (root.localName !== "svg" || root.querySelector("parsererror")) throw new Error("That's not an SVG this page can read");
    root.querySelectorAll("script,foreignObject,iframe,audio,video,animate,set,animateTransform,animateMotion").forEach((x) => x.remove());
    const local = (css) => css.replace(/@import[^;]*;?/gi, "").replace(/url\(\s*(?!["']?(#|data:))[^)]*\)/gi, "none");
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (el.localName === "style") el.textContent = local(el.textContent);
      for (const a of [...el.attributes]) {
        if (/^on/i.test(a.name) || (a.localName === "href" && !/^(#|data:image\/)/.test(a.value.trim()))) el.removeAttribute(a.name);
        else if (/url\(/i.test(a.value)) a.value = local(a.value);
      }
    }
    return root;
  }

  const rgb = (css) => { const m = /^rgba?\(([^)]+)\)/.exec(css || ""); return m ? m[1].split(/[\s,/]+/).filter(Boolean).map(Number) : null; };
  function hsl([r, g, b]) {
    const x = [r / 255, g / 255, b / 255], hi = Math.max(...x), lo = Math.min(...x), d = hi - lo, l = (hi + lo) / 2;
    const h = !d ? 0 : hi === x[0] ? ((x[1] - x[2]) / d + 6) % 6 : hi === x[1] ? (x[2] - x[0]) / d + 2 : (x[0] - x[1]) / d + 4;
    return [h * 60, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
  }

  function read(text) {
    const root = parse(text), notes = [];
    const vb = (root.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || !(vb[2] > 0 && vb[3] > 0)) {
      const [w, h] = ["width", "height"].map((k) => parseFloat(root.getAttribute(k)));
      if (!(w > 0 && h > 0)) throw new Error("That SVG doesn't say how large it is");
      vb.splice(0, 9, 0, 0, w, h);
      root.setAttribute("viewBox", vb.join(" "));
    }
    const land = vb[2] > vb[3], W = land ? TALL : BIG, H = land ? BIG : TALL, off = vb[2] / vb[3] / (W / H);
    if (off < 0.98 || off > 1.02) notes.push("It isn't shaped like a card (63 × 88 mm), so its edges are cut");
    root.setAttribute("width", W); root.setAttribute("height", H);
    root.setAttribute("preserveAspectRatio", "xMidYMid slice");

    const host = document.createElement("div");
    host.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;visibility:hidden;pointer-events:none;overflow:hidden`;
    host.setAttribute("aria-hidden", "true");
    document.body.append(host);
    try {
      host.attachShadow({ mode: "open" }).append(document.importNode(root, true));
      const svg = host.shadowRoot.firstElementChild, zero = host.getBoundingClientRect();
      const at = (el, x, y) => { const p = new DOMPoint(x, y).matrixTransform(el.getScreenCTM()); return [p.x - zero.x, p.y - zero.y]; };
      const place = (el) => {
        const b = el.getBBox(), ps = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => at(el, x, y));
        const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
        return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
      };
      const drawn = (el) => !el.closest(DEFS) && getComputedStyle(el).display !== "none";
      const leaves = (el) => (el.matches(LEAVES) ? [el] : [...el.querySelectorAll(LEAVES)]).filter(drawn);
      const hide = (el) => el.setAttribute("data-rb-off", "");

      const layers = [...svg.querySelectorAll("*")].filter((el) => !el.closest(DEFS)).map((el) => ({ el, m: meaning(nameOf(el)) })).filter((x) => x.m);
      const first = (is) => layers.find((x) => x.m.is === is)?.el || null;
      const frame = { land, W, H, slots: {}, colors: {}, tints: [], split: false, art: null, notes, found: [], cache: new Map() };

      // the colours to take; the names inside mean nothing else
      const palette = first("colors");
      if (palette) {
        for (const { el, m } of layers) if (palette !== el && palette.contains(el) && m.is === "only" && DOMAINS.includes(m.what)) { const c = leaves(el).map((x) => getComputedStyle(x).fill).find(rgb); if (c) frame.colors[m.what] = c; }
        hide(palette);
      }
      const named = layers.filter((x) => !palette?.contains(x.el));
      const bar = first("bar");
      if (bar) { frame.bar = place(bar); hide(bar); }
      const plate = layers.find((x) => x.m.is === "plate");
      if (plate) { frame.plate = { ...place(plate.el), how: plate.m.how }; hide(plate.el); }
      frame.papers = layers.filter((x) => x.m.is === "paper").map(({ el }) => ({ ...place(el), color: getComputedStyle(el).fill, only: layers.filter((y) => y.m.is === "only" && y.el.contains(el)).map((y) => y.m.what) }));
      for (const { el, m } of layers) if (m.is === "paper") hide(el);
      for (const { el, m } of layers) if (/^band/.test(m.is)) {
        const own = m.is === "band", b = el.getBBox(), host = own ? el : el.parentNode, unit = at(host, 0, 1)[1] - at(host, 0, 0)[1];
        frame.band ||= own;
        for (const [k, x] of [["band", m.is], ["unit", unit], ["high", b.height], ["low", b.y + b.height]]) el.setAttribute(`data-rb-${k}`, x);
      }

      const art = first("art"), front = first("front");
      if (art) { frame.art = place(art); art.setAttribute("data-rb-art", ""); hide(art); } else notes.push("No layer named art: the artwork lies under the whole frame");
      if (front) hide(front);

      for (const { el, m } of named.filter((x) => x.m.is === "slot")) {
        if (frame.slots[m.k]) { notes.push(`Two layers named ${m.k}: the first counts`); continue; }
        const number = NUMBERS.includes(m.k), all = leaves(el), texts = all.filter((x) => x.localName === "text"), box = layers.find((x) => x.m.is === "box" && el.contains(x.el))?.el;
        const brush = layers.filter((x) => /^(brush|line)$/.test(x.m.is) && el.contains(x.el)).map((x) => x.el), rest = all.filter((x) => !texts.includes(x) && !box?.contains(x) && !brush.some((b) => b.contains(x)));
        const own = named.some((x) => x.m.is === "only" && el !== x.el && el.contains(x.el)); // its own drawings of each rarity or domain
        const only = !own && !box && rest.length === 1 && !number && !/^(image|use)$/.test(rest[0].localName) ? rest[0] : null; // just the place
        const slot = { box: null, base: null, mid: null, px: null, lead: m.k === "flavour" ? 1 : LEAD, style: {}, align: number ? "center" : "left", valign: "top", upper: !!STYLES[m.k]?.upper, own, ...m.options };
        const lines = texts.map(place), sample = texts[0];
        if (sample) {
          const say = [...sample.querySelectorAll("*")].find((x) => x.textContent.trim() && !x.children.length) || sample, st = getComputedStyle(say), q = sample.getScreenCTM();
          Object.assign(slot, { px: parseFloat(st.fontSize) * Math.hypot(q.b, q.d), sample: sample.textContent.trim().replace(/\s+/g, " ") });
          if (/^(name|subtitle|tagline|type|tags)$/.test(m.k)) slot.upper = !!m.options.upper || (/\p{L}{2}/u.test(slot.sample) && slot.sample === slot.sample.toUpperCase());
          Object.assign(slot.style, { family: st.fontFamily, color: rgb(st.fill) ? st.fill : "#fff", weight: Number(st.fontWeight) || 400, italic: st.fontStyle !== "normal" });
          if (sample.getNumberOfChars()) { const p = sample.getStartPositionOfChar(0); slot.base = at(sample, p.x, p.y)[1]; }
          const l = Math.min(...lines.map((b) => b.x)), t = Math.min(...lines.map((b) => b.y)), r = Math.max(...lines.map((b) => b.x + b.w)), b = Math.max(...lines.map((x) => x.y + x.h));
          slot.mid = (l + r) / 2;
          slot.from = l;
          const edge = Math.min(l, W * 0.06), half = Math.min(slot.mid, W - slot.mid) - edge;
          slot.box = number ? { x: slot.mid - slot.px, y: t, w: slot.px * 2, h: b - t } : slot.align === "center" ? { x: slot.mid - half, y: t, w: 2 * half, h: b - t } : slot.align === "right" ? { x: edge, y: t, w: r - edge, h: b - t } : { x: l, y: t, w: W - l - edge, h: b - t };
          if (/^(text|flipped)$/.test(m.k) && !box && !only) notes.push("The text has no shape named box: it only gets the room of the sample");
        }
        const room = box || only || (rest.length && number ? el : null);
        slot.boxed = !!room;
        if (box) { const line = getComputedStyle(box).stroke; if (line && line !== "none") slot.ring = line; }
        if (box?.dataset.metal) slot.metal = box.dataset.metal.split(" ").map((x) => x.split(":")); // the pill's own ring by rarity; its stroke is the rim around it then
        if (room && !m.options.valign && /^(text|flipped)$/.test(m.k)) slot.valign = "middle";
        if (room) { const t = texts.map((x) => [x, x.getAttribute("display")]); texts.forEach((x) => x.setAttribute("display", "none")); slot.box = place(room); t.forEach(([x, d]) => (d === null ? x.removeAttribute("display") : x.setAttribute("display", d))); }
        else if (!slot.box) slot.box = place(el);
        if (!box && !only && !sample && !number && !own && all.length) notes.push(`${m.k}: no sample text and no shape named box in it (was the text exported as curves?)`);
        [...texts, box, only].filter(Boolean).forEach(hide);
        el.setAttribute("data-rb-slot", m.k);
        frame.slots[m.k] = slot;
      }
      for (const { el, m } of named) if (m.is === "only") el.setAttribute("data-rb-only", m.what);

      // in one colour or greys: shades keep their distance to the lightest (the lightest coloured one, if there are any)
      let n = 0;
      for (const i of [0, 1, 2]) {
        const spots = [];
        for (const { el, m } of named) if (m.is === "domain" && m.n === i) for (const x of leaves(el)) {
          if (/^(image|use)$/.test(x.localName)) { x.setAttribute("data-rb-n", ++n); spots.push({ n, picture: true, which: i }); continue; }
          const st = getComputedStyle(x);
          for (const prop of ["fill", "stroke"]) {
            const v = st[prop], id = /^url\(["']?#([^"')]+)/.exec(v)?.[1], c = rgb(v);
            if (!id && !c) continue;
            let stops = null;
            if (id) for (let g = svg.querySelector(`[id="${CSS.escape(id)}"]`), hops = 0; g && !stops && hops < 5; hops++) {
              const list = [...g.children].filter((y) => y.localName === "stop");
              if (list.length) stops = list.map((y) => { const cs = getComputedStyle(y); return { offset: y.getAttribute("offset") || "0", c: rgb(cs.stopColor) || [0, 0, 0], a: Number(cs.stopOpacity) }; });
              const ref = (g.getAttribute("href") || g.getAttribute("xlink:href") || "").slice(1);
              g = ref ? svg.querySelector(`[id="${CSS.escape(ref)}"]`) : null;
            }
            if (id && !stops) continue;
            x.setAttribute("data-rb-n", ++n);
            spots.push({ n, prop, c, id, stops, which: i });
          }
        }
        const shades = spots.filter((s) => !s.picture).flatMap((s) => (s.stops ? s.stops.map((y) => y.c) : [s.c])).map(hsl), coloured = shades.filter((x) => x[1] > 0.15), top = Math.max(0, ...(coloured.length ? coloured : shades).map((x) => x[2]));
        for (const s of spots) frame.tints.push({ ...s, top, greys: !!coloured.length });
        if (i && spots.length) frame.split = true;
      }

      // which part of the stack each shape is in: under the art (0), over it (1), over the cut-out (2) but under the name's plate ("low"), over the tagline (3)
      const after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      const tags = svg.querySelector('[data-rb-slot="tagline"]'), own = layers.filter((x) => /^(brush|line|grain|gap)$/.test(x.m.is));
      frame.brush = own.some((x) => x.m.is === "brush");
      frame.line = own.some((x) => x.m.is === "line");
      frame.gap = own.some((x) => x.m.is === "gap");
      const grain = own.find((x) => x.m.is === "grain");
      frame.grain = grain ? place(grain.el) : null;
      frame.fades = {}; // part -> the room its domain layers take
      for (const x of leaves(svg)) {
        const p = art && after(x, art) ? 0 : front && after(x, front) ? 1 : plate && after(x, plate.el) ? (front ? "low" : 1) : front || plate || x.closest("[data-rb-slot]") ? 2 : 1;
        x.setAttribute("data-rb-part", own.find((b) => b.el.contains(x))?.m.is || (p === 2 && tags && !tags.contains(x) && after(tags, x) ? 3 : p));
      }
      for (const { el, m } of named) if (m.is === "domain") for (const x of leaves(el)) {
        const q = place(x), k = x.getAttribute("data-rb-part"), f = frame.fades[k] || q, l = Math.min(f.x, q.x), t = Math.min(f.y, q.y);
        frame.fades[k] = { x: l, y: t, w: Math.max(f.x + f.w, q.x + q.w) - l, h: Math.max(f.y + f.h, q.y + q.h) - t };
      }

      frame.root = document.importNode(svg, true);
      frame.found = [...new Set(layers.map(({ m }) => (m.is === "slot" ? { typeicon: "type-icon", flipped: "text-flipped" }[m.k] || m.k : m.is === "front" ? "art-front" : m.is === "only" ? m.what : m.is)))].filter((x) => x !== "box");
      frame.missing = ["art", "name", "text"].filter((k) => !frame.found.includes(k));
      if (!frame.slots.name) notes.push("No layer named name");
      if (!frame.slots.text) notes.push("No layer named text");
      return frame;
    } finally { host.remove(); }
  }

  // ---------- its pictures ----------

  const colorOf = (frame, domain) => frame.colors[domain] || CARD_COLORS[domain] || "#8a8a94";
  const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const numbers = (css) => { probe.clearRect(0, 0, 1, 1); probe.fillStyle = css; probe.fillRect(0, 0, 1, 1); return [...probe.getImageData(0, 0, 1, 1).data]; };
  function shade(c, to, { top, greys }) {
    const [, s, l] = hsl(c), a = c[3] ?? 1;
    if (greys && s <= 0.15) return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    const [h2, s2, l2] = hsl(to);
    return `hsla(${h2.toFixed(1)},${(s2 * 100).toFixed(1)}%,${(l2 * (top ? l / top : 1) * 100).toFixed(1)}%,${a})`;
  }
  // the frame's SVG with only what a card like this shows of a part; null if that's nothing. part "art": the window, filled
  function svgOf(frame, part, shows, domains) {
    const svg = frame.root.cloneNode(true);
    if (part === "art") {
      const art = svg.querySelector("[data-rb-art]"), keep = new Set([art, ...art.querySelectorAll("*")]);
      for (const x of svg.querySelectorAll(LEAVES)) if (!keep.has(x) && !x.closest(DEFS)) x.remove(); else if (keep.has(x)) { x.style.fill = "#000"; x.style.fillOpacity = 1; x.style.stroke = "none"; x.style.opacity = 1; }
      art.style.opacity = 1;
    } else {
      for (const x of svg.querySelectorAll("[data-rb-off]")) x.remove();
      for (const x of svg.querySelectorAll("[data-rb-only], [data-rb-slot]")) if ((x.dataset.rbOnly && !shows.has(x.dataset.rbOnly)) || (x.dataset.rbSlot && !shows.has(`+${x.dataset.rbSlot}`))) x.remove();
      for (const x of svg.querySelectorAll("[data-rb-part]")) if (x.dataset.rbPart !== String(part)) x.remove();
      if (!svg.querySelector("[data-rb-part]")) return null;
      const grown = Number([...shows].find((x) => x.startsWith("grown "))?.slice(6)) || 0; // the flavour text's band, higher by so much
      if (grown) for (const x of svg.querySelectorAll("[data-rb-band]")) {
        const { rbBand, rbUnit, rbHigh, rbLow } = x.dataset, by = grown / rbUnit, was = x.getAttribute("transform") || "";
        const lean = (x.dataset.lean || "0:0").split(" ").map((p) => p.split(":").map(Number)), next = lean.findIndex((p) => p[0] >= by), [h1, x1] = lean.at(next), [h0, x0] = next > 0 ? lean[next - 1] : [0, 0]; // sideways by how high it is, along a curved border
        const to = next < 0 || h1 === h0 ? x1 : x0 + ((x1 - x0) * (by - h0)) / (h1 - h0);
        x.setAttribute("transform", rbBand === "band" ? `${was} translate(0 ${rbLow}) scale(1 ${1 + by / rbHigh}) translate(0 ${-rbLow})` : `translate(${to} ${-by}) ${was}`);
      }
      for (const t of frame.tints) {
        const x = svg.querySelector(`[data-rb-n="${t.n}"]`);
        if (!x) continue;
        const to = numbers(colorOf(frame, domains[t.which === 2 ? domains.length - 1 : 0]));
        if (t.picture) { // as bright as it is, in that colour
          const NS = "http://www.w3.org/2000/svg", f = document.createElementNS(NS, "filter"), m = document.createElementNS(NS, "feColorMatrix"), g = document.createElementNS(NS, "g");
          f.id = `rb-${t.n}`; f.setAttribute("color-interpolation-filters", "sRGB");
          m.setAttribute("values", `${to.slice(0, 3).map((v) => [0.2126, 0.7152, 0.0722, 0, 0].map((k) => ((k * v) / 255).toFixed(4)).join(" ")).join(" ")} 0 0 0 1 0`);
          f.append(m); x.replaceWith(g); g.append(f, x); g.setAttribute("filter", `url(#rb-${t.n})`);
          continue;
        }
        if (!t.stops) { x.style[t.prop] = shade(t.c, to, t); continue; }
        const from = svg.querySelector(`[id="${CSS.escape(t.id)}"]`), g = from.cloneNode(false), id = `rb-${t.n}-${t.prop}`;
        g.id = id;
        for (const s of t.stops) { const y = document.createElementNS("http://www.w3.org/2000/svg", "stop"); y.setAttribute("offset", s.offset); y.style.stopColor = shade(s.c, to, t); y.style.stopOpacity = s.a; g.append(y); }
        // what it doesn't say itself comes from the one it names, which has its own stops: ours are here already
        from.after(g);
        x.style[t.prop] = `url(#${id})`;
      }
    }
    return new XMLSerializer().serializeToString(svg);
  }
  async function raster(frame, svg, k) {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const i = new Image();
      await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error("the browser can't draw that frame")); i.src = url; });
      const c = canvasOf(frame.W * k, frame.H * k);
      c.getContext("2d").drawImage(i, 0, 0, c.width, c.height);
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  // Two pictures, the first turning into the second from left to right about the middle of at, the domain layer's place:
  // in grains across a bar as on the game's cards, smoothly across something taller
  function blend(a, b, at, k) {
    const w = a.width, h = a.height, second = canvasOf(w, h), m = second.getContext("2d"), mid = at.x + at.w * 0.478;
    if (at.h < h / 4) {
      const u = GRAIN / k, c = grains(w / k, h / k, (x, y) => edge(x - mid * u + (y - (at.y + at.h / 2) * u) * 0.2, 7)); // as on legends
      m.imageSmoothingEnabled = false;
      m.drawImage(c, 0, 0, c.width * k, c.height * k);
    } else {
      const l = m.createLinearGradient(at.x + at.w * 0.32, 0, at.x + at.w * 0.68, 0);
      l.addColorStop(0, "#fff0"); l.addColorStop(1, "#fff");
      m.fillStyle = l; m.fillRect(0, 0, w, h);
    }
    return joined(a, b, second);
  }
  // b where second is drawn, else a
  function joined(a, b, second) {
    const out = canvasOf(a.width, a.height), o = out.getContext("2d");
    for (const [c, how] of [[a, "destination-out"], [b, "destination-in"]]) {
      const p = canvasOf(a.width, a.height), g = p.getContext("2d");
      g.drawImage(c, 0, 0);
      g.globalCompositeOperation = how;
      g.drawImage(second, 0, 0);
      o.globalCompositeOperation = "lighter";
      o.drawImage(p, 0, 0);
    }
    return out;
  }
  // k: so many times as large
  // a part of the frame for such a card as a canvas, or null: nothing to draw, or not there yet (then wait has its promise)
  function part(frame, which, shows, domains, wait, k = 1) {
    const key = JSON.stringify([k, which, which === "art" ? 0 : [...shows].sort(), which === "art" ? 0 : domains]);
    let e = frame.cache.get(key);
    if (!e) {
      if (frame.cache.size > 40) frame.cache.clear();
      frame.cache.set(key, (e = { c: null }));
      const one = (d) => { const s = svgOf(frame, which, new Set([...shows, ...d.slice(0, 1)]), d); return s ? raster(frame, s, k) : null; };
      const two = which !== "art" && domains.length > 1 && !frame.split;
      e.ready = (two ? Promise.all([one([domains[0]]), one([domains.at(-1)])]).then(([a, b]) => {
        if (!a && !b) return null;
        const q = frame.grain || frame.fades[which] || { x: 0, y: 0, w: frame.W, h: frame.H }, none = () => canvasOf(frame.W * k, frame.H * k);
        return blend(a || none(), b || none(), { x: q.x * k, y: q.y * k, w: q.w * k, h: q.h * k }, k);
      }) : Promise.resolve(one(domains)))
        .then((c) => { e.c = c; e.done = true; }, () => { e.done = true; });
    }
    if (!e.done) wait.push(e.ready);
    return e.c;
  }
  return { read, part, nameOf, meaning, colorOf, numbers, SLOTS, DOMAINS };
})();

// ---------- rb's own frame ----------
// Plain, and an example to start from: every kind of layer is in it.

function plainFrame(land) {
  const [w, h] = land ? [TALL, BIG] : [BIG, TALL], bar = land ? 560 : 802, x = 36, wide = w - 72, in_ = 118, flavour = land ? [880, 70] : [1231, 98], n = (v) => Number(v.toFixed(1));
  const box = (i, a, b, c, d) => `<rect id="box-${i}" x="${a}" y="${b}" width="${c}" height="${d}" fill="#808080"/>`;
  const say = (k, a, b, t, more = "") => { const st = STYLES[k]; return `<text x="${a}" y="${n(b)}" font-family="sans-serif" font-size="${n(st.pt * PT)}" font-weight="${st.weight}"${st.italic ? ' font-style="italic"' : ""} fill="#ffffff"${more}>${t}</text>`; };
  const seal = (a, b, r) => `M${Array.from({ length: 48 }, (_, i) => { const t = (i * Math.PI) / 24, q = r * (1 + 0.07 * Math.sin(6 * t)); return `${n(a + q * Math.cos(t))} ${n(b + q * Math.sin(t))}`; }).join("L")}Z`;
  const badge = (id, cx, ring, t) => `  <g id="${id}"><circle cx="${cx}" cy="127" r="64" fill="#12121a"/><circle cx="${cx}" cy="127" r="64" fill="none" stroke="${ring}" stroke-width="7"/>${say(id, cx, 156, t, ' text-anchor="middle"')}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <defs><linearGradient id="shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#606060"/></linearGradient></defs>
  <g id="colors">${Object.entries(CARD_COLORS).map(([d, c], i) => `<rect id="${d}" x="${i * 20}" y="0" width="16" height="16" fill="${c}"/>`).join("")}</g>
  <rect id="back" width="${w}" height="${h}" fill="#101017"/>
  <g id="domain"><rect width="${w}" height="${h}" fill="url(#shine)" opacity="0.6"/></g>
  <rect id="art" x="${x}" y="36" width="${wide}" height="${bar + 100 - 36}" rx="28" fill="#2a2a38"/>
  <rect id="panel" x="${x}" y="${bar + 60}" width="${wide}" height="${h - 66 - bar - 60}" rx="28" fill="#12121a" opacity="0.93"/>
  <rect id="art-front" x="${w / 2 - 20}" y="${bar - 140}" width="40" height="40" fill="#ff00ff"/>
  <g id="domain"><rect x="${x}" y="${bar}" width="${wide}" height="116" fill="#ffffff"/></g>
  <g id="tagline">${box(1, 68, bar - 57, w - 130, 46)}${say("tagline", in_, bar - 21, "UNIT")}</g>
  <g id="type-icon"><rect x="34" y="${bar - 84}" width="70" height="97" rx="35" fill="#12121a"/><rect x="40" y="${bar - 78}" width="58" height="85" rx="29" fill="none" stroke="#ffffff" stroke-width="4"/>${box(11, 49, bar - 56, 40, 40)}</g>
  <g id="name">${box(2, in_, bar + 10, w - 2 * in_, 52)}${say("name", in_, bar + 57, "Name")}</g>
  <g id="subtitle">${box(3, in_, bar + 66, w - 2 * in_, 40)}${say("subtitle", in_, bar + 96, "SUBTITLE")}</g>
  <g id="text">${box(4, in_, bar + 142, w - in_ - 90, flavour[0] - bar - 160)}${say("text", in_, bar + 184, "Text")}</g>
  <g id="flavour-middle"><rect id="flavour-band" x="${x + 50}" y="${flavour[0]}" width="${wide - 100}" height="${flavour[1]}" fill="#ffffff" fill-opacity="0.08"/>${box(5, in_, flavour[0] + 8, w - in_ - 90, flavour[1] - 12)}${say("flavour", in_, flavour[0] + 50, "Flavour text")}</g>
  <g id="set">${box(6, 54, h - 60, w / 2 - 90, 34)}${say("set", 54, h - 34, "CUS • 001")}</g>
  <g id="artist-right">${box(7, w / 2 + 40, h - 60, w / 2 - 190, 34)}${say("artist", w - 260, h - 34, "Artist")}</g>
  <g id="icon-right-pill">${box(8, w - 140, h - 58, 88, 40)}</g>
  <g id="stamp"><path d="${seal(62, h - 92, 21)}" fill="#e9b83c"/><path d="${seal(62, h - 92, 15)}" fill="#ffe9a0" fill-opacity="0.75"/></g>
  <g id="rarity-center">${box(9, w / 2 - 20, h - 58, 40, 40)}</g>
${badge("energy", 122, "#ffffff", "3")}
  <g id="power-pill">${box(10, 88, 202, 68, 420)}</g>
${badge("might", w - 122, "#e6c229", "4")}
</svg>
`;
}
const KNOWN_TYPES = /^(Unit|Spell|Gear|Legend|Battlefield|Rune)$/;
const plain = {};
// The frames rb has, in frames/, as records like those of your own: one for every type and rarity but runes, and for tokens. The last is the
// start of the file's SHA-1, so a changed one is loaded anew and its cards can be drawn again (test/face.test.mjs checks it).
const RB_FRAMES = [
  ["unit", "Unit", "Unit", ["Common", "Uncommon", "Promo"], "12cc705d"],
  ["unit-rare", "Unit, rare", "Unit", ["Rare"], "5d802c98"],
  ["unit-epic", "Unit, epic", "Unit", ["Epic", "Showcase"], "426fc510"],
  ["spell", "Spell", "Spell", ["Common", "Uncommon", "Promo"], "6f371af7"],
  ["spell-rare", "Spell, rare", "Spell", ["Rare"], "ce14fa3b"],
  ["spell-epic", "Spell, epic", "Spell", ["Epic", "Showcase"], "8f27dc1b"],
  ["gear", "Gear", "Gear", ["Common", "Uncommon", "Promo"], "b463214f"],
  ["gear-rare", "Gear, rare", "Gear", ["Rare"], "c6ffd05f"],
  ["gear-epic", "Gear, epic", "Gear", ["Epic", "Showcase"], "3cb367ba"],
  ["unit-token", "Unit, token", "Unit", [], "f0d03732"],
  ["gear-token", "Gear, token", "Gear", [], "248ee1a9"],
  ["legend", "Legend", "Legend", [], "cb7cc547"],
  ["battlefield", "Battlefield", "Battlefield", [], "2b6ce50a"],
].map(([id, name, type, rarities, sum]) => ({ id: `rb/${id}`, name, types: [type], rarities, file: `frames/${id}.svg?${sum}`, rb: true, token: id.endsWith("-token") }));
const ownFrame = (land) => (plain[land] ??= FRAME.read(plainFrame(land)));

// ---------- drawing ----------

// quotes and apostrophes as they're printed
const curly = (t) => String(t || "").replace(/(^|[\s(\[“])"/g, "$1“").replace(/"/g, "”").replace(/(^|[\s(\[“])'(?=\S(?:[^']|'(?=\p{L}))*'(?!\p{L}))/gu, "$1‘").replace(/'/g, "’");
// flavour text: its lines are lines, not paragraphs, and "- Jinx" names who said it, it's no list
const flavourPieces = (t) => textPieces((t || "").replace(/(^|\n|["”’'] ?)[-–]{1,2} ?(?=\p{L})/gu, "$1—"), false).map((p) => (p.br ? { ...p, soft: true } : p));
const faceText = (v, flavour, rules) => [...rules, ...(flavour && v.flavour ? [...(v.text ? [{ br: true }] : []), ...flavourPieces(v.flavour).map((p) => ({ ...p, note: true }))] : [])];
const cover = (img, a) => { const k = Math.max(a.w / img.width, a.h / img.height), w = img.width * k, h = img.height * k; return { x: a.x + (a.w - w) / 2, y: a.y + (a.h - h) / 2, w, h }; };
const whole = (W, H) => ({ x: 0, y: 0, w: W, h: H });
// Where a picture lies on the card. at: {x, y: its middle, w: its width, in card widths and heights}, or null: as it fits
// best, the art over its window (the whole card when full), a cut-out with the art it was cut from, else in the card
function picAt(img, at, frame, full) {
  if (at) { const w = at.w * frame.W, h = (w * img.height) / img.width; return { x: at.x * frame.W - w / 2, y: at.y * frame.H - h / 2, w, h }; }
  return cover(img, full || !frame.art ? whole(frame.W, frame.H) : frame.art);
}
const placed = (r, frame) => ({ x: (r.x + r.w / 2) / frame.W, y: (r.y + r.h / 2) / frame.H, w: r.w / frame.W });
function frontAt(look) {
  const { frame, art, front, full } = look;
  if (front.at || (art && Math.abs(art.img.width / art.img.height / (front.img.width / front.img.height) - 1) < 0.01)) return picAt(front.img, front.at || art.at, frame, full);
  const k = Math.min(frame.W / front.img.width, frame.H / front.img.height), w = front.img.width * k, h = front.img.height * k;
  return { x: (frame.W - w) / 2, y: (frame.H - h) / 2, w, h };
}

// the line with the set: code and no as the card has them ("RUM", "10/18"), else the sample's code and the number n
function setLine(sample, { code, no }, n) {
  const own = no ? /\d+(\s*\/\s*\d+)?/ : /\d+/, line = /\d/.test(sample || "") ? sample : "CUS • 001", word = /\p{L}{2,}/u;
  const said = line.replace(own, (m) => (no ? "\u0001" : n.padStart(m.length, "0"))), all = !code ? said : word.test(said) ? said.replace(word, () => code) : `${code} • ${said}`;
  return all.replace("\u0001", () => no);
}
// The card v as a canvas. look: {frame, art: {img, at}, front: {img, at}, full: the art goes past its window,
// scale: so many times as large}. What isn't
// loaded yet is left out, and its promise put in wait
const stepOf = (row, s, px) => px * ((CARD_LANGS[TONGUE]?.lead || (row.list ? 1 : s.lead)) + (row.para ? PARA : 0)); // how much further down a row is
const sizeOf = (k, s) => (s.px || STYLES[k].pt * PT) * (CARD_LANGS[TONGUE]?.size || 1); // of the texts
// a rules text in pieces, its reminders added if the card explains its keywords, its keywords as the language has them
const rulesPieces = (v) => textPieces(curly(v.remind ? explain(v.text, { lang: v.lang || "en", domains: v.domains }) : v.text)).map((p) => (p.kw && v.lang ? { ...p, kw: englishKw(p.kw).filter(Boolean).join(" "), say: kwIn(p.kw, v.lang) } : p));
function paint(v, look, wait = []) {
  TONGUE = v.lang && v.lang !== "en" ? v.lang : null;
  const cut = /[,，、]\s*/, legend = v.type === "Legend" && cut.test(v.name || ""), who = v.champion || (legend ? v.name.split(cut)[0] : null), rules = rulesPieces(v);
  if (TONGUE) { const p = langReady(TONGUE, [v.name, v.text, v.flavour, ...(v.tags || []), who, typeIn([v.supertype, v.type].filter(Boolean).join(" "), TONGUE), ...rules.map((x) => x.say || x.text)].join("")); if (p) wait.push(p); }
  // the champion is a tag of a legend, a champion and a signature
  if (who && (v.type === "Legend" || ["Champion", "Signature"].includes(v.supertype)) && !(v.tags || []).some((t) => t.toLowerCase() === who.toLowerCase())) v = { ...v, tags: [who, ...(v.tags || [])] };
  v = { ...v, name: curly(legend ? v.name.replace(/^.*?[,，、]\s*/, "") : v.name), text: curly(v.text), flavour: curly(v.flavour), tags: (v.tags || []).map(curly) };
  const { frame, art, front, full } = look, { W, H } = frame, slots = { ...frame.slots }, k = look.scale || 1, c = canvasOf(W * k, H * k), g = c.getContext("2d"), piece = (which) => FRAME.part(frame, which, shows, domains, wait, k);
  g.scale(k, k);
  const [name, subtitle] = slots.subtitle ? (v.name || "Name").split(TONGUE ? /[,，、]\s*(.*)/s : /, (.*)/s) : [v.name || "Name"];
  const has = { name: true, subtitle: !!subtitle, tagline: true, set: true, type: true, typeicon: true, tags: v.tags?.length, text: v.text || (v.flavour && !slots.flavour), flipped: v.text, flavour: v.flavour, energy: costs(v.type) && v.supertype !== "Token", power: costs(v.type) && v.supertype !== "Token" && v.power > 0,
    might: v.type === "Unit" || (v.type === "Gear" && v.might), artist: v.artist, copyright: v.copyright, icon: v.domains?.length, emblems: v.domains?.length, rarity: true };
  const domains = (v.domains || []).map((d) => d.toLowerCase());
  // more flavour text than its band has room for: the band grows upwards, up to half of the rules text's room
  let grown = 0;
  if (frame.band && v.flavour && slots.flavour) {
    const s = slots.flavour, px = sizeOf("flavour", s), room = slots.text?.box, rows = layText(g, flavourPieces(v.flavour), px, s.box.w, styleOf("flavour", frame), wait);
    grown = Math.round(Math.max(0, Math.min(rows.reduce((n, r) => n + stepOf(r, s, px), px * 0.4) - s.box.h, (room?.h || 0) / 2)));
    const up = (b, y, h) => ({ ...b, y: b.y + y, h: b.h + h });
    slots.flavour = { ...s, box: up(s.box, -grown, grown) };
    if (room) slots.text = { ...slots.text, box: up(room, 0, -grown) };
  }
  const shows = new Set([...(grown ? [`grown ${grown}`] : []), ...FRAME.SLOTS.filter((k) => has[k]).map((k) => `+${k}`), (v.supertype || "").toLowerCase(), (v.rarity || "Common").toLowerCase(), ...(v.rarity === "Promo" && !frame.found.includes("promo") ? ["common"] : []), full ? "full" : "framed", domains.length > 1 ? "two domains" : "one domain", ...(["Epic", "Showcase"].includes(v.rarity) ? ["stamp"] : [])]);
  const lay = (which) => { const p = piece(which); if (p) g.drawImage(p, 0, 0, W, H); };
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, H);
  lay(0);
  if (!art && frame.backdrop) backdrop();
  if (art) {
    const r = picAt(art.img, art.at, frame, full);
    const img = shrunk(art.img, pixels(g, r.h));
    if (full || !frame.art) g.drawImage(img, r.x, r.y, r.w, r.h);
    else {
      const mask = piece("art");
      if (mask) { const x = canvasOf(W * k, H * k), m = x.getContext("2d"); m.scale(k, k); m.drawImage(img, r.x, r.y, r.w, r.h); m.globalCompositeOperation = "destination-in"; m.drawImage(mask, 0, 0, W, H); g.drawImage(x, 0, 0, W, H); }
    }
  }
  lay(1);
  if (front) { const r = frontAt(look); g.drawImage(shrunk(front.img, pixels(g, r.h)), r.x, r.y, r.w, r.h); }
  if (frame.bar) nameBar();
  if (frame.plate) lay("low");
  for (const p of frame.papers) if (p.only.every((x) => shows.has(x))) paper(p);
  if (frame.plate) nameplate();
  lay(2);
  const kindOf = typeIn([v.supertype, v.type].filter(Boolean).join(" "), TONGUE);
  tagline([kindOf, ...(v.tags || [])]);
  lay(3);

  // no artwork: the domains' colours, dark towards the text
  function backdrop() {
    const mask = piece("art"), x = canvasOf(W * k, H * k), m = x.getContext("2d"), of = domains.map((n) => CARD_DARK[n]).filter(Boolean), across = m.createLinearGradient(0, 0, W, H * 0.6), down = m.createLinearGradient(0, 0, 0, H);
    if (!mask) return;
    (of.length > 1 ? of : [of[0] || "#4a4f5a", of[0] || "#4a4f5a"]).forEach((c, i, all) => across.addColorStop(0.25 + (0.5 * i) / (all.length - 1), c));
    down.addColorStop(0, "rgba(255,255,255,.22)"); down.addColorStop(0.3, "rgba(255,255,255,.06)"); down.addColorStop(0.62, "rgba(0,0,0,.4)"); down.addColorStop(1, "rgba(0,0,0,.6)");
    m.scale(k, k);
    for (const fill of [across, down]) { m.fillStyle = fill; m.fillRect(0, 0, W, H); }
    m.globalCompositeOperation = "destination-in"; m.drawImage(mask, 0, 0, W, H);
    g.drawImage(x, 0, 0, W, H);
  }
  // one line, smaller until it fits. down: moved by so much; bare: without the brush
  function line(k, t, down = 0, bare = false) {
    const s = slots[k];
    if (!s || !t) return;
    let { x: from, w: room } = s.box;
    if (k === "artist" && s.align === "right" && slots.icon?.align === "right" && domains.length) { // beside the domains, however many
      const i = slots.icon.box, size = Math.min(i.h, i.w / domains.length), end = Math.min(from + room, i.x + i.w - size * (domains.length + 0.3));
      if (Math.abs(i.y + i.h / 2 - s.box.y - s.box.h / 2) < i.h) room = Math.max(end - from, room / 3);
    }
    const st = styleOf(k, frame), o = { whole: /^(energy|power|might)$/.test(k) };
    if (s.upper) t = t.toUpperCase();
    let px = s.px || Math.min(STYLES[k].pt * PT, s.box.h * 1.15), run = write(g, t, st, px, o);
    if (run.w > room) run = write(g, t, st, (px *= room / run.w), o);
    g.textBaseline = s.base === null ? "middle" : "alphabetic";
    const x = s.align === "center" ? (s.mid ?? from + room / 2) - run.w / 2 : s.align === "right" ? from + room - run.w : from;
    if (k === "artist" && !bare && frame.brush && s.from !== undefined) { const b = piece("brush"); if (b) g.drawImage(b, x - s.from, 0, W, H); }
    run.draw(x, (s.base ?? s.box.y + s.box.h / 2 + px * 0.04) + down);
  }
  // the type in the domain's colour and the tags in black, in slanted boxes
  function tagline(labels) {
    const s = slots.tagline;
    if (!s) return;
    const st = styleOf("tagline", frame);
    if ((s.line || ((v.rarity || "") === "Epic" ? "diamonds" : "boxes")) === "diamonds") {
      const color = s.style.color && !/^(#fff(fff)?|rgb\(255, 255, 255\))$/i.test(s.style.color) ? s.style.color : "#d6a93f";
      let px = s.px || STYLES.tagline.pt * PT;
      const lay = () => labels.map((t) => write(g, s.upper ? t.toUpperCase() : t, { ...st, color }, px)), long = (a) => a.reduce((n, t) => n + t.w, (a.length - 1) * px * 0.95), room = s.box.w - (s.from !== undefined && s.boxed ? s.from - s.box.x : 0);
      let runs = lay();
      if (long(runs) > room) { px *= room / long(runs); runs = lay(); }
      let x = s.align === "right" ? s.box.x + s.box.w - long(runs) : s.align === "center" ? s.box.x + (s.box.w - long(runs)) / 2 : s.from ?? s.box.x;
      const y = s.box.y + s.box.h / 2, drawn = frame.line && piece("line");
      if (drawn) { g.save(); g.beginPath(); g.rect(0, 0, x + long(runs) + px * 0.5, frame.H); g.clip(); g.drawImage(drawn, 0, 0, W, H); g.restore(); }
      g.textBaseline = "alphabetic";
      runs.forEach((t, i) => {
        if (i) { const c = x + px * 0.5, r = px * 0.2; g.fillStyle = color; g.beginPath(); g.moveTo(c, y - r); g.lineTo(c + r, y); g.lineTo(c, y + r); g.lineTo(c - r, y); g.fill(); x += px * 0.95; }
        t.draw(x, y + px * 0.35); x += t.w;
      });
      return;
    }
    const first = v.type === "Legend" ? "#d0a63c" : v.supertype === "Token" && !domains.length ? "#d4d2d1" : v.type === "Battlefield" && !domains.length ? "#a0a0a0" : FRAME.colorOf(frame, domains[0]), light = isLight(first) && first !== "#a0a0a0";
    const PAD = 0.34, GAP = 0.15, left = s.align === "left", lead = left && s.boxed && s.from !== undefined ? s.from - s.box.x : null;
    let px = s.px || STYLES.tagline.pt * PT, high = s.boxed ? s.box.h : px * 1.24, runs, wide;
    for (;;) {
      const by = high * SLANT, pad = PAD * px + by / 2;
      runs = labels.map((t, i) => ({ t: write(g, s.upper ? t.toUpperCase() : t, st, px, { color: i || !light ? st.color : "#101017" }), pad: !i && lead !== null ? lead : pad }));
      for (const r of runs) r.w = r.pad + r.t.w + pad;
      wide = runs.reduce((n, r) => n + r.w, 0) + (runs.length - 1) * (GAP * px - by);
      if (wide <= s.box.w || px < 10) break;
      px *= 0.96; high *= 0.96;
    }
    const by = high * SLANT, y = s.box.y + (s.box.h - high) / 2, t = canvasOf(W * k, H * k).getContext("2d");
    t.scale(k, k);
    let x = s.align === "right" ? s.box.x + s.box.w - wide : s.align === "center" ? s.box.x + (s.box.w - wide) / 2 : s.box.x - (s.boxed ? 0 : runs[0].pad);
    runs.forEach((r, i) => {
      if (!i && frame.gap) { t.fillStyle = first; t.beginPath(); t.moveTo(x, y); t.lineTo(x + r.w, y); t.lineTo(x + r.w - by, y + high); t.lineTo(x, y + high); t.fill(); } else slanted(t, x, y, r.w, high, by, i ? "#000" : first);
      t.textBaseline = "alphabetic";
      if (!i && v.type === "Legend") t.globalCompositeOperation = "destination-out"; // the artwork shows through a legend's letters
      r.t.draw(x + r.pad, y + high / 2 + px * 0.35, t);
      t.globalCompositeOperation = "source-over";
      x += r.w - by + GAP * px;
    });
    free(t);
    g.drawImage(t.canvas, 0, 0, W, H);
  }
  function block(k, pieces) {
    const s = slots[k];
    if (!s || !pieces.length) return;
    const st = styleOf(k, frame), box = { ...s.box }, below = k === "text" && slots.flavour && !v.flavour ? slots.flavour.box : null;
    if (below && below.y > box.y && below.y + below.h > box.y + box.h) box.h = below.y + below.h - box.y; // the flavour text's room, if there's none
    g.textBaseline = "alphabetic";
    for (let px = sizeOf(k, s); ; px -= 0.5) {
      const rows = layText(g, pieces, px, box.w, st, wait), step = (r) => stepOf(r, s, px), tall = rows.reduce((n, r) => n + step(r), 0), over = box.h - tall;
      if (over < 0 && px > 14) continue;
      let y = box.y + (s.valign === "middle" ? Math.max(0, over / 2) : s.valign === "bottom" ? Math.max(0, over) : 0) - step(rows[0]) / 2;
      g.textBaseline = "middle";
      for (const row of rows) {
        y += step(row);
        const w = row.length ? row.at(-1).x + row.at(-1).w : 0, x = box.x + (s.align === "center" ? (box.w - w) / 2 : s.align === "right" ? box.w - w : 0);
        row.forEach((a) => a.draw(x + a.x, y));
      }
      return;
    }
  }
  // the runes of the power on one pill, in the domain's colour or half in each of two
  function pill(syms) {
    const { x, y, w, h } = slots.power.box, n = syms.length, metal = slots.power.metal?.find(([r]) => r === "any" || shows.has(r))?.[1], by = metal ? 0.747 : 0.63, ends = metal ? 0.703 : 0.9; // in metal as on the game's cards
    const wide = Math.min(w, h / (ends + by * n)), tall = wide * (ends + by * n), a = x + (w - wide) / 2, line = wide * (metal ? 0.07 : 0.08), rim = metal && slots.power.ring ? wide * 0.12 : 0;
    const cols = domains.length ? [domains[0], domains.at(-1)].map((d) => FRAME.colorOf(frame, d)) : ["#c9cdd2", "#c9cdd2"], on = cols.every(isLight) ? "#14140c" : "#ffffff";
    const round = () => { g.beginPath(); g.roundRect(a + line / 2, y + line / 2, wide - line, tall - line, wide / 2); };
    if (rim) { g.fillStyle = slots.power.ring || "#0b0b10"; g.beginPath(); g.roundRect(a - rim, y - rim, wide + rim * 2, tall + rim * 2, wide / 2 + rim); g.fill(); }
    g.save(); round(); g.clip();
    g.fillStyle = cols[0]; g.fillRect(a, y, wide, tall);
    g.fillStyle = cols[1]; g.beginPath(); g.moveTo(a + wide * 0.58, y); g.lineTo(a + wide, y); g.lineTo(a + wide, y + tall); g.lineTo(a + wide * 0.42, y + tall); g.fill();
    g.restore();
    round(); g.lineWidth = line; g.strokeStyle = metal || slots.power.ring || "#0b0b10"; g.stroke();
    syms.forEach((s, i) => rune(g, s, a + wide / 2, y + tall / 2 + wide * (metal ? 0.775 : 0.7) * (i - (n - 1) / 2), wide * 0.667, on, wait));
  }
  // symbols in a row, or one under the other if the room is taller than wide; pill: each on a disc of its colour
  function symbols(k, list) { // runes, or a picture's file
    const s = slots[k];
    if (!s || !list.length || s.own) return;
    const { x, y, w, h } = s.box, tall = h > w * 1.2, size = Math.min(tall ? w : h, (tall ? h : w) / list.length), row = size * list.length, start = tall ? 0 : s.align === "center" ? (w - row) / 2 : s.align === "right" ? w - row : 0;
    list.forEach((f, i) => {
      const a = tall ? x + (w - size) / 2 : x + start + i * size, b = tall ? y + i * size : y + (h - size) / 2, d = /^rune_(?!rainbow)/.test(f) && f.slice(5), color = d && FRAME.colorOf(frame, d);
      if (s.pill && d) { g.fillStyle = color; g.beginPath(); g.arc(a + size / 2, b + size / 2, size * 0.46, 0, 7); g.fill(); }
      if (d) return rune(g, f, a + size / 2, b + size / 2, size * (s.pill ? 0.68 : 1.05), !s.pill ? color : isLight(color) ? "#14140c" : "#ffffff", wait);
      const p = picture(/^rune_/.test(f) ? symFile(f) : f, wait).img, z = size * 0.94;
      if (p) g.drawImage(shrunk(p, pixels(g, z)), a + (size - z) / 2, b + (size - z) / 2, z, z);
    });
  }
  // an epic card's bar: as long as the name and a bit; two domains meet a little before its middle, both edges lean then
  function nameBar() {
    const b = frame.bar, two = domains.length > 1;
    const ends = [["name", name], ["subtitle", subtitle]].map(([k, t]) => { const s = slots[k]; return s && t ? s.box.x + Math.min(s.box.w, write(g, s.upper ? t.toUpperCase() : t, styleOf(k, frame), s.px || STYLES[k].pt * PT).w) : 0; });
    const end = Math.min(Math.max(...ends) - b.x + b.h * (two ? 1.24 : 1.05), b.w) * GRAIN, mid = (b.h / 2) * GRAIN, split = end * 0.47;
    const color = (d) => (d ? FRAME.colorOf(frame, d) : "#6e6e6e"), whole = grains(b.w, b.h, (x, y) => 1 - (two ? edge(x - end + (y - mid) * 1.1) : edge(x - end + (y - mid) * 0.2, 8)));
    const out = filled(whole, color(domains[0])), q = out.getContext("2d");
    if (two) { q.globalCompositeOperation = "source-atop"; q.drawImage(filled(grains(b.w, b.h, (x, y) => edge(x - split + (y - mid) * 1.05)), color(domains.at(-1))), 0, 0); }
    g.save(); g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip(); g.imageSmoothingEnabled = false; g.drawImage(out, b.x, b.y); g.restore();
  }
  // A common card's or legend's: the domain's colour with its sign engraved (plates.js), dark in grains towards both ends. With
  // two domains the first has the left half, engraved too, as a legend's has with one ("both"). A rare card's ("clear"): only
  // the colour, and the right half lets the artwork through
  function nameplate() {
    const b = frame.plate, w = Math.ceil(b.w), h = Math.ceil(b.h), wide = b.w * GRAIN, two = domains.length > 1, sides = two || b.how === "both", tall = b.h * GRAIN;
    const layer = () => { const c = canvasOf(w * k, h * k), q = c.getContext("2d"); q.scale(k, k); q.imageSmoothingEnabled = false; return q; };
    const cut = grains(w, h, (x, y) => edge(x - wide * 0.482 + (y - tall / 2) * 0.2, 7)), out = layer(); // the right half
    if (b.how === "clear") {
      const color = (d) => (d ? FRAME.colorOf(frame, d) : "#6e6e6e"), right = layer();
      out.fillStyle = color(domains[0]); out.fillRect(0, 0, w, h);
      out.globalCompositeOperation = "destination-out"; out.drawImage(cut, 0, 0, w, h);
      right.globalAlpha = 0.62; right.drawImage(filled(cut, color(domains.at(-1))), 0, 0, w, h);
      out.globalCompositeOperation = "lighter"; out.drawImage(right.canvas, 0, 0, w, h);
    } else {
      const half = (d, side) => {
        const q = layer(), dark = layer(), sign = PLATES[d], by = v.type === "Legend" ? sign?.legend : 0, down = (tall - 81) / 2;
        dark.drawImage(grains(w, h, (x) => { x *= 652 / wide; return 0.01 + 0.98 * Math.max(sides ? 1 / (1 + Math.exp((x - 122) / 35)) : 1 / (1 + Math.exp((x - 128) / 27)), 1 / (1 + Math.exp((540 - x) / 35))); }), 0, 0, w, h);
        if (sign) for (const where of side) for (const m of ["up", "low"]) for (const x of sign[where][m]) {
          dark.save(); dark.scale(1 / GRAIN, 1 / GRAIN); dark.translate((wide - 652) / 2 + x + (where === "right" ? by : 0), down + 93); dark.scale(1 / 32, -1 / 32); dark.fillStyle = "#fff"; dark.fill(new Path2D(sign[m])); dark.restore();
        }
        q.fillStyle = d ? FRAME.colorOf(frame, d) : "#a1a1a1"; q.fillRect(0, 0, w, h);
        dark.globalCompositeOperation = "source-in"; dark.fillStyle = d ? CARD_DARK[d] || "#55555c" : "#6e6e6e"; dark.fillRect(0, 0, w, h);
        q.drawImage(dark.canvas, 0, 0, w, h);
        return q;
      };
      out.drawImage(half(domains[0], two ? ["left"] : sides ? ["left", "right"] : ["right"]).canvas, 0, 0, w, h);
      if (two) { const q = half(domains.at(-1), ["right"]); q.globalCompositeOperation = "destination-in"; q.drawImage(cut, 0, 0, w, h); out.drawImage(q.canvas, 0, 0, w, h); }
    }
    free(out, b.x, b.y);
    g.drawImage(out.canvas, b.x, b.y, w, h);
  }
  // denser towards the bottom and the right, along an ellipse: measured on the game's cards without flavour text
  function paper({ x, y, w, h, color }) {
    const wide = w * GRAIN, tall = h * GRAIN;
    g.save(); g.imageSmoothingEnabled = false;
    g.fillStyle = "#fff"; g.fillRect(x, y, w, h);
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.drawImage(filled(grains(w, h, (a, b) => 1 / (1 + Math.exp((1 - Math.hypot((a / wide - 0.419) / 0.605, (b / tall + 0.118) / 0.857)) / 0.056))), color), x, y);
    g.restore();
  }
  // the frame's gap stays free of what's drawn on q, which lies at x, y
  function free(q, x = 0, y = 0) {
    const p = frame.gap && piece("gap");
    if (p) { q.globalCompositeOperation = "destination-out"; q.drawImage(p, -x, -y, W, H); q.globalCompositeOperation = "source-over"; }
  }
  // a legend's domains, large: the disc light at the top left, dark at the bottom right, in grains
  function emblems() {
    const s = slots.emblems, { x, y, w, h } = s.box;
    domains.slice(0, 2).forEach((d, i) => {
      const cy = y + (i ? h - w / 2 : w / 2), n = w * GRAIN, dots = filled(grains(w, w, (a, b) => (a / n) * 0.75 + (b / n) * 1.5 - 1.03), CARD_DARK[d] || "#55555c");
      g.save(); g.beginPath(); g.arc(x + w / 2, cy, w / 2, 0, 7); g.clip();
      g.fillStyle = FRAME.colorOf(frame, d); g.fillRect(x, cy - w / 2, w, w);
      g.imageSmoothingEnabled = false; g.drawImage(dots, x, cy - w / 2, w, w);
      g.restore();
      const p = picture(`icons/emblem-${d}.svg`, wait).img, z = w;
      if (p) g.drawImage(p, x + (w - z) / 2, cy - z / 2, z, z);
    });
  }
  // a name without a subtitle stands in the middle of the room for both
  let down = 0;
  if (slots.subtitle && !subtitle) {
    const a = slots.name, b = slots.subtitle, cap = (a?.px || STYLES.name.pt * PT) * 0.67;
    if (a) down = a.base !== null && b.base !== null ? (a.base - cap + b.base) / 2 + cap / 2 - a.base : (Math.min(a.box.y, b.box.y) + Math.max(a.box.y + a.box.h, b.box.y + b.box.h)) / 2 - (a.box.y + a.box.h / 2);
  }
  line("name", name, down);
  if (subtitle) line("subtitle", subtitle);
  line("set", setLine(slots.set?.sample, v, String(Number(/\d+/.exec(v.id || "")?.[0]) || 1)).replace(/\bEN$/, CARD_LANGS[TONGUE || "en"].code));
  line("type", [kindOf, ...(slots.tags || slots.tagline ? [] : (v.tags || []).map((t) => `· ${t}`))].filter(Boolean).join(" "));
  line("tags", (v.tags || []).join(" · "));
  const artist = v.artist && /\bartist\b/i.test(slots.artist?.sample || "") ? slots.artist.sample.replace(/\bartist\b/i, () => v.artist) : v.artist, s = slots.artist;
  if (!v.copyright || slots.copyright || !s) { line("artist", artist); line("copyright", v.copyright); }
  else { // under the artist, grey beside artwork and white on it; in the same line if there's no room below
    const step = (s.px || STYLES.artist.pt * PT) * 0.955, base = s.base ?? s.box.y + s.box.h / 2;
    if (base + step > H - 20) line("artist", [artist, v.copyright].filter(Boolean).join(" • "), 0, !artist);
    else {
      line("artist", artist);
      if (frame.art && frame.art.y + frame.art.h < base) g.globalAlpha = 0.7;
      line("artist", v.copyright, step, true);
      g.globalAlpha = 1;
    }
  }
  if (has.energy) line("energy", String(v.energy || 0));
  if (has.might) line("might", v.type === "Gear" ? `+${v.might}` : String(v.might || 0));
  if (has.power && slots.power) {
    const runes = Array(v.power).fill(domains.length === 1 ? `rune_${domains[0]}` : "rune_rainbow");
    if (slots.power.px) line("power", String(v.power)); else if (slots.power.pill) pill(runes); else symbols("power", runes);
  }
  if (KNOWN_TYPES.test(v.type)) symbols("typeicon", [`icons/type-${v.type.toLowerCase()}.webp`]);
  if (slots.emblems) emblems();
  symbols("icon", domains.map((d) => `rune_${d}`));
  const rarity = (v.rarity || "Common").toLowerCase();
  if (rarity !== "promo") symbols("rarity", [`icons/rarity-${rarity}.webp`]);
  block("text", faceText(v, !slots.flavour, rules));
  if (slots.flavour) block("flavour", flavourPieces(v.flavour));
  if (slots.flipped && v.text) {
    const { x, y, w, h } = slots.flipped.box;
    g.save(); g.translate(2 * x + w, 2 * y + h); g.rotate(Math.PI); block("flipped", faceText(v, false, rules)); g.restore();
  }
  return c;
}
// the face as a card is cut: its corners round and transparent
function cut(face) {
  const c = canvasOf(face.width, face.height), g = c.getContext("2d");
  g.beginPath(); g.roundRect(0, 0, c.width, c.height, Math.min(c.width, c.height) * 0.045); g.clip();
  g.drawImage(face, 0, 0);
  return c;
}
// with everything there
async function painted(v, look) {
  for (let i = 0; i < 6; i++) {
    const wait = [], c = paint(v, look, wait);
    if (!wait.length) { if (look.scale > 1) look.frame.cache.clear(); return c; } // large ones would fill the memory
    await Promise.race([Promise.all(wait), new Promise((_, no) => setTimeout(() => no(new Error("the card's symbols or frame don't load")), 20000))]);
  }
  throw new Error("the card's symbols or frame don't load");
}
