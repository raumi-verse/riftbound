"use strict";
// The game's symbols and a card's rules text as HTML. Needs ui.js and query.js first.

// the game's symbols, in web/icons/ (sync.py downloads them)
const icon = (file, alt, cls = "") => `<img class="ic${cls ? " " + cls : ""}" src="icons/${file}" alt="${esc(alt)}" title="${esc(alt)}">`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const ICONS = {
  domain: (d) => icon(`${d.toLowerCase()}.webp`, cap(d.toLowerCase())),
  energy: (n) => icon(`${n}.svg`, `${n} energy`, "en"),
  might: () => icon("might.webp", "Might"),
  exhaust: () => icon("tap.webp", "Exhaust"),
  rune: () => icon("rune.webp", "Any rune"),
  type: (t) => ["legend", "unit", "spell", "gear", "battlefield", "rune"].includes(t.split(" ")[0].toLowerCase()) ? icon(`type-${t.split(" ")[0].toLowerCase()}.webp`, t, "ty") : "",
  rarity: (r) => ["common", "uncommon", "rare", "epic", "showcase"].includes(r.toLowerCase()) ? icon(`rarity-${r.toLowerCase()}.webp`, r, "ra") : "",
};
// A keyword's reminder text: the most common "(…)" right after it on the cards, "assault 2" and "assault" apart
const REMINDERS = (() => {
  const counts = {};
  for (const c of CARDS) for (const [, k, t] of c.alltext.matchAll(/\[([A-Za-z][A-Za-z -]*?(?: \d+)?)\] ?\(([^)]+)\)/g)) {
    const key = k.toLowerCase(), text = t[0].toUpperCase() + t.slice(1);
    ((counts[key] ??= {})[text] = (counts[key][text] || 0) + 1);
  }
  return Object.fromEntries(Object.entries(counts).map(([k, ts]) => [k, Object.entries(ts).sort((a, b) => b[1] - a[1])[0][0]]));
})();

// The reminder for a keyword on card r: none if the card prints it, else the usual one with its runes in the
// card's domain (Accelerate costs a rune of the card's domain)
function reminder(low, base, r) {
  if (r && [...r.alltext.matchAll(/\[([A-Za-z][A-Za-z -]*?(?: \d+)?)(?: ?:rb_\w+?:)*\] ?\(/g)].some((m) => m[1].toLowerCase() === low)) return null;
  const t = REMINDERS[low] || REMINDERS[base];
  if (!t || !r) return t;
  return t.replace(/:rb_rune_(?!rainbow)\w+:/g, r.domains.length === 1 ? `:rb_rune_${r.domains[0].toLowerCase()}:` : ":rb_rune_rainbow:");
}
// [Assault 2]: its own banner, else the [Assault] banner and the number, else bold text; hover or focus shows
// the reminder text. r: the card (for its reminders); null for no tooltips.
function keywordBadge(k, r) {
  const low = k.toLowerCase(), [, base, n] = low.match(/^(.*?)(?: (\d+))?$/);
  const tip = r !== null && reminder(low, base, r);
  const title = tip ? "" : ` title="${esc(k)}"`;
  const badge = KW_ICONS[low] ? `<img class="kwb" src="${KW_ICONS[low]}" alt="[${esc(k)}]"${title}>`
    : KW_ICONS[base] ? `<img class="kwb" src="${KW_ICONS[base]}" alt="[${esc(k)}]"${title}><b class="kwn">${n}</b>`
    : `<b class="kw">${esc(k)}</b>`;
  return tip ? `<span class="kwt" tabindex="0">${badge}<span class="tip"><b>${esc(k)}</b> ${richText(tip, null)}</span></span>` : badge;
}
// A rules text in pieces, for the page (richText) and for a card's drawn face (custom-page.js):
//   {text} {sym: "might" | "exhaust" | "energy_2" | "rune_fury"} {kw: "Assault 2", cost: [sym]} {br: true}
// note: true on those in a reminder, "(…)". "[Equip :rb_energy_1:]" is the keyword Equip with a cost.
// Marks of one's own cards, as Riot sets them since Legacy: {gear} a target, on grey; -> the arrow between when and what.
// A line break is a paragraph, "↵" and one only a new line; lines that begin with "• " or "- " are a list, with a gap before those that follow an empty line.
//   {text, target} {go: true} the arrow {br: true, soft} {bullet: true} {kw, cost, arrow: "[Action][>]", its banner is
//   pointed; joined: "[>>]", it follows another closely}
const PIECES = /:rb_(energy_\d+|might|exhaust|rune_(?:rainbow|fury|calm|mind|body|chaos|order)):|(\[>>\] ?)?\[(\p{L}[\p{L} -]*?(?:(?: |(?<=[^\0-\u024f]))\d+)?)((?: ?:rb_\w+?:)*)\](?: ?(\[>\]))?|\[(>+)\]|\{([^{}\n]+)\}|(->|→)|(↵\n?|\n)|[()（）]/gu;
function textPieces(t, lists = true) {
  const out = [];
  let at = 0, depth = 0;
  const put = (x) => out.push(depth ? { ...x, note: true } : x);
  const text = (s) => {
    const list = lists && (!out.length || out.at(-1).br) && /^(?:• *|- +)/.exec(s);
    if (list) { if (out.at(-2)?.br) out.pop(); else if (out.length) out.at(-1).soft = true; put({ bullet: true }); s = s.slice(list[0].length); }
    if (s) put({ text: s });
  };
  for (const m of t.matchAll(PIECES)) {
    text(t.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) put({ sym: m[1] });
    else if (m[3]) {
      if (m[2] && out.at(-1)?.text?.trim() === "") out.pop();
      put({ kw: m[3], cost: [...m[4].matchAll(/:rb_(\w+?):/g)].map((x) => x[1]), ...(m[5] ? { arrow: true } : {}), ...(m[2] ? { joined: true } : {}) });
    } else if (m[6]) text("▶");
    else if (m[7]) put({ text: m[7], target: true });
    else if (m[8]) put({ go: true });
    else if (m[9]) { depth = 0; put(m[9] === "\n" ? { br: true } : { br: true, soft: true }); }
    else if (/[(（]/.test(m[0])) { depth++; text(m[0]); }
    else { text(m[0]); depth = Math.max(0, depth - 1); }
  }
  text(t.slice(at));
  return out;
}
const symIcon = (s) => {
  const [kind, what] = s.split("_");
  return kind === "energy" ? ICONS.energy(what) : kind === "might" ? ICONS.might() : kind === "exhaust" ? ICONS.exhaust() : what === "rainbow" ? ICONS.rune() : ICONS.domain(what);
};
// The symbols as one types them: :1:, :might:, :exhaust:, :rainbow:, :fury:, … A text keeps the game data's long names
// (:rb_rune_rainbow:), which search, the table and older cards know.
const SYM_NAMES = { might: "might", exhaust: "exhaust", tap: "exhaust", rainbow: "rune_rainbow", any: "rune_rainbow", ...Object.fromEntries(["fury", "calm", "mind", "body", "chaos", "order"].map((d) => [d, `rune_${d}`])) };
const symNamed = (w) => (/\d/.test(w) ? `energy_${Number(w)}` : Object.hasOwn(SYM_NAMES, w.toLowerCase()) && SYM_NAMES[w.toLowerCase()]);
// Japanese and Chinese keyboards type wide: ＋１ becomes +1, ［Tank］ [Tank], ：might： :might: and a line's ・ the dot of a list,
// letter for letter; the colons, brackets and marks of a sentence stay wide, as on the game's cards
const narrow = (t) => t.replace(/[０-９Ａ-Ｚａ-ｚ＋［］｛｝＞]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  .replace(/－(?=[\d>])|(?<![ァ-ヺ])ー(?=[\d>])/g, "-").replace(/(^|\n)・/g, "$1•")
  .replace(/[:：]([a-z]+|\d{1,2})[:：]/gi, (m, w) => (symNamed(w) ? `:${w}:` : m));
const longText = (t) => narrow(t).replace(/:([a-z]+|\d{1,2}):/gi, (m, w) => { const s = symNamed(w); return s ? `:rb_${s}:` : m; });
const shortText = (t) => t.replace(/:rb_(?:energy_|rune_)?(\w+?):/g, (m, w) => (longText(`:${w}:`) === m ? `:${w}:` : m));
// What fits what's being typed at the end of t: ":" begins a symbol, "[" a keyword.
// -> {from, items: [{put, show (HTML), say, number: the keyword comes with one, put's last but one character}]}, or null
const KEYWORDS = Object.keys(KW_ICONS).filter((k) => !/\d/.test(k)).sort();
function typing(t) {
  // after a number or a Japanese, Chinese or Korean letter, where no space stands, a colon alone is only a colon
  const m = /(?:(?:^|[^\p{L}\d])[:：](?<sym>[a-z]*|\d{1,2})|(?<=[^\0-\u024f]|\d)[:：](?<sym2>[a-z]+)|\[(?<kw>\p{L}[\p{L} -]*)?)$/iu.exec(narrow(t).replace(/:(?:[a-z]+|\d{1,2}|rb_\w+?):/gi, (x) => "\0".repeat(x.length)));
  if (!m || m[0] === "\0:") return null; // a colon after a symbol: "Exhaust: …"
  const sym = m.groups.sym ?? m.groups.sym2, word = (sym ?? m.groups.kw ?? "").toLowerCase(), from = t.length - word.length - 1;
  const items = sym !== undefined ? [...(/^\d*$/.test(word) ? (word ? [word] : ["1", "2", "3"]) : []), ...Object.keys(SYM_NAMES).filter((k) => !["tap", "any"].includes(k) || (word && k.startsWith(word)))].filter((k) => k.startsWith(word)).map((k) => ({ put: `:${k}:`, show: richText(longText(`:${k}:`), null), say: k }))
    : KEYWORDS.filter((k) => k.startsWith(word) || k.includes(` ${word}`)).map((k) => { const n = k.replace(/(^|[ -])\p{L}/gu, (x) => x.toUpperCase()); const number = Object.keys(REMINDERS).some((x) => x.startsWith(`${k} `) && /^\d+$/.test(x.slice(k.length + 1))); return { put: number ? `[${n} 1]` : `[${n}]`, show: keywordBadge(n, null), say: "", number }; });
  return items.length ? { from, items: items.slice(0, 12) } : null;
}
function richText(t, r) {
  let html = "", note = false;
  for (const p of textPieces(String(t ?? ""))) {
    if (!!p.note !== note) { note = !note; html += note ? `<span class="rem">` : "</span>"; }
    html += p.br ? "<br>" : p.sym ? symIcon(p.sym) : p.kw ? keywordBadge(p.kw, r) + p.cost.map(symIcon).join("") + (p.arrow ? "▶" : "") : p.go ? "→" : p.bullet ? "• " : p.target ? `<span class="target">${esc(p.text)}</span>` : esc(p.text);
  }
  return html + (note ? "</span>" : "");
}

const dots = (ds) => ds.map(ICONS.domain).join("");
// power is paid in runes of the card's domain; with two domains the split isn't in the data
const powerIcons = (r) => !r.power ? "" : r.domains.length === 1 ? ICONS.domain(r.domains[0]).repeat(r.power) : `${r.power}${ICONS.rune()}`;
const cost = (r) => [r.energy != null ? ICONS.energy(r.energy) : "", powerIcons(r)].join("");
