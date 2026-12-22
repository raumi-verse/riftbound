// Quick entry and pasted lists for the collection: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const ctx = vm.createContext({ console });
ctx.window = ctx;
for (const f of ["web/settings.js", "web/cards.js", "web/query.js", "web/store.js", "web/deck.js", "web/collection.js"]) vm.runInContext(readFileSync(new URL(f, root), "utf8"), ctx, { filename: f });
const G = (n) => vm.runInContext(n, ctx);
const parseEntry = G("parseEntry"), parseBulk = G("parseBulk"), COLL = G("COLL"), encodeDeckCode = G("encodeDeckCode"), readDeck = G("readDeck");
const plain = (x) => JSON.parse(JSON.stringify(x));
const entry = (s, last) => { const e = parseEntry(s, last); return e.error != null ? e.error : `${e.id} ${e.n}`; };

test("quick entry", () => {
  assert.equal(entry("ogn 7"), "OGN-007 1");
  assert.equal(entry("OGN-007"), "OGN-007 1");
  assert.equal(entry("ogn-7a"), "OGN-007a 1");
  assert.equal(entry("ogn7 3"), "OGN-007 3");
  assert.equal(entry("ogn 7 x3"), "OGN-007 3");
  assert.equal(entry("OGN-007x3"), "OGN-007 3");
  assert.equal(entry("3x ogn 7"), "OGN-007 3");
  assert.equal(entry("sfd r1"), "SFD-R01 1");
  assert.equal(entry("sfd r01 -1"), "SFD-R01 -1");
  assert.equal(entry("-ogn 7"), "OGN-007 -1");
  assert.equal(entry("ogn 300*"), "OGN-300* 1");
  assert.equal(entry("ogn 300s"), "OGN-300* 1");
  assert.equal(entry("7", "OGN"), "OGN-007 1");
  assert.equal(entry("7 2", "OGN"), "OGN-007 2");
  assert.equal(entry("unl-001-nexus"), "UNL-001-Nexus 1"); // a promo sharing its code with the plain card
  assert.equal(entry("ogn-151b-nexus"), "OGN-151b 1"); // an id from before (DATA.aliases): the printing it is now
  assert.match(entry("7"), /which set/);
  assert.match(entry("xyz 7"), /no set XYZ/);
  assert.match(entry("ogn 888"), /no card OGN 888/);
  assert.match(entry("hello world"), /e\.g\./);
});

test("pasted lists: quick entries, ids, names, headers, printing hints", () => {
  const r = plain(parseBulk("# my binder\nogn 7 2\n8\nOGN-007a\n2 Jinx, Demolitionist\nBlazing Scorcher x2\nMainDeck:\n1 Jinx, Demolitionist (OGN-030a)\nnope nope"));
  const by = Object.fromEntries(r.items.map((i) => [i.id, i.n]));
  assert.equal(by["OGN-007"], 2);
  assert.equal(by["OGN-008"], 1); // the set of the line before
  assert.equal(by["OGN-007a"], 1);
  assert.equal(by["OGN-030"], 2);
  assert.equal(by["OGN-030a"], 1);
  assert.equal(r.items.find((i) => i.card.name === "Blazing Scorcher").n, 2);
  assert.deepEqual(r.problems, ['not found: "nope nope"']);
});

test("pasted CSV: this page's export and id,count", () => {
  let r = plain(parseBulk('name,id,set,own\n"Jinx, Demolitionist",OGN-030,OGN,2\nFury Rune,OGN-007,OGN,0\n'));
  assert.deepEqual(r.items.map((i) => [i.id, i.n]), [["OGN-030", 2]]);
  r = plain(parseBulk("id,count\nogn-007,12\nnope-1,1"));
  assert.deepEqual(r.items.map((i) => [i.id, i.n]), [["OGN-007", 12]]);
  assert.equal(r.problems.length, 1);
});

test("a pasted deck code: every card of the deck once per copy", () => {
  const d = readDeck("Legend:\n1 Jinx, Loose Cannon\nChampion:\n1 Jinx, Demolitionist\nMainDeck:\n2 Jinx, Demolitionist\nRunes:\n6 Fury Rune\n6 Chaos Rune");
  const r = plain(parseBulk(encodeDeckCode(d)));
  const by = Object.fromEntries(r.items.map((i) => [i.card.name, i.n]));
  assert.equal(by["Jinx, Demolitionist"], 3);
  assert.equal(by["Fury Rune"], 6);
  assert.equal(by["Jinx, Loose Cannon"], 1);
});

test("COLL counts in the store", () => {
  assert.equal(COLL.add("OGN-007", 2), 2);
  assert.equal(COLL.add("OGN-007", -5), 0); // never below 0, and gone from the store
  assert.equal(G("STORE").get("coll", "OGN-007"), null);
  COLL.apply([{ id: "OGN-008", n: 3 }, { id: "OGN-009", n: 1 }]);
  COLL.apply([{ id: "OGN-008", n: 1 }], "set");
  assert.equal(COLL.n("OGN-008"), 1);
  assert.equal(COLL.n("OGN-009"), 1);
});

test("OpenRift's collection export: code, finish and promo find the printing", () => {
  const csv = "Card ID,Card Name,Rarity,Type,Domain,Finish,Art Variant,Promo,Quantity\n"
    + "OGN-001,Blazing Scorcher,common,unit,fury,Foil,normal,nexus,1\n"
    + "OGN-007,Fury Rune,common,rune,fury,Normal,normal,,3\n"
    + "OGN-007a,Fury Rune,showcase,rune,fury,Foil,altart,,1\n"
    + "OGN-299,Daughter of the Void,showcase,legend,mind,Metal (Deluxe),normal,regional-qualifier-ogn-best-of,1\n"
    + "OGN-001,Blazing Scorcher,common,unit,fury,Normal,normal,judge,2\n";
  const r = parseBulk(csv);
  assert.deepEqual([...r.items].map((x) => `${x.id} ${x.ver} ${x.n}`), ["OGN-001-Nexus foil 1", "OGN-007  3", "OGN-007a foil 1", "OGN-299-BestOf-MetalDeluxe  1", "OGN-001  2"]);
  assert.equal(r.problems.length, 1, "a promo this page doesn't have is said");
  const zh = parseBulk("Card ID,Card Name,Finish,Art Variant,Promo,Quantity,Language\nOGN-007,Fury Rune,Normal,normal,,2,Chinese\n");
  assert.equal(`${zh.items[0].id} ${zh.items[0].ver}`, "OGN-007 zh");
});

test("languages: a printing's languages, its picture in one, and the version a language-only printing takes", () => {
  const PRINTS = G("PRINTS"), langsOf = G("langsOf"), langImg = G("langImg"), autoVer = G("autoVer"), showLang = G("showLang"), langCode = G("langCode");
  const withZh = [...PRINTS.values()].find((x) => x.p.langs?.zh && !x.p.langs.zh.includes("/")).p;
  assert.deepEqual(plain(langsOf(withZh)).slice(0, 1), ["en"]);
  assert.ok(langsOf(withZh).includes("zh"));
  assert.equal(langImg(withZh, "zh"), `https://openrift.app/media/cards/${withZh.langs.zh}-full.webp`);
  assert.equal(langImg(withZh, "en"), withZh.img);
  const zhOnly = [...PRINTS.values()].find((x) => x.p.lang === "zh" && !x.p.foil).p;
  assert.deepEqual(plain(langsOf(zhOnly)), ["zh"]);
  assert.equal(autoVer(zhOnly.id, ""), "zh");          // counted as Chinese whatever you add as
  assert.equal(autoVer(zhOnly.id, "fr-foil"), "zh-foil");
  assert.equal(showLang(zhOnly.id, "en"), "zh");
  assert.equal(showLang(withZh.id, "zh"), "zh");
  assert.ok(PRINTS.has("FND-196-ZH"));                 // Founders, only printed in Chinese
  assert.deepEqual(["繁體", "zh-TW", "tc", "中文", "kr"].map(langCode), ["tc", "tc", "tc", "zh", "ko"]);
  assert.deepEqual(["SC", "Chinese (Simplified)", "Simplified Chinese", "zh_CN", "简体中文", "", "en-US"].map(langCode), ["zh", "zh", "zh", "zh", "zh", "en", "en"]);
  assert.deepEqual(["Chinese (Traditional)", "Chinese Traditional", "Traditional Chinese", "zh_TW", "zh-Hant"].map(langCode), ["tc", "tc", "tc", "tc", "tc"]);
  assert.deepEqual(["Japanese", "German"].map(langCode), [null, null]);
});

test("the language a card is shown in: the one you have it in, else the one you add as", () => {
  const showLang = G("showLang"), id = "OGN-010";
  assert.deepEqual([showLang(id), showLang(id, "zh")], ["en", "zh"]);
  COLL.add(id, 1, "zh-foil");
  assert.deepEqual([showLang(id), showLang(id, "en"), showLang(id, "fr")], ["zh", "zh", "zh"]); // only Chinese copies
  COLL.add(id, 1, "");
  assert.deepEqual([showLang(id, "en"), showLang(id, "zh"), showLang(id, "fr")], ["en", "zh", "en"]);
  COLL.set(id, 0);
  const enOnly = [...G("PRINTS").values()].find((x) => !x.p.lang && !x.p.langs).p;
  assert.equal(showLang(enOnly.id, "zh"), "en");
});

test("a card only another language has is found by its number, in quick entry, lists and exports", () => {
  const say = (l) => { const e = parseEntry(l); return e.error ?? `${e.id} ${e.ver}`; };
  // the Arcane cards are only made as foils, in Chinese
  assert.deepEqual(["arc 1", "arc 1 zh", "arc 1 foil", "fnd 196", "ogn 7 traditional chinese"].map(say),
    ["ARC-001-zh undefined", "ARC-001-zh zh-foil", "ARC-001-zh zh-foil", "FND-196-zh undefined", "OGN-007 tc"]);
  const { langsOf, PRINTS } = { langsOf: G("langsOf"), PRINTS: G("PRINTS") };
  let n = 0;
  for (const { p } of new Set(PRINTS.values())) {
    if (!p.lang || !/^[A-Z]+-\d+[a-z]?-[a-z]{2}$/.test(p.id)) continue;
    const e = parseEntry(`${p.id.slice(0, -3)} ${p.lang}`), own = PRINTS.get(p.id.slice(0, -3).toUpperCase()).p;
    assert.equal(e.id, own !== p && langsOf(own).includes(p.lang) ? own.id : p.id);
    n++;
  }
  assert.ok(n > 15);
  assert.equal(parseBulk("2x FND-196 zh").items[0].id, "FND-196-zh");
});

test("OpenRift's export as it is now: language codes, promos only marked as promo, no language counted as English", () => {
  const head = "Card ID,Card Name,Rarity,Type,Domain,Finish,Art Variant,Overnumbered,Promo,Language,Quantity,Condition\n";
  const r = parseBulk(`${head}OGN-007,Fury Rune,common,rune,fury,normal,normal,,,SC,2,\nOGN-007,Fury Rune,common,rune,fury,foil,normal,,,TC,1,\n`
    + "FND-196,Teemo,rare,unit,mind,foil,normal,,,SC,1,\nOGN-001,Blazing Scorcher,common,unit,fury,foil,normal,,promo,EN,1,\nOGN-007,Fury Rune,common,rune,fury,normal,normal,,,JP,4,\n");
  assert.deepEqual([...r.items].map((x) => `${x.id} ${x.ver} ${x.n}`), ["OGN-007 zh 2", "OGN-007 tc-foil 1", "FND-196-zh zh-foil 1", "OGN-001-Nexus foil 1"]);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /no language "JP"/);
});

test("the CSV export brings every version back", () => {
  const STORE = G("STORE"), w = { "": 1, foil: 2, zh: 3, "zh-foil": 1, tc: 2, "tc-foil": 1, fr: 1, "ko-foil": 1 };
  for (const [v, n] of Object.entries(w)) COLL.add("OGN-011", n, v);
  const was = plain(STORE.get("coll", "OGN-011"));
  ctx.OWNED = new Map([["OGN-011", was.n]]); ctx.OWNED_X = new Map([["OGN-011", was.x]]);
  const csv = G("exportList")(G("run")("id=OGN-011 show:printings"), "csv");
  COLL.set("OGN-011", 0);
  COLL.apply(parseBulk(csv).items);
  assert.deepEqual(plain(STORE.get("coll", "OGN-011")), was);
  COLL.set("OGN-011", 0); ctx.OWNED = ctx.OWNED_X = undefined;
});
