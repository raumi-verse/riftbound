"use strict";
// Decks: reading a pasted list or a Piltover deck code, and checking it is legal. No DOM (test/ runs it in node).
// Needs query.js first (CARDS, playable).

// ---------- cards by printing id and by name ----------

const BY_PRINT = new Map(), BY_NAME = new Map();
for (const c of CARDS) {
  if (c.supertype === "Token") continue;
  BY_NAME.set(c.name.toLowerCase(), c);
  for (const p of c.printings) BY_PRINT.set(p.id.toUpperCase(), c);
}
// ids from before the card data changed source (sync.py), as the printing they are now
for (const [old, now] of Object.entries((typeof DATA !== "undefined" && DATA.aliases) || {})) { const c = BY_PRINT.get(now.toUpperCase()); if (c && !BY_PRINT.has(old.toUpperCase())) BY_PRINT.set(old.toUpperCase(), c); }
// a printing id from a deck code; signed printings are "*" here, "s" in Piltover's own tools
const cardByCode = (code) => BY_PRINT.get(code.toUpperCase()) || BY_PRINT.get(code.toUpperCase().replace(/S$/, "*")) || BY_PRINT.get(code.toUpperCase().replace(/[A-Z*]$/, ""));
// the printing a code names exactly, as the card data spells it; null for a code that only names the card
const PRINT_ID = new Map(CARDS.flatMap((c) => c.printings.map((p) => [p.id.toUpperCase(), p.id])));
for (const [old, now] of Object.entries((typeof DATA !== "undefined" && DATA.aliases) || {})) if (!PRINT_ID.has(old.toUpperCase())) PRINT_ID.set(old.toUpperCase(), now);
const printByCode = (code) => PRINT_ID.get(code.toUpperCase()) || PRINT_ID.get(code.toUpperCase().replace(/S$/, "*")) || null;

// ---------- the printing of each copy ----------
// A deck's cards are card objects; which printing each copy is sits beside them: arts {card id: {printing id: n}}
// for the copies not in the card's own printing (sideArts the same for the sideboard). withArts hands them out to the
// copies in order: legend, chosen champion, main deck, battlefields, runes.
function withArts(cards, pool) {
  const left = {}; // copies of a card still to come in this list: the other printings go to the last ones
  for (const c of cards) left[c.id] = (left[c.id] || 0) + 1;
  return cards.map((c) => {
    const mine = pool[c.id] || {}, alts = Object.values(mine).reduce((s, n) => s + n, 0);
    const p = alts >= left[c.id]-- && Object.keys(mine).find((k) => mine[k] > 0);
    if (p) mine[p]--;
    return [c, p || c.id];
  });
}
const clonePool = (arts = {}) => Object.fromEntries(Object.entries(arts).map(([k, v]) => [k, { ...v }]));
// -> {legend, champion, main, battlefields, runes, side}: each [[card, printing id]…]
function deckCopies(d) {
  const pool = clonePool(d.arts), side = clonePool(d.sideArts);
  return { legend: withArts(d.legend ? [d.legend] : [], pool), champion: withArts(d.champion ? [d.champion] : [], pool),
    main: withArts(d.main, pool), battlefields: withArts(d.battlefields, pool), runes: withArts(d.runes, pool), side: withArts(d.side || [], side) };
}
// a printing's picture or null, in a language if it's printed in it (collection.js langImg)
const printImg = (card, printId, lang) => { const p = card?.printings.find((x) => x.id === printId); return (p && (typeof langImg === "function" ? langImg(p, lang) : p.img)) || null; };

// ---------- Piltover deck codes ----------
// Format 1, versions 1 to 6: a port of riftbound-tts' "Riftbound Deck Codes" object (itself a port of
// github.com/Piltover-Archive/RiftboundDeckCodes 1.7.0). decodeDeckCode(code) -> {main: [{code, count}], side,
// champion, legends, version}; throws an Error with the reason.

// a set's or variant's number is its place in the list; sync.py brings new ones with the card data
const CODES = (typeof DATA !== "undefined" && DATA.codes) || { sets: ["OGN", "OGS", "ARC", "SFD", "UNL", "VEN", "RAD", "LGC"], variants: ["", "a", "s", "b", "c"] };
const CODE_SETS = CODES.sets;
const CODE_VARIANTS = CODES.variants.map((v) => (v === "s" ? "*" : v)); // signed is "*" here
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(str) {
  str = str.replace(/\s+/g, "").replace(/=+$/, "");
  const bytes = [];
  let buffer = 0, bits = 0;
  for (const ch of str) {
    const v = B32.indexOf(ch.toUpperCase());
    if (v < 0) throw new Error(`Invalid character in deck code: '${ch}'`);
    buffer = ((buffer << 5) | v) & 0xffff;
    bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((buffer >> bits) & 0xff); }
  }
  return bytes;
}

function decodeDeckCode(code) {
  const bytes = base32Decode(code);
  let pos = 0;
  const byte = () => { if (pos >= bytes.length) throw new Error("Deck code ended early"); return bytes[pos++]; };
  const varint = () => { let r = 0, mult = 1; for (;;) { const b = byte(); r += (b & 127) * mult; if (b < 128) return r; mult *= 128; } };
  const unknown = new Set();
  const set = (v) => CODE_SETS[v] ?? (unknown.add(v), `SET${v}`);
  const variant = (v) => CODE_VARIANTS[v] ?? `?${v}`;
  const number = (flagged, strict) => {
    if (!flagged) return String(varint()).padStart(3, "0");
    const flag = byte(), n = varint();
    if (flag === 1) return `R${String(n).padStart(2, "0")}`;
    if (strict && flag === 2) return `SP${n}`;
    if (strict && flag !== 0) throw new Error(`Unknown number-prefix flag: ${flag}`);
    return String(n).padStart(3, "0");
  };
  const header = byte(), format = header >> 4, version = header & 15;
  if (format !== 1) throw new Error(`Unsupported deck code format ${format}`);
  if (version > 6) throw new Error(`Unsupported deck code version ${version} (this page reads up to 6)`);
  let flagged = version >= 4;
  if (version >= 5) {
    const f = byte();
    if (f > 1) throw new Error(`Unsupported deck prefix flag: ${f}`);
    flagged = f === 1;
  }
  const group = (deck, count, strict) => {
    for (let g = varint(); g > 0; g--) {
      const n = varint(), s = set(byte()), v = variant(byte());
      for (let i = 0; i < n; i++) deck.push({ code: `${s}-${number(flagged, strict)}${v}`, count });
    }
  };
  const section = (max) => {
    const deck = [];
    if (version >= 5) for (let k = varint(); k > 0; k--) group(deck, varint(), true);
    else for (let count = max; count >= 1; count--) group(deck, count, false);
    return deck;
  };
  const ref = () => { const s = set(byte()), v = variant(byte()); return `${s}-${number(flagged, true)}${v}`; };
  const main = section(12);
  const side = version >= 2 ? section(3) : [];
  const champion = version >= 3 && byte() === 1 ? ref() : null;
  const legends = [];
  if (version >= 6) for (let n = varint(); n > 0; n--) legends.push(ref());
  return { main, side, champion, legends, version, unknownSets: [...unknown].sort() };
}

// encodeDeckCode(deck from readDeck) -> a version 5 code (the newest any decoder in use reads for decks without
// additional legends). Each copy is written as its printing (d.arts), else the card's base printing, or its first
// printing in a set codes can hold (Nexus Night and Worlds printings can't be written). Legend, champion, runes and battlefields go in the main section,
// as Piltover does; the chosen champion is also named after the side deck. Throws if a card has no codable printing.
const PRINT_RE = /^([A-Z]+)-(R|SP)?(\d+)([ab*]?)$/i;

function codable(card, print) {
  for (const id of [print, card.id, ...card.printings.map((p) => p.id)].filter(Boolean)) {
    const m = id.match(PRINT_RE);
    if (m && CODE_SETS.includes(m[1].toUpperCase())) {
      return { set: CODE_SETS.indexOf(m[1].toUpperCase()), prefix: { R: 1, SP: 2 }[(m[2] || "").toUpperCase()] ?? 0,
        num: +m[3], variant: { "": 0, a: 1, "*": 2, b: 3 }[m[4].toLowerCase()] };
    }
  }
  throw new Error(`${card.name} has no printing a deck code can hold`);
}

function base32Encode(bytes) {
  let out = "", buffer = 0, bits = 0;
  for (const b of bytes) {
    buffer = ((buffer << 8) | b) & 0xffff; bits += 8;
    while (bits >= 5) { bits -= 5; out += B32[(buffer >> bits) & 31]; }
  }
  if (bits > 0) out += B32[(buffer << (5 - bits)) & 31];
  return out;
}

function encodeDeckCode(d) {
  const out = [];
  const varint = (n) => { while (n >= 128) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); };
  const k = deckCopies(d), all = [...k.legend, ...k.champion, ...k.main, ...k.battlefields, ...k.runes];
  const flagged = [...all, ...k.side].some(([c, p]) => codable(c, p).prefix !== 0);
  const number = (x) => { if (flagged) out.push(x.prefix); varint(x.num); };
  const section = (copies) => {
    const counts = new Map(); // printing -> [codable, count]
    for (const [c, p] of copies) { const e = counts.get(p) || [codable(c, p), 0]; e[1]++; counts.set(p, e); }
    const byCount = new Map(); // count -> "set/variant" -> [codable…]
    for (const [x, n] of counts.values()) {
      const g = byCount.get(n) || new Map(), k = `${x.set}/${x.variant}`;
      g.set(k, [...(g.get(k) || []), x]);
      byCount.set(n, g);
    }
    const ordered = [...byCount].sort((a, b) => b[0] - a[0]);
    varint(ordered.length);
    for (const [n, groups] of ordered) {
      varint(n);
      varint(groups.size);
      for (const xs of groups.values()) {
        varint(xs.length); out.push(xs[0].set, xs[0].variant);
        for (const x of xs.sort((a, b) => a.num - b.num)) number(x);
      }
    }
  };
  out.push(0x15, flagged ? 1 : 0);
  section(all);
  section(k.side);
  if (d.champion) { const x = codable(...k.champion[0]); out.push(1, x.set, x.variant); number(x); } else out.push(0);
  return base32Encode(out);
}

// ---------- reading a deck ----------
// readDeck(text): a deck code, or a list of "2 Name" / "2x Name" lines, optionally under headers
// (Legend: Champion: MainDeck: Battlefields: Runes: Sideboard:, Piltover's text export). Without headers each card
// goes where its type says. -> {legend, champion, main: [card…] (one entry per copy, without the chosen champion),
// battlefields, runes, side, problems: [text…], unread: [text…] (of those, the lines or ids that are no card here)}

const HEADERS = { legend: "legend", legends: "legend", champion: "champion", "chosen champion": "champion", maindeck: "main", "main deck": "main",
  main: "main", deck: "main", battlefields: "battlefields", battlefield: "battlefields", runes: "runes", rune: "runes", "rune deck": "runes",
  sideboard: "side", side: "side", "side deck": "side" };

function readDeck(input) {
  const text = input.trim();
  const problems = [], unread = []; // unread: what of it is no card here, also among the problems
  const entries = []; // {card, count, section, line}
  let chosen = null;
  if (/^[A-Z2-7]{8,}=*$/i.test(text)) { // a deck code: one word of base32
    let d;
    try { d = decodeDeckCode(text); } catch (e) { return { legend: null, champion: null, main: [], battlefields: [], runes: [], side: [], arts: {}, sideArts: {}, problems: [e.message], unread: [e.message] }; }
    if (d.unknownSets.length) problems.push(`unknown sets in the code (${d.unknownSets.join(", ")}): the card data may be older than the deck`);
    const add = (list, section) => {
      for (const { code, count } of list) {
        const card = cardByCode(code);
        if (card) entries.push({ card, count, section, line: code, print: printByCode(code) });
        else unread.push(`no card with the id ${code}`);
      }
    };
    add(d.main, null);
    add(d.legends.map((code) => ({ code, count: 1 })), null);
    add(d.side, "side");
    chosen = d.champion && cardByCode(d.champion);
  } else {
    let section = null;
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line || line.startsWith("#") || line.startsWith("//")) continue;
      // a header: "MainDeck:", "Runes (12)", "Battlefields"
      const h = line.toLowerCase().replace(/\s*\(\d+\)\s*:?$/, "").replace(/[:\s]+$/, "");
      if (HEADERS[h] && !/^\d/.test(line)) { section = HEADERS[h]; continue; }
      // "2 Name", "2x Name", "Name x2", or just "Name"; a trailing printing "(OGN-027a)" or "#OGN-027a" says which one
      let m = line.match(/^(\d+)\s*x?\s+(.+)$/i), count, name;
      if (m) [count, name] = [+m[1], m[2]];
      else if ((m = line.match(/^(.+?)\s+x(\d+)$/i))) [count, name] = [+m[2], m[1]];
      else [count, name] = [1, line];
      let print = null;
      name = name.replace(/\s*\(([A-Z0-9]{2,6}-[\w*-]+)\)$|\s+#(\S+)$/i, (_, a, b) => { print = a || b; return ""; }).trim();
      // your own card by its id: it may have another name by now
      const card = (/^CUS-/i.test(print || "") && cardByCode(print)) || BY_NAME.get(name.toLowerCase()) || cardByCode(name);
      if (!card) { unread.push(`unknown card: "${line}"`); continue; }
      print = print && printByCode(print);
      entries.push({ card, count, section, line, print: print || (cardByCode(name) === card ? printByCode(name) : null) });
      if (section === "champion") chosen = card;
    }
  }

  problems.push(...unread);
  const deck = { legend: null, champion: null, main: [], battlefields: [], runes: [], side: [], arts: {}, sideArts: {}, problems, unread };
  for (const { card, count, section, print } of entries) {
    if (!print || print === card.id || !card.printings.some((p) => p.id === print)) continue;
    const pool = section === "side" ? deck.sideArts : deck.arts;
    (pool[card.id] ||= {})[print] = (pool[card.id][print] || 0) + count;
  }
  const legends = entries.filter((e) => e.card.type === "Legend" && e.section !== "side");
  deck.legend = legends[0]?.card ?? null;
  if (!deck.legend) problems.push("no legend");
  if (new Set(legends.map((e) => e.card.id)).size > 1) problems.push(`more than one legend: ${legends.map((e) => e.card.name).join(", ")} (the first one is used)`);
  // the chosen champion: the one named, otherwise the first champion unit of the legend's champion
  chosen ??= entries.find((e) => e.section !== "side" && e.card.supertype === "Champion" && e.card.type !== "Legend" && e.card.champion === deck.legend?.champion)?.card;
  let championTaken = false;
  for (const { card, count, section } of entries) {
    if (card.type === "Legend" && section !== "side") continue;
    for (let i = 0; i < count; i++) {
      if (section === "side") deck.side.push(card);
      else if (card.type === "Rune") deck.runes.push(card);
      else if (card.type === "Battlefield") deck.battlefields.push(card);
      else if (chosen && card.id === chosen.id && !championTaken) { deck.champion = card; championTaken = true; }
      else deck.main.push(card);
    }
  }
  if (chosen && !championTaken) deck.champion = chosen; // listed only under Champion: with the main deck not counting it
  checkDeck(deck);
  return deck;
}

// The deck building rules (Core Rules 103): main deck at least 40 counting the chosen champion, at most 3 of a name
// (champion included), at most 3 signature cards, 12 runes, 3 different battlefields, everything within the legend.
// The sideboard (Tournament Rules 601.1.c, October 2026): at most 10 main deck cards, the 3 of a name counting both.
const SIDE_MAX = 10;
const sideable = (c) => !["Legend", "Rune", "Battlefield"].includes(c.type) && c.supertype !== "Token";
function checkDeck(d) {
  const p = d.problems, l = d.legend;
  const main = d.champion ? [d.champion, ...d.main] : d.main;
  if (!d.champion) p.push("no chosen champion");
  if (main.length < 40) p.push(`main deck has ${main.length} cards (with the champion), needs at least 40`);
  const names = {};
  const side = d.side || [], inSide = new Set(side.map((c) => c.name));
  for (const c of [...main, ...side.filter(sideable)]) names[c.name] = (names[c.name] || 0) + 1;
  for (const [n, k] of Object.entries(names)) if (k > 3) p.push(`${k} copies of ${n}${inSide.has(n) ? " with the sideboard" : ""} (at most 3)`);
  if (side.length > SIDE_MAX) p.push(`sideboard has ${side.length} cards (at most ${SIDE_MAX})`);
  for (const n of new Set(side.filter((c) => !sideable(c)).map((c) => c.name))) p.push(`${n} can't be in a sideboard`);
  const sigs = main.filter((c) => c.supertype === "Signature").length;
  if (sigs > 3) p.push(`${sigs} signature cards (at most 3)`);
  if (d.runes.length !== 12) p.push(`${d.runes.length} runes (needs 12)`);
  if (d.battlefields.length && d.battlefields.length !== 3) p.push(`${d.battlefields.length} battlefields (needs 3)`);
  if (new Set(d.battlefields.map((c) => c.name)).size < d.battlefields.length) p.push("the same battlefield twice");
  // not a problem at your own table, so not among them
  d.custom = [...new Set([l, ...main, ...d.runes, ...d.battlefields, ...side].filter((c) => c?.custom).map((c) => c.name))];
  if (l) {
    const bad = [...new Set([...main, ...d.runes, ...d.battlefields, ...side.filter(sideable)].filter((c) => !playable(c, l)).map((c) => c.name))];
    for (const n of bad) p.push(BY_NAME.get(n.toLowerCase())?.banned ? `${n} is banned` : `${n} isn't playable with ${l.name}`);
  }
  return d;
}

// The deck as text in the same format readDeck reads (Piltover's text export); a copy in another printing than the
// card's own gets its own line, "2 Fury Rune (OGN-007a)"; a card of your own always says its id
function deckText(d) {
  const count = (list) => {
    const m = new Map();
    for (const [c, p] of list) { const k = `${c.name}${p === c.id && !c.custom ? "" : ` (${p})`}`; m.set(k, (m.get(k) || 0) + 1); }
    return [...m].map(([n, k]) => `${k} ${n}`).join("\n");
  };
  const k = deckCopies(d);
  return [["Legend", k.legend], ["Champion", k.champion], ["MainDeck", k.main],
    ["Battlefields", k.battlefields], ["Runes", k.runes], ["Sideboard", k.side]]
    .filter(([, l]) => l.length).map(([h, l]) => `${h}:\n${count(l)}`).join("\n\n");
}
