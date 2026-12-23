// Rules text in pieces and as HTML, on every real card: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url), ctx = vm.createContext({ console, atob, URL });
ctx.window = ctx;
ctx.document = { addEventListener() {}, querySelector: () => null, body: { dataset: {} } };
for (const f of ["settings", "ui", "cards", "store", "query", "cardtext"]) vm.runInContext(readFileSync(new URL(`web/${f}.js`, root), "utf8"), ctx, { filename: f });
const G = (n) => vm.runInContext(n, ctx), plain = (v) => JSON.parse(JSON.stringify(v));
const pieces = (t) => plain(G("textPieces")(t)), html = (t) => G("richText")(t, null), words = (t) => html(t).replace(/<[^>]*>/g, "");

test("pieces: keywords with a number or a cost, symbols, reminders", () => {
  assert.deepEqual(pieces("[Equip :rb_energy_1: :rb_rune_fury:] (:rb_exhaust:: Go.)\n[Assault 2] x"), [
    { kw: "Equip", cost: ["energy_1", "rune_fury"] }, { text: " " }, { text: "(", note: true }, { sym: "exhaust", note: true }, { text: ": Go.", note: true }, { text: ")", note: true }, { br: true },
    { kw: "Assault 2", cost: [] }, { text: " x" }]);
  assert.deepEqual(pieces("(open\nnext"), [{ text: "(", note: true }, { text: "open", note: true }, { br: true }, { text: "next" }], "a bracket left open ends with its line");
});

test("no real card is left with brackets or symbol names in its text", () => {
  for (const c of G("CARDS")) assert.doesNotMatch(words(c.text || ""), /\[|\]|:rb_/, c.name);
});

test("no part of a real card's text is lost", () => {
  const bare = (t) => t.replace(/\[>+\]|:rb_\w+?:|\s/g, "").replace(/[\[\]]/g, "");
  for (const c of G("CARDS")) assert.equal(bare(pieces(c.text || "").map((p) => p.text ?? p.kw ?? (p.bullet ? "•" : "")).join("").replaceAll("▶", "")), bare(c.text || ""), c.name);
});

test("what isn't a symbol stays as written, and nothing in it is markup", () => {
  assert.equal(html("<b>[SFD-001]</b> :rb_rune_nope:"), "&lt;b&gt;[SFD-001]&lt;/b&gt; :rb_rune_nope:");
});

test("a keyword with a cost is found", () => {
  const n = (k) => G("run")(`kw:${k}`).count, has = (k) => G("CARDS").filter((c) => c.supertype !== "Token" && new RegExp(`\\[${k}[ \\]]`).test(c.text || "")).length;
  for (const k of ["Equip", "Repeat", "Flow"]) assert.equal(n(k.toLowerCase()), has(k), k);
});

test("banners before an effect, two in a row, and one alone", () => {
  assert.deepEqual(pieces("[Empowered][>] [>>][Deathknell][>] Draw 1."), [{ kw: "Empowered", cost: [], arrow: true }, { kw: "Deathknell", cost: [], arrow: true, joined: true }, { text: " Draw 1." }]);
  assert.equal(words("[Tank] x"), " x");
});

test("targets, the arrow, paragraphs, lines and lists", () => {
  assert.deepEqual(pieces("When I enter -> Kill a {gear}."), [{ text: "When I enter " }, { go: true }, { text: " Kill a " }, { text: "gear", target: true }, { text: "." }]);
  assert.deepEqual(pieces("A\nB↵\nC"), [{ text: "A" }, { br: true }, { text: "B" }, { br: true, soft: true }, { text: "C" }]);
  assert.deepEqual(pieces("Pick one —\n- Draw 1.\n• Ready me."), [{ text: "Pick one —" }, { br: true, soft: true }, { bullet: true }, { text: "Draw 1." }, { br: true, soft: true }, { bullet: true }, { text: "Ready me." }]);
  assert.deepEqual(pieces("Choose one —\n\n- Draw 1."), [{ text: "Choose one —" }, { br: true }, { bullet: true }, { text: "Draw 1." }]);
  assert.deepEqual(pieces("•Draw 1."), [{ bullet: true }, { text: "Draw 1." }]);
  assert.deepEqual(pieces("-1 here"), [{ text: "-1 here" }]);
  assert.equal(html("a -> {<b>}"), 'a → <span class="target">&lt;b&gt;</span>');
  assert.equal(words("1 - 2"), "1 - 2");
});

test("symbols by short names: there and back on every card, and only those there are", () => {
  const long = G("longText"), short = G("shortText");
  for (const c of G("CARDS")) { assert.equal(long(short(c.text || "")), c.text || "", c.name); assert.doesNotMatch(short(c.text || ""), /:rb_/, c.name); }
  assert.equal(short(":rb_exhaust:: [Add] :rb_rune_rainbow:. [Equip :rb_energy_1:]"), ":exhaust:: [Add] :rainbow:. [Equip :1:]");
  assert.equal(long(":Tap:, :1::any:: draw :2:"), ":rb_exhaust:, :rb_energy_1::rb_rune_rainbow:: draw :rb_energy_2:");
  assert.equal(long("Choose one: draw :nope: or :constructor:"), "Choose one: draw :nope: or :constructor:");
});

test("wide letters of a Japanese keyboard", () => {
  const long = G("longText"), narrow = G("narrow");
  assert.equal(long("ここにいる味方のポロは＋１：might：を持つ。"), "ここにいる味方のポロは+1 :might:を持つ。".replace(" ", "").replace(":might:", ":rb_might:"));
  assert.equal(long("［Tank］［シールド２］　ＸＰ"), "[Tank][シールド2]　XP");
  assert.equal(long("−1、－１、ー１"), "−1、-1、-1");
  assert.equal(long("［Reaction］［＞］：１：：カードを1枚引く"), "[Reaction][>]:rb_energy_1:：カードを1枚引く");
  assert.equal(narrow("・攻撃\n・防御、ジャーヴァン・IV"), "•攻撃\n•防御、ジャーヴァン・IV");
  for (const t of ["以下から1つ選ぶ：（防衛者である間）！？", "ルール：カードを引く", "シールド、サーバー", "：nope："]) assert.equal(narrow(t), t);
  for (const t of ["＋１：might：", "・a［Ｔａｎｋ］"]) assert.equal(narrow(t).length, t.length);
  for (const c of G("CARDS")) for (const w of [c.text || ""]) assert.equal(narrow(w), w, c.name);
  assert.deepEqual(plain(G("splitTags")("ブラウム、フレヨルド，ポロ, a")), ["ブラウム", "フレヨルド", "ポロ", "a"]);
});

test("what fits what's being typed", () => {
  const typing = G("typing"), put = (t) => plain(typing(t)?.items.map((i) => i.put) ?? null);
  assert.deepEqual(put("Pay :ra"), [":rainbow:"]);
  assert.deepEqual(put(":1::ch"), [":chaos:"]);
  assert.deepEqual(put("[Equip :12"), [":12:"]);
  assert.deepEqual(put("[Tan"), ["[Tank]"]);
  assert.deepEqual(put("[assau"), ["[Assault 1]"]);
  assert.equal(typing("Pay :ra").from, 4);
  assert.deepEqual(put("ポロは：mi"), [":might:", ":mind:"].filter((x) => x.startsWith(":mi")));
  assert.deepEqual(put("ポロは:fu"), [":fury:"]);
  assert.deepEqual(put("ポロは+1：mig"), [":might:"]);
  assert.equal(put("Level 3:"), null);
  assert.deepEqual(put("［ｔａｎ"), ["[Tank]"]);
  assert.equal(put("以下から1つ選ぶ："), null);
  assert.ok(put("[").length > 5 && put(":").length > 5);
  for (const t of ["When you win:", ":exhaust::", "[Tank]", "draw 1", "Choose one: dr", "[Assault 2"]) assert.equal(put(t), null, t);
});
