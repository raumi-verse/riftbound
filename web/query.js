"use strict";
// The query engine: parsing, filtering, sorting, grouping. No DOM, so test/ can run it in node.
const S = window.SETTINGS;
const { cards: CARDS, sets: SETS, synced, keywords: KW_ICONS = {} } = window.DATA;

const TYPE_ORDER = ["Legend", "Unit", "Spell", "Gear", "Battlefield", "Rune"];
const RARITY_ORDER = ["Common", "Uncommon", "Rare", "Epic", "Showcase", "Promo"];
const SET_ORDER = SETS.map((s) => s.id);
const ROLE_NAMES = ["Legend", "Champion units", "Signatures", "Other cards with the tag"];

// ---------- query language ----------

const FIELDS = {
  n: "name", name: "name",
  t: "type", type: "type",
  st: "super", super: "super", supertype: "super",
  d: "domain", domain: "domain",
  r: "rarity", rarity: "rarity",
  s: "set", set: "set",
  tag: "tag",
  ch: "champion", champ: "champion", champion: "champion",
  o: "text", text: "text",
  kw: "keyword", keyword: "keyword",
  a: "artist", artist: "artist",
  f: "flavour", flavor: "flavour", flavour: "flavour",
  e: "energy", energy: "energy", cost: "energy",
  m: "might", might: "might",
  p: "power", power: "power",
  num: "num", cn: "num",
  id: "id",
  lang: "lang", language: "lang",
  is: "is",
  for: "for", legend: "for",
  own: "own", have: "own",
  ownp: "ownp",
  spare: "spare", spares: "spare",
  sparep: "sparep",
  aside: "aside",
};
const DIRECTIVES = ["sort", "group", "order", "show", "view"];
// has: filters groups (needs group:): keep a group if one of its cards matches. Short forms below,
// anything else in brackets: has:(t:legend d:fury). Card properties are is:.
const HAS_SHORT = { legend: "t:legend", unit: "st:champion t:unit", units: "st:champion t:unit", signature: "st:signature", signatures: "st:signature", banned: "is:banned" };
// for:jinx = cards a deck with that legend may contain: the legend itself, nothing outside its
// domains, signatures only of its champion, no tokens. Champion name or part of the legend's name.
const LEGENDS = CARDS.filter((c) => c.type === "Legend" && !c.gone);
function legendsFor(v) {
  if (v.re) return LEGENDS.filter((l) => v.re.test(l.name));
  const byChamp = LEGENDS.filter((l) => l.champion.toLowerCase() === v.s);
  return byChamp.length ? byChamp : LEGENDS.filter((l) => l.name.toLowerCase().includes(v.s));
}
// What a legend's own text lets in from other domains: "Your deck can have Poro units of any domain." Tags, types,
// Champion and [Keywords] in any mix; with a word that's none of them the rule isn't read.
const ANY_DOMAIN = /\bdecks? (?:can|may) (?:also )?(?:have|include|contain|use|play) (?:any number of )?([^.\n]+?) (?:of|from) (?:any|all|every|other) domains?\b/gi;
const single = (w) => w.toLowerCase().replace(/s$/, "");
const TAGS = new Set(CARDS.flatMap((c) => c.tags || []).map(single));
function anyDomainTest(what) { // "Poro units" -> the test for such a card
  const tests = [];
  let rest = ` ${what.toLowerCase()} `.replace(/\[([^\]]+)\]/g, (_, k) => { tests.push((c) => keywords(c).some((x) => x.toLowerCase() === k)); return " "; });
  for (const t of [...TAGS].sort((a, b) => b.length - a.length)) for (const w of [` ${t} `, ` ${t}s `]) if (rest.includes(w)) {
    rest = rest.replace(w, " ");
    tests.push((c) => (c.tags || []).some((x) => single(x) === t));
  }
  for (const w of rest.split(/\s+/).filter(Boolean).map(single)) {
    if (["unit", "spell", "gear", "battlefield"].includes(w)) tests.push((c) => c.type.toLowerCase() === w);
    else if (w === "champion") tests.push((c) => c.supertype === "Champion");
    else if (w !== "card") return () => false;
  }
  return (c) => c.type !== "Rune" && tests.every((t) => t(c));
}
const deckRules = new Map(); // legend's text -> its tests
function letsIn(l, r) {
  const text = (l.text || "").replace(/↵\n/g, " ");
  if (!deckRules.has(text)) deckRules.set(text, [...text.matchAll(ANY_DOMAIN)].flatMap((m) => m[1].split(/, (?:and |or )?| and | or /)).map(anyDomainTest));
  return deckRules.get(text).some((t) => t(r));
}
function playable(r, l) {
  if (r.type === "Legend") return r.id === l.id;
  if (r.supertype === "Token" || r.banned || r.gone) return false;
  if (r.supertype === "Signature" && r.champion !== l.champion) return false;
  return r.domains.every((d) => l.domains.includes(d)) || letsIn(l, r);
}

// ---------- languages ----------
// The languages cards are printed in, the only list of them: code -> [name, short, the word after is: for copies you
// have in it]. A copy's version is its language and whether it's foil: "" is plain English, "zh-foil" a Chinese foil.
const LANGS = { en: ["English", "EN", "english"], zh: ["Chinese", "中", "chinese"], tc: ["Traditional Chinese", "繁", "traditional"], fr: ["French", "FR", "french"], ko: ["Korean", "한", "korean"] };
// no card of the game is printed in Japanese, only your own can be: known, but in no list, import or export
Object.defineProperty(LANGS, "ja", { value: ["Japanese", "日", "japanese"], enumerable: false });
const verOf = (lang, foil) => [lang in LANGS && lang !== "en" ? lang : "", foil ? "foil" : ""].filter(Boolean).join("-");
const langOf = (ver) => { const l = String(ver || "").split("-")[0]; return l in LANGS ? l : "en"; };
const isFoil = (ver) => String(ver || "").endsWith("foil");
const VERSIONS = Object.fromEntries(Object.entries(LANGS).flatMap(([l, [n]]) => [[verOf(l), n], [verOf(l, true), `${n} foil`]]));
const VER_SHORT = Object.fromEntries(Object.entries(LANGS).flatMap(([l, [, s]]) => [[verOf(l), s], [verOf(l, true), `${s} ✦`]]));
// the languages a printing is printed in: its own only, or English and its langs (sync.py)
const langsOf = (p) => (p.lang ? [p.lang] : ["en", ...Object.keys(p.langs || {})]);
// the languages you collect (settings), and all of them, yours first
const MY_LANGS = (S.languages || ["en", "zh"]).filter((l) => l in LANGS);
const ALL_LANGS = [...new Set([...MY_LANGS, ...Object.keys(LANGS)])];
// A language as people and other tools' exports write it -> its code; null for one that isn't here. OpenRift writes
// SC, TC and KR or "Chinese (Simplified)". Traditional is asked for first: "Chinese (Traditional)" is both.
function langCode(s = "") {
  const w = String(s ?? "").trim().toLowerCase().replace(/[\s_()-]+/g, " ").trim();
  if (!w || /^(en|eng|english)( |$)/.test(w)) return "en";
  if (/^(tc|ct|cht|trad\w*)( |$)|繁|^(zh|chinese) (tw|hk|mo|hant|trad\w*)( |$)/.test(w)) return "tc";
  if (/^(zh|zho|chi|cn|sc|cs|chs|chinese|simplified)( |$)|^(中|简|簡)/.test(w)) return "zh";
  if (/^(fr|fre|fra|french|français|francais)( |$)/.test(w)) return "fr";
  if (/^(ko|kr|kor|korean)( |$)|^한/.test(w)) return "ko";
  return null;
}

// The collection: window.OWNED is a Map printing id -> copies (app.js fills it from the store). own counts the card
// in any printing (own>=3: a playset), ownp the printing itself (ownp>=1 is:alt: the alt arts you have).
const ownedPrint = (id) => (window.OWNED && window.OWNED.get(id)) || 0;
// copies of a printing in versions that pass: OWNED_X has those that aren't plain English
const ownedVers = (id, ok) => {
  const x = Object.entries(window.OWNED_X?.get(id) || {});
  return (ok("") ? ownedPrint(id) - x.reduce((n, [, c]) => n + c, 0) : 0) + x.reduce((n, [v, c]) => n + (ok(v) ? c : 0), 0);
};
const ownedCard = (r) => r.printings.reduce((n, p) => n + ownedPrint(p.id), 0);
// A playset: how many copies of a printing stay in the box (settings' playset). window.KEEPALL: the cards that keep
// every copy, window.ASIDE: printing id -> copies put aside (app.js, from collection.js). spare: copies beyond it,
// put aside or not; aside: those put aside.
const playsetSize = (r) => S.playset?.[r.type] ?? S.playset?.other ?? 3;
const sparePrint = (r, id) => (window.KEEPALL?.has(r.id) ? 0 : Math.max(0, ownedPrint(id) - playsetSize(r)));
const spareCard = (r) => r.printings.reduce((n, p) => n + sparePrint(r, p.id), 0);
const asideCard = (r) => r.printings.reduce((n, p) => n + (window.ASIDE?.get(p.id) || 0), 0);

const IS = {
  // copies you have: foils, and english, chinese, traditional, french, korean
  foil: (r) => r.prints.some((p) => ownedVers(p.id, isFoil) > 0),
  ...Object.fromEntries(Object.entries(LANGS).map(([l, [, , word]]) => [word, (r) => r.prints.some((p) => ownedVers(p.id, (v) => langOf(v) === l) > 0)])),
  owned: (r) => ownedCard(r) > 0,
  missing: (r) => ownedCard(r) === 0,
  spare: (r) => spareCard(r) > 0, // more than a playset of a printing
  playset: (r) => r.prints.some((p) => ownedPrint(p.id) >= playsetSize(r)),
  keep: (r) => !!window.KEEPALL?.has(r.id), // keeps every copy
  alt: (r) => r.prints.some((p) => p.alt),
  overnumbered: (r) => r.prints.some((p) => p.overnumbered),
  promo: (r) => r.prints.some((p) => p.promo),
  sigprint: (r) => r.prints.some((p) => p.signature),
  reprint: (r) => new Set(r.printings.map((p) => p.set)).size > 1,
  token: (r) => r.supertype === "Token",
  custom: (r) => !!r.custom, // your own (custom.js)
  legend: (r) => r.type === "Legend",
  champion: (r) => r.supertype === "Champion", // champion units
  signature: (r) => r.supertype === "Signature",
  linked: (r) => !!r.champion, // belongs to a champion (legend, units, signatures, tagged cards)
  banned: (r) => !!r.banned,
  errata: (r) => !!r.errata,
  ruling: (r) => !!window.RULED?.has(r.id), noted: (r) => !!window.RULED?.has(r.id), // you wrote a ruling down
  landscape: (r) => r.landscape,
};
// the ones that change with your collection
const IS_MINE = ["owned", "missing", "foil", ...Object.values(LANGS).map(([, , word]) => word), "spare", "playset", "keep"];
const NUMERIC = new Set(["energy", "might", "power", "num", "own", "ownp", "spare", "sparep", "aside"]);
const RANGE = /^(\d+)(?:\.\.|-)(\d+)$/; // e:2..4, e:2-4
const ID_RANGE = /^([a-z]+)-(\d+)\.\.(?:([a-z]+)-)?(\d+)$/; // id:ogn-270..280, id:ogn-270..ogn-280
// a number value the op can take: 3, 2.5, 7+ and ranges only with : = !=
const numOk = (x, op) => /^\d+\+$|^\d+(\.\.|-)\d+$/.test(x) ? [":", "=", "!="].includes(op) && !(x.endsWith("+") && op === "!=") : x !== "" && !Number.isNaN(Number(x));
const TERM = /([a-z]+)(!=|<=|>=|:|=|<|>)("[^"]*"?|\/(?:\\.|[^/])*\/?|[^\s()]*)/y;

function parseValue(v) {
  if (v.length > 1 && v[0] === "/") {
    const body = v.endsWith("/") ? v.slice(1, -1) : v.slice(1);
    return { re: new RegExp(body, "i"), shown: `/${body}/` };
  }
  if (v[0] === '"') v = v.replace(/^"|"$/g, "");
  return { s: v.toLowerCase(), shown: v };
}

// q[j] is "(": the text up to its ")" and the index after it
function bracket(q, j) {
  let depth = 0, k = j;
  for (; k < q.length; k++) { if (q[k] === "(") depth++; else if (q[k] === ")" && --depth === 0) break; }
  return [q.slice(j + 1, k), k + 1];
}

// A card query inside a field, judged against all cards: for:( … ) the legends it matches,
// champ:( … ) the champions that have a card it matches.
const SUBQUERY = /(for|legend|ch|champ|champion)(!=|:|=)\(/y;
function subquery(f, raw, errors) {
  const sub = tokenize(raw);
  errors.push(...sub.errors);
  if (sub.has.length || Object.keys(sub.dirs).length) errors.push(`${f}:( … ) only takes card terms, no has:, sort:, group: …`);
  const tree = parse(sub.toks);
  if (f === "for") return { legends: FOLDED.filter((r) => r.type === "Legend" && test(tree, r)) };
  return { champs: new Set(FOLDED.filter((r) => r.champion && test(tree, r)).map((r) => r.champion)) };
}

function tokenize(q) {
  const toks = [], dirs = {}, errors = [], has = [];
  let i = 0, start = 0, open = null;
  // every term knows where it stands in the query (at: [start, end]), so a chip can take it out again
  const push = toks.push.bind(toks);
  toks.push = (t) => { if (t.k === "term") open = t.at = [start, start]; return push(t); };
  while (i < q.length) {
    if (open) { open[1] = i; open = null; }
    start = i;
    const c = q[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "(" || c === ")") { toks.push({ k: c }); i++; continue; }
    if (c === "-" && q[i + 1] && !/\s/.test(q[i + 1])) { toks.push({ k: "not" }); i++; continue; }
    const hm = /has([:=])/y;
    hm.lastIndex = i;
    if (hm.exec(q)) {
      // has:legend or has:( … ): a group filter, kept out of the card query
      let j = hm.lastIndex, raw;
      if (q[j] === "(") {
        [raw, i] = bracket(q, j);
      } else {
        raw = q.slice(j).match(/^[^\s()]*/)[0];
        i = j + raw.length;
        raw = HAS_SHORT[raw.toLowerCase()] || (raw ? (errors.push(`has:${raw}? use has:legend, unit, signature, banned or has:( … )`), "") : "");
      }
      const neg = toks.length && toks[toks.length - 1].k === "not" ? !!toks.pop() : false;
      const sub = tokenize(raw);
      errors.push(...sub.errors);
      if (raw) has.push({ neg, tree: parse(sub.toks), shown: raw });
      continue;
    }
    SUBQUERY.lastIndex = i;
    const sm = SUBQUERY.exec(q);
    if (sm) {
      const f = FIELDS[sm[1]], [raw, end] = bracket(q, SUBQUERY.lastIndex - 1);
      i = end;
      const t = { k: "term", f, op: sm[2], v: { shown: `(${raw})` }, ...subquery(f, raw, errors) };
      const found = f === "for" ? t.legends.map((l) => l.name) : [...t.champs];
      if (!found.length) errors.push(`no ${f === "for" ? "legend" : "champion"} matches ${f}:(${raw})`);
      else t.v.shown += found.length <= 3 ? `: ${found.join(" / ")}` : `: ${found.length} ${f === "for" ? "legends" : "champions"}`;
      toks.push(t);
      continue;
    }
    TERM.lastIndex = i;
    const m = TERM.exec(q);
    if (m && (FIELDS[m[1]] || DIRECTIVES.includes(m[1]))) {
      i = TERM.lastIndex;
      const [, f, op, raw] = m;
      if (DIRECTIVES.includes(f)) { dirs[f] = raw.toLowerCase(); continue; }
      try {
        const t = { k: "term", f: FIELDS[f], op, v: parseValue(raw), src: m[0] };
        const bad = !t.v.re && (NUMERIC.has(t.f) ? !t.v.s.split("|").every((x) => numOk(x, op))
          : t.f === "id" && t.v.s.split("|").some((x) => x.includes("..") && !(ID_RANGE.test(x) && [":", "="].includes(op))));
        if (bad) {
          // m> or m>(…) would otherwise compare with Number("") = 0
          errors.push(t.f === "id" ? `${m[0]}? an id range is like id:ogn-270..280`
            : `${m[0]}${q[i] === "(" ? "(" : ""}? ${f}${op} needs a number, e.g. ${f}${op === ":" ? ":3, :2..4" : op + "3"}`);
          if (toks.length && toks[toks.length - 1].k === "not") toks.pop();
          continue;
        }
        // a|b|c: any of them
        if (!t.v.re && t.v.s.includes("|")) t.alts = t.v.s.split("|").filter(Boolean).map((s) => ({ s, shown: s }));
        if (t.f === "lang" && !t.v.re) for (const x of t.alts || [t.v]) if (!langCode(x.s) || !x.s) errors.push(`no language "${x.shown}" (${Object.keys(LANGS).join(", ")})`);
        if (t.f === "for") {
          t.legends = [...new Set((t.alts || [t.v]).flatMap(legendsFor))];
          if (!t.legends.length) errors.push(`no legend matches "${t.v.shown}"`);
          else t.v.shown = t.legends.map((l) => l.name).join(" / ");
        }
        toks.push(t);
      }
      catch (e) { errors.push(`bad regex in ${m[0]}`); }
      continue;
    }
    if (m) {
      errors.push(`unknown field "${m[1]}"`);
      i = TERM.lastIndex;
      continue;
    }
    let word;
    const rest = q.slice(i);
    const qm = rest.match(/^"[^"]*"?/) || rest.match(/^\/(?:\\.|[^/])*\/?/) || rest.match(/^[^\s()]+/);
    word = qm[0];
    i += word.length;
    if (word.toLowerCase() === "or") { toks.push({ k: "or" }); continue; }
    if (word.toLowerCase() === "and") continue;
    try { toks.push({ k: "term", f: "any", op: ":", v: parseValue(word), src: word }); }
    catch (e) { errors.push(`bad regex ${word}`); }
  }
  if (open) open[1] = i;
  return { toks, dirs, errors, has };
}

// expr = and ("or" and)* ; and = unary+ ; unary = "-" unary | "(" expr ")" | term
function parse(toks) {
  let i = 0;
  const peek = () => toks[i];
  function expr() {
    const parts = [and()];
    while (peek() && peek().k === "or") { i++; parts.push(and()); }
    return parts.length === 1 ? parts[0] : { or: parts };
  }
  function and() {
    const parts = [];
    while (peek() && peek().k !== "or" && peek().k !== ")") parts.push(unary());
    return { and: parts };
  }
  function unary() {
    const t = toks[i++];
    if (t.k === "not") return peek() ? { not: unary() } : { and: [] };
    if (t.k === "(") { const e = expr(); if (peek() && peek().k === ")") i++; return e; }
    return t;
  }
  const e = expr();
  while (i < toks.length) i++; // stray ")" are ignored
  return e;
}

function keywords(r) {
  return r._kw || (r._kw = [...new Set([...r.alltext.matchAll(/\[([A-Za-z][A-Za-z -]*?)(?: \d+)?(?: ?:rb_\w+?:)*\]/g)].map((m) => m[1].toLowerCase()))]);
}

function fieldValues(r, f) {
  switch (f) {
    case "name": return [r.name];
    case "type": return [r.type];
    case "super": return [r.supertype || ""];
    case "rarity": return r.prints.map((p) => p.rarity);
    case "set": return [...r.prints.map((p) => p.set), ...(r.custom && r.code ? [r.code] : [])];
    case "tag": return r.tags;
    case "champion": return [r.champion || ""];
    case "text": return [r.alltext];
    case "keyword": return keywords(r);
    case "artist": return r.prints.map((p) => p.artist || "");
    case "flavour": return [r.flavour || ""];
    case "any": return [r.name, r.alltext, r.champion || ""];
  }
}

const EXACT = new Set(["champion", "set"]);
function strMatch(vals, op, v, f) {
  const hit = (x) => {
    if (v.re) return v.re.test(x);
    x = x.toLowerCase();
    return op === ":" && !EXACT.has(f) ? x.includes(v.s) : x === v.s;
  };
  const any = vals.some(hit);
  return op === "!=" ? !any : any;
}

function numMatch(x, op, v) {
  if (x != null && (op === ":" || op === "=") && /^\d+\+$/.test(v.s)) return x >= parseInt(v.s); // e:7+
  const rg = v.s.match(RANGE);
  if (rg) return x != null && (x >= +rg[1] && x <= +rg[2]) !== (op === "!=");
  const n = Number(v.s);
  if (x == null || Number.isNaN(n)) return false;
  switch (op) {
    case ":": case "=": return x === n;
    case "!=": return x !== n;
    case "<": return x < n;
    case "<=": return x <= n;
    case ">": return x > n;
    case ">=": return x >= n;
  }
}

// id:ogn-007 is that printing and its variants (OGN-007a, OGN-007-Worlds), id= exactly, id:ogn-270..280 a range
function idMatch(r, op, v) {
  const ids = r.prints.map((p) => p.id.toLowerCase());
  if (v.re) return ids.some((id) => v.re.test(id));
  const rg = v.s.match(ID_RANGE);
  const hit = rg ? (id) => { const m = id.match(/^([a-z]+)-(\d+)/); return !!m && m[1] === rg[1] && (!rg[3] || rg[3] === rg[1]) && +m[2] >= +rg[2] && +m[2] <= +rg[4]; }
    : op === ":" ? (id) => id === v.s || (id.startsWith(v.s) && !/\d/.test(id[v.s.length]))
    : (id) => id === v.s;
  return ids.some(hit) !== (op === "!=");
}

function domainMatch(r, op, v) {
  if (v.re) return r.domains.some((d) => v.re.test(d));
  const want = v.s.split(/[,+]/).filter(Boolean);
  if (want.some((w) => w === "colorless" || w === "none")) return r.domains.length === 0;
  const names = want.map((w) => S.domainOrder.find((d) => d.toLowerCase().startsWith(w)) || w);
  const has = (d) => r.domains.includes(d);
  switch (op) {
    case ":": return names.every(has);
    case "=": return names.length === r.domains.length && names.every(has);
    case "!=": return !(names.length === r.domains.length && names.every(has));
    case "<=": return r.domains.every((d) => names.includes(d));
    case ">=": return names.every(has);
    default: return false;
  }
}

function test(node, r) {
  if (node.or) return node.or.some((n) => test(n, r));
  if (node.and) return node.and.every((n) => test(n, r));
  if (node.not) return !test(node.not, r);
  const { f, op, v } = node;
  if (f === "for") return node.legends.some((l) => playable(r, l)) !== (op === "!=");
  if (node.champs) return node.champs.has(r.champion) !== (op === "!=");
  if (node.alts) {
    const neg = op === "!=";
    const any = node.alts.some((a) => test({ ...node, op: neg ? "=" : op, v: a, alts: null }, r));
    return neg ? !any : any;
  }
  if (f === "energy" || f === "might" || f === "power") return numMatch(r[f], op, v);
  if (f === "num") return r.prints.some((p) => numMatch(p.num, op, v));
  if (f === "own") return numMatch(ownedCard(r), op, v);
  if (f === "ownp") return r.prints.some((p) => numMatch(ownedPrint(p.id), op, v));
  if (f === "spare") return numMatch(spareCard(r), op, v);
  if (f === "sparep") return r.prints.some((p) => numMatch(sparePrint(r, p.id), op, v));
  // printed in that language, by its code or any of its names
  if (f === "lang") return r.prints.some((p) => langsOf(p).some((l) => (v.re ? v.re.test(l) || v.re.test(LANGS[l][0]) : l === langCode(v.s)))) !== (op === "!=");
  if (f === "aside") return numMatch(asideCard(r), op, v);
  if (f === "id") return idMatch(r, op, v);
  if (f === "domain") return domainMatch(r, op, v);
  if (f === "is") { const fn = IS[v.s]; return fn ? (op === "!=" ? !fn(r) : fn(r)) : false; }
  if (["<", "<=", ">", ">="].includes(op)) return false;
  return strMatch(fieldValues(r, f), op, v, f);
}

// ---------- sorting and grouping ----------

const domainKey = (r) => r.domains.length ? r.domains.map((d) => S.domainOrder.indexOf(d)).concat([99]) : [99];
// The order in the box: [pile, …]. Pile 0 is settings' fileOrder; 1 the legends by domain, each champion's legends
// followed by that champion's signatures; 2 the battlefields.
const FILE_PILES = ["", "Legends", "Battlefields"];
const filePile = (r) => r.type === "Battlefield" ? 2 : r.type === "Legend" || (r.supertype === "Signature" && r.champion) ? 1 : 0;
const firstLegend = new Map();
for (const l of [...LEGENDS].sort((a, b) => cmp(domainKey(a), domainKey(b)) || cmp(a.id, b.id))) if (!firstLegend.has(l.champion)) firstLegend.set(l.champion, l);
// The order of the box and of the default sort: your own (a "pref" record, set on the page, synced) or settings'.
const ORDER_KEYS = ["domain", "rarity", "energy", "might", "power", "type", "set", "num", "name", "champion"];
const fileOrder = () => (typeof STORE !== "undefined" && STORE.get("pref", "order")?.fileOrder) || S.fileOrder || "domain,set,rarity,name";
// the usual orders, and how they're called
const ORDERS = [["domain,set,rarity,name", "Domain, set, rarity, name"], ["domain,rarity,energy,power,set,num", "Domain, rarity, energy, power, set"], ["domain,energy,name", "Domain, energy, name"],
  ["set,num", "Set and number"], ["rarity,domain,energy,name", "Rarity, domain, energy"], ["type,energy,name", "Type, energy, name"], ["name", "Name"]];
const orderText = (spec = fileOrder()) => ORDERS.find(([v]) => v === spec)?.[1] || spec.split(",").join(", ").replace(/^./, (c) => c.toUpperCase());
function fileKey(r) {
  const pile = filePile(r), plain = fileOrder().split(",").map((k) => SORT_KEYS[k.trim()]?.(r) ?? 0);
  const legend = pile === 1 && firstLegend.get(r.champion);
  return [pile, legend ? domainKey(legend) : [], legend ? legend.champion : "", legend && r.type !== "Legend" ? 1 : 0, ...plain, r.p.id];
}
const SORT_KEYS = {
  name: (r) => r.name.toLowerCase(),
  energy: (r) => r.energy ?? Infinity, e: (r) => r.energy ?? Infinity,
  might: (r) => r.might ?? Infinity, m: (r) => r.might ?? Infinity,
  power: (r) => r.power ?? Infinity, p: (r) => r.power ?? Infinity,
  type: (r) => TYPE_ORDER.indexOf(r.type),
  domain: domainKey, d: domainKey,
  rarity: (r) => RARITY_ORDER.indexOf(r.p.rarity),
  set: (r) => SET_ORDER.indexOf(r.p.set),
  num: (r) => [SET_ORDER.indexOf(r.p.set), r.p.num ?? 0],
  champion: (r) => r.champion ? r.champion.toLowerCase() : "￿",
  role: (r) => r.role ?? 9,
  file: fileKey,
  own: (r) => ownedCard(r),
  ownp: (r) => ownedPrint(r.p.id),
  spare: (r) => spareCard(r),
  aside: (r) => asideCard(r),
};

function cmp(a, b) {
  if (Array.isArray(a)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const c = cmp(a[i] ?? -1, b[i] ?? -1);
      if (c) return c;
    }
    return 0;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

function sorter(spec, errors, table = SORT_KEYS) {
  const keys = spec.split(",").filter(Boolean).map((k) => {
    const desc = k.startsWith("-");
    const name = k.replace(/^-/, "");
    if (!table[name]) { errors.push(`unknown sort key "${name}"`); return null; }
    return { fn: table[name], desc };
  }).filter(Boolean);
  return (a, b) => {
    for (const { fn, desc } of keys) {
      const c = cmp(fn(a), fn(b));
      if (c) return desc ? -c : c;
    }
    return 0;
  };
}

const GROUPS = {
  champion: { key: (r) => r.champion || "", label: (k) => k || "No champion", order: (k) => [k ? 0 : 1, k] },
  type: { key: (r) => r.type, label: (k) => k, order: (k) => TYPE_ORDER.indexOf(k) },
  domain: { key: (r) => r.domains.join(" + ") || "Colorless", label: (k) => k, order: (k) => domainKey({ domains: k === "Colorless" ? [] : k.split(" + ") }) },
  set: { key: (r) => r.p.set, label: (k) => SETS.find((s) => s.id === k)?.name || k, order: (k) => SET_ORDER.indexOf(k) },
  rarity: { key: (r) => r.p.rarity, label: (k) => k, order: (k) => RARITY_ORDER.indexOf(k) },
};

// ---------- running a query ----------

function rows(expand) {
  if (!expand) return CARDS.map((c) => ({ ...c, prints: c.printings, p: c.printings[0] }));
  return CARDS.flatMap((c) => c.printings.map((p) => ({ ...c, prints: [p], p, rarity: p.rarity })));
}
const FOLDED = rows(false), EXPANDED = rows(true), FOLDED_BY_ID = new Map(FOLDED.map((r) => [r.id, r]));

const RUNES_TOO = new RegExp(`rune|basic|\\bid[:=]|\\bs(et)?[:=]|\\bis[:=](owned|missing|spare|foil|${Object.values(LANGS).map(([, , word]) => word).join("|")})|\\b(own|spare)p[:=<>!]`, "i");
// your own cards only when asked for: by the search, or custom: true (the filter bar's Custom, a deck that has some)
const CUSTOM_TOO = /\bcustom\b|\bcus\b/i;
// or by the code of a set of your own, unless a real one has it too: set:rum
const ownSet = (q) => [...q.matchAll(/\bs(?:et)?[:=]"?([\p{L}\d]+)/giu)].some(([, x]) => !SETS.some((s) => s.id.toLowerCase() === x.toLowerCase()) && CARDS.some((c) => c.custom && c.code?.toLowerCase() === x.toLowerCase()));
function run(q, view = S.view, { custom = false } = {}) {
  const { toks, dirs, errors, has } = tokenize(q.trim() || S.defaultQuery);
  const tree = parse(toks);
  const expand = dirs.show ? dirs.show.startsWith("print") : !S.foldPrintings;
  // judged per printing; folded, a card shows its first printing that matches (r:showcase shows the showcase art)
  let all = EXPANDED;
  // tokens and runes only when asked for; runes also in a set or your collection, which count them (collection.html)
  const mine = CUSTOM_TOO.test(q) || ownSet(q), runes = RUNES_TOO.test(q) || mine, tokens = /token|\bid[:=]/i.test(q) || mine;
  all = all.filter((r) => !r.custom || (!r.gone && (custom || mine)));
  if (S.hideTokensAndRunes) all = all.filter((r) => (tokens || r.supertype !== "Token") && (runes || r.type !== "Rune"));
  let list = all.filter((r) => test(tree, r));
  if (!expand) {
    const seen = new Set();
    list = list.filter((r) => !seen.has(r.id) && seen.add(r.id)).map((r) => ({ ...FOLDED_BY_ID.get(r.id), p: r.p }));
  }

  const group = dirs.group && GROUPS[dirs.group] ? dirs.group : null;
  if (dirs.group && !group) errors.push(`can't group by "${dirs.group}" (champion, type, domain, set, rarity)`);
  if (has.length && !group) errors.push("has: filters groups, add group:champion (or another group:)");
  if (has.length && group) {
    // judged on the whole group, not only the cards the rest of the query left
    const g = GROUPS[group], members = new Map();
    for (const r of all) {
      const k = g.key(r);
      if (!members.has(k)) members.set(k, []);
      members.get(k).push(r);
    }
    const keep = new Set([...members].filter(([k, rs]) => (group !== "champion" || k) &&
      has.every((h) => rs.some((r) => test(h.tree, r)) !== h.neg)).map(([k]) => k));
    list = list.filter((r) => keep.has(g.key(r)));
  }
  let spec = dirs.sort || S.defaultSort;
  if (group === "champion") spec = "role," + (dirs.sort || S.championSort);
  list.sort(sorter(spec, errors));

  let sections = [{ label: null, rows: list }];
  if (group) {
    const g = GROUPS[group], by = new Map();
    for (const r of list) {
      const k = g.key(r);
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(r);
    }
    sections = [...by.keys()].sort((a, b) => cmp(g.order(a), g.order(b))).map((k) => ({ key: k, label: g.label(k), rows: by.get(k), group }));
    if (dirs.order) {
      // order: sorts the groups: by name, by size, or by any card key of the group's first card
      // (in group:champion that's the legend, so order:domain sorts champions by their legend's domains)
      const table = { name: (s) => s.label.toLowerCase(), count: (s) => s.rows.length };
      for (const [k, fn] of Object.entries(SORT_KEYS)) table[k] ??= (s) => fn(s.rows[0]);
      const by = sorter(dirs.order, errors, table);
      const last = (s) => (s.group === "champion" && !s.key ? 1 : 0); // "No champion" stays at the end
      sections.sort((a, b) => last(a) - last(b) || by(a, b));
    }
  }
  return { sections, count: list.length, tree, has, dirs, errors, view: dirs.view || view };
}

// ---------- stats of the results ----------
// Energy and might only count where the card has them (the data says 0 elsewhere), each card once.

const HAS_STAT = { energy: (r) => !["Legend", "Battlefield", "Rune"].includes(r.type), might: (r) => /Unit/.test(r.type) };
function stats(list) {
  const seen = new Set(), cards = list.filter((r) => !seen.has(r.id) && seen.add(r.id));
  const out = {};
  for (const [f, has] of Object.entries(HAS_STAT)) {
    const xs = cards.filter(has).map((r) => r[f]).filter((x) => x != null).sort((a, b) => a - b);
    if (!xs.length) continue;
    const mid = xs.length >> 1;
    out[f] = { n: xs.length, min: xs[0], max: xs.at(-1), avg: xs.reduce((a, b) => a + b, 0) / xs.length,
      median: xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2 };
  }
  return out;
}

// ---------- exporting the results ----------
// exportList(run(q), kind): the shown rows in page order. names: each name once; ids: the shown printings;
// link: a query for exactly those printings; csv: a spreadsheet, energy and might only where the card has them.

const OWN_VERSIONS = Object.keys(VERSIONS).filter(Boolean); // all but plain English, which is own less these
const CSV_COLS = ["name", "id", "set", "num", "rarity", "type", "supertype", "domains", "energy", "might", "power", "champion", "artist", "own", ...OWN_VERSIONS, "spare", "aside"];
const csvCell = (x) => (x = x == null ? "" : String(x), /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
function exportList(res, kind) {
  const rows = res.sections.flatMap((s) => s.rows);
  if (kind === "names") return uniq0(rows.map((r) => r.name)).join("\n");
  if (kind === "ids") return rows.map((r) => r.p.id).join("\n");
  if (kind === "link") return [`id=${rows.map((r) => r.p.id).join("|")}`, ...Object.entries(res.dirs).map(([k, v]) => `${k}:${v}`)].join(" ");
  return [CSV_COLS, ...rows.map((r) => [r.name, r.p.id, r.p.set, r.p.num, r.p.rarity, r.type, r.supertype, r.domains.join("+"),
    HAS_STAT.energy(r) ? r.energy : null, HAS_STAT.might(r) ? r.might : null, r.power, r.champion, r.p.artist, ownedPrint(r.p.id), ...OWN_VERSIONS.map((k) => window.OWNED_X?.get(r.p.id)?.[k] || 0),
    sparePrint(r, r.p.id), window.ASIDE?.get(r.p.id) || 0])]
    .map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
const uniq0 = (xs) => [...new Set(xs)]; // in order

// ---------- query terms for the filter bar ----------
// The filter bar's buttons only write terms into the query (the query stays the one truth) and show what's in it.
// Each control owns the first top-level term of its field, e.g. d:fury|chaos or e:2|3|8+.

const TERM_FIELDS = {
  domain: ["d|domain", "<=|=|:"], energy: ["e|energy|cost", "=|:"], type: ["t|type", "=|:"],
  rarity: ["r|rarity", "=|:"], set: ["s|set", "=|:"], keyword: ["kw|keyword", "=|:"], for: ["for|legend", "=|:"],
  sort: ["sort", ":"], group: ["group", ":"],
};
const termRe = (key) => new RegExp(`(^|\\s)(${TERM_FIELDS[key][0]})(${TERM_FIELDS[key][1]})("[^"]*"|[^\\s()"]+)(?=\\s|$)`, "gi");
function readTerm(q, key) {
  const m = termRe(key).exec(q);
  return m ? { op: m[3], raw: m[4].replace(/^"|"$/g, "").toLowerCase() } : null;
}
// the query without the text at [a, b] (a term, and a "-" right before it); "( or x)" and the like tidied up
function dropSpan(q, a, b) {
  let s = q.slice(0, a).replace(/-$/, "") + " " + q.slice(b);
  for (let k = 0; k < 4; k++) s = s.replace(/\(\s*or\s+/gi, "(").replace(/\s+or\s*\)/gi, ")").replace(/(^|\s)or\s+or(\s|$)/gi, "$1or$2").replace(/^\s*or\s+|\s+or\s*$/gi, "").replace(/-?\(\s*\)/g, "");
  return s.replace(/\s{2,}/g, " ").trim();
}
function writeTerm(q, key, term) {
  q = q.replace(termRe(key), "$1").replace(/\s{2,}/g, " ").trim();
  return term ? `${q} ${term}`.trim() : q;
}

const DOMAINS = S.domainOrder.map((d) => d.toLowerCase());

// mode: any d:fury|chaos · all d:fury,chaos · within d<=fury,chaos; a single domain keeps the given mode
function readDomains(q, fallbackMode = "any") {
  const t = readTerm(q, "domain");
  if (!t) return { mode: fallbackMode, vals: [] };
  const mode = t.op === "<=" ? "within" : t.raw.includes(",") ? "all" : t.raw.includes("|") ? "any" : fallbackMode;
  return { mode, vals: t.raw.split(/[,|+]/).filter(Boolean).map((w) => w === "none" ? "colorless" : DOMAINS.find((d) => d.startsWith(w)) || w) };
}
function writeDomains(q, mode, vals) {
  if (!vals.length) return writeTerm(q, "domain", "");
  return writeTerm(q, "domain", mode === "within" ? `d<=${vals.join(",")}` : `d:${vals.join(mode === "all" ? "," : "|")}`);
}
const readList = (q, key) => readTerm(q, key)?.raw.split("|").filter(Boolean) || [];
const quoteVal = (v) => /[\s|]/.test(v) ? `"${v}"` : v;

// ---------- suggestions while typing ----------
// suggest(q, caret) → { from, to, items: [{ insert, label, hint }] } for the term at the caret: field names for
// a bare word, values after "field:". Also inside a subquery's or has:'s brackets.

const FIELD_HINTS = [
  ["t:", "type"], ["st:", "supertype"], ["d:", "domain"], ["e:", "energy"], ["m:", "might"], ["p:", "power"],
  ["champ:", "champion"], ["for:", "playable with a legend"], ["tag:", "tag"], ["o:", "rules text"], ["kw:", "keyword"],
  ["own:", "copies you have (any printing)"], ["ownp:", "copies of this printing"],
  ["spare:", "copies beyond a playset"], ["sparep:", "of this printing"], ["aside:", "copies put aside"], ["lang:", "printed in a language"],
  ["r:", "rarity"], ["set:", "set"], ["a:", "artist"], ["f:", "flavour text"], ["n:", "name"], ["num:", "collector number"], ["id:", "printing id"],
  ["is:", "card property"], ["has:", "groups with such a card"], ["sort:", "sort the cards"], ["group:", "group by"],
  ["order:", "order the groups"], ["show:", "show:printings"], ["view:", "grid or list"],
];
const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
const lazy = (fn) => { let v; return () => (v ??= fn()); };
const VALUES = {
  type: lazy(() => TYPE_ORDER.map((t) => [t.toLowerCase()])),
  super: () => [["champion"], ["signature"], ["token"], ["basic"]],
  domain: () => [...DOMAINS, "colorless"].map((d) => [d]),
  rarity: () => RARITY_ORDER.slice(0, 5).map((r) => [r.toLowerCase()]),
  set: () => SETS.map((s) => [s.id.toLowerCase(), s.name]),
  tag: lazy(() => uniq(CARDS.flatMap((c) => c.tags)).map((t) => [t])),
  champion: lazy(() => uniq(CARDS.map((c) => c.champion)).map((c) => [c])),
  keyword: lazy(() => uniq(CARDS.flatMap(keywords)).map((k) => [k])),
  for: lazy(() => [...uniq(LEGENDS.map((l) => l.champion)).map((c) => [c, "champion"]), ...LEGENDS.map((l) => [l.name, "legend"])]),
  is: () => Object.keys(IS).map((k) => [k]),
  lang: () => ALL_LANGS.map((l) => [l, LANGS[l][0]]),
  artist: lazy(() => uniq(CARDS.flatMap((c) => c.printings.map((p) => p.artist))).map((a) => [a])),
  name: lazy(() => uniq(CARDS.map((c) => c.name)).map((n) => [n])),
  has: () => Object.keys(HAS_SHORT).filter((k) => !k.endsWith("s")).map((k) => [k]),
  sort: () => ["name", "energy", "might", "power", "type", "domain", "rarity", "set", "num", "champion", "role", "own", "ownp", "spare", "aside"].map((k) => [k]),
  order: () => ["name", "count", "energy", "might", "domain", "type", "rarity", "set"].map((k) => [k]),
  group: () => Object.keys(GROUPS).map((k) => [k]),
  show: () => [["printings"]],
  view: () => [["grid"], ["list"]],
};
const SEPARATORS = { domain: /[,|+]/, sort: /,/, order: /,/ }; // other fields: a|b

function rank(list, part, max = 10, prefixOnly = false) {
  const p = part.toLowerCase(), pre = [], mid = [];
  for (const it of list) {
    const k = it.match.toLowerCase();
    if (k.startsWith(p)) pre.push(it); else if (p && !prefixOnly && k.includes(p)) mid.push(it);
  }
  return pre.concat(mid).slice(0, max);
}

function suggest(q, caret = q.length) {
  // the term starts after the last space or "(" outside quotes
  let from = 0, inQuote = false;
  for (let i = 0; i < caret; i++) {
    if (q[i] === '"') inQuote = !inQuote;
    else if (!inQuote && (q[i] === " " || q[i] === "(")) from = i + 1;
  }
  if (q[from] === "-") from++;
  const to = caret + (inQuote ? 0 : q.slice(caret).match(/^[^\s()"]*/)[0].length);
  const token = q.slice(from, to);
  const none = { from, to, items: [] };
  const m = token.match(/^([a-z]+)(!=|<=|>=|:|=|<|>)(.*)$/i);
  if (m) {
    const key = m[1].toLowerCase() === "has" ? "has" : FIELDS[m[1].toLowerCase()] || (DIRECTIVES.includes(m[1].toLowerCase()) && m[1].toLowerCase());
    if (!key || !VALUES[key] || m[3].startsWith("/") || m[3].startsWith("(")) return none;
    const raw = m[3].replace(/^"/, "").replace(/"$/, "");
    const sep = SEPARATORS[key] || /\|/;
    const cut = raw.split("").reduce((last, ch, i) => (sep.test(ch) ? i + 1 : last), 0);
    let pre = raw.slice(0, cut), part = raw.slice(cut), neg = "";
    if ((key === "sort" || key === "order") && part.startsWith("-")) { neg = "-"; part = part.slice(1); }
    const items = rank(VALUES[key]().map(([v, hint]) => ({ match: v, hint })), part).map(({ match: v, hint }) => {
      const val = pre + neg + v;
      return { insert: `${m[1]}${m[2]}${/[\s,]/.test(val) && !SEPARATORS[key] ? `"${val}"` : val}`, label: v, hint };
    }).filter((it) => it.insert.toLowerCase() !== token.toLowerCase());
    return { from, to, items };
  }
  if (!/^[a-z]+$/i.test(token)) return none;
  const items = rank(FIELD_HINTS.flatMap(([f, hint]) => [{ match: f, hint }, { match: hint, f, hint }]), token, 20, true)
    .map((it) => ({ insert: it.f || it.match, label: it.f || it.match, hint: it.hint }));
  const seen = new Set();
  return { from, to, items: items.filter((it) => !seen.has(it.insert) && seen.add(it.insert)).slice(0, 8) };
}
