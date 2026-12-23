// What a card of one's own says in other languages, and the reminders of its keywords: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
// a few of the game's words, as of December 2026: words.js itself is written anew each week, and what Riot rewords mustn't stop the site
const FEW = {
  en: { champs: {}, kw: {"accelerate": ["Accelerate", "You may pay :rb_energy_1: :rb_rune_fury: as an additional cost to have me enter ready.", "You may pay :rb_energy_1: and a Power of its Domain as an additional cost to have it enter ready."], "assault": ["Assault", "+1 :rb_might: while I’m an attacker.", "+1 :rb_might: while they’re attackers."], "assault 2": ["Assault", "+2 :rb_might: while I’m an attacker.", "+2 :rb_might: while it’s an attacker."], "assault 3": ["Assault", "+3 :rb_might: while I’m an attacker.", "+3 :rb_might: while it’s an attacker."], "assault 4": ["Assault", "+4 :rb_might: while I’m an attacker.", "It has “When I attack, you may banish a unit from your trash. If you do, give me [Assault 4] this turn.”"], "equip": ["Equip", ":rb_rune_calm:: Attach this to a unit you control.", "Pay the cost: Attach this to a unit you control."], "shield": ["Shield", "+1 :rb_might: while I’m a defender.", "+1 :rb_might: while they’re defenders."], "shield 2": ["Shield", "+2 :rb_might: while I’m a defender.", "+2 :rb_might: while it’s a defender."], "shield 3": ["Shield", "+3 :rb_might: while I’m a defender.", "+3 :rb_might: while I’m a defender."], "shield 5": ["Shield", "+5 :rb_might: while I’m a defender.", null], "show off": ["Show Off", null, "As you play me, you may reveal a Mech from your hand or pick another friendly Mech."], "stun": ["Stun", null, "It doesn’t deal combat damage this turn."], "tank": ["Tank", "I must be assigned combat damage first.", "It must be assigned combat damage first."]} },
  zh: { champs: {}, kw: {"accelerate": ["急速", "你可以选择额外支付:rb_energy_1:和:rb_rune_fury:，让我以活跃状态进场。", "你可以选择额外支付:rb_energy_1:及一点其所属特性的符能，让该单位以活跃状态进场。"]} },
  ko: { champs: {}, kw: {"accelerate": ["가속", "추가 비용으로 :rb_energy_1: :rb_rune_fury:을 지불하고 이 카드를 준비 상태로 진입시킬 수 있습니다.", null], "tank": ["탱커", "이 카드는 전투 피해를 가장 먼저 배정받습니다.", null]} }
};
const page = (few) => {
  const ctx = vm.createContext({ console, atob, URL });
  ctx.window = ctx;
  ctx.localStorage = { getItem: () => null, setItem() {} };
  ctx.document = { addEventListener() {}, querySelector: () => null, body: { dataset: {} } };
  for (const f of ["settings", "ui", "cards", "store", "query", "cardtext", "words", "lang"]) {
    vm.runInContext(readFileSync(new URL(`web/${f}.js`, root), "utf8"), ctx, { filename: f });
    if (f === "words" && few) ctx.WORDS = few;
  }
  return (n) => vm.runInContext(n, ctx);
};
const G = page(FEW), live = page(), plain = (v) => JSON.parse(JSON.stringify(v)), explain = G("explain");

test("a Japanese name for each keyword we know, and a reminder where the game has one", () => {
  const { en, zh, ko } = live("WORDS"), ja = live("JA");
  for (const w of [en, zh, ko]) assert.ok(Object.keys(w.kw).length > 20);
  for (const [k, [name, ...notes]] of Object.entries(ja)) {
    assert.ok(name, k);
    if (k !== "show off" && en.kw[k]?.slice(1).some(Boolean)) assert.ok(notes.some(Boolean), `${k} has no reminder`);
  }
});

test("keywords by their names in any language", () => {
  assert.deepEqual(plain(["急速", "가속", "加速", "Shield 2", "シールド2", "Nothing"].map((k) => G("englishKw")(k))), [["accelerate", ""], ["accelerate", ""], ["accelerate", ""], ["shield", "2"], ["shield", "2"], ["nothing", ""]]);
  assert.equal(G("kwIn")("Shield 5", "ja"), "シールド 5");
  assert.equal(G("kwIn")("Tank", "ko"), "탱커");
  assert.equal(G("kwIn")("Poro Power", "ja"), "Poro Power");
});

test("reminders: after a keyword that begins a line, at the end of a sentence about something else", () => {
  assert.equal(explain("[Tank]\nDraw 1."), "[Tank] (I must be assigned combat damage first.)\nDraw 1.");
  assert.equal(explain("Give a unit [Shield 5] this turn."), "Give a unit [Shield 5] this turn. (+5 :rb_might: while it’s a defender.)");
  assert.equal(explain("I have [Shield] for each Poro."), "I have [Shield] for each Poro. (+1 :rb_might: while I’m a defender.)");
  assert.equal(explain("[Accelerate]", { domains: ["Calm"] }), "[Accelerate] (You may pay :rb_energy_1: :rb_rune_calm: as an additional cost to have me enter ready.)");
  assert.equal(explain("[Equip :rb_energy_2: :rb_rune_body:]"), "[Equip :rb_energy_2: :rb_rune_body:] (:rb_energy_2: :rb_rune_body:: Attach this to a unit you control.)");
  assert.equal(explain("[Tank]", { lang: "ja" }), "[Tank] （戦闘ダメージを最初に割り振られる。）");
});

test("reminders: each once, none twice, and none where the card has its own", () => {
  assert.equal(explain("[Tank] (Mine.)\nGive a unit [Tank]."), "[Tank] (Mine.)\nGive a unit [Tank].");
  const once = explain("[Tank] [Assault 2]\nWhen I attack, [Stun] a unit.");
  assert.equal(explain(once), once);
  assert.equal(explain("[Show Off] a Poro."), "[Show Off] a Poro.");
  assert.equal(explain("Draw 1.↵\nDraw 2."), "Draw 1.↵\nDraw 2.");
});

test("Japanese: Riot's words where its articles have them, and the number where it belongs", () => {
  const said = { hidden: "隠密", ganking: "ガンク", deathknell: "死の鐘音", assault: "アサルト", mighty: "マイティー", deploy: "配置", disarm: "武装解除", weaponmaster: "ウェポンマスター", "show off": "見せびらかす", vision: "予見", legion: "軍団" };
  for (const [k, n] of Object.entries(said)) assert.equal(G("kwIn")(k, "ja"), n);
  assert.equal(explain("[Disarm 2]", { lang: "ja" }), "[Disarm 2] （このカードが攻撃する時、ここの敵ユニット1体にこのターン中、−2 :rb_might:。）");
  assert.equal(explain("[Hunt 3]", { lang: "ja" }), "[Hunt 3] （このカードが征服または占領した時、3 XPを獲得する。）");
  for (const me of ["私は、", "このカードは"]) assert.equal(explain(`${me}味方のポロユニット1体につき[Shield]を持つ。`, { lang: "ja" }), `${me}味方のポロユニット1体につき[Shield]を持つ。 （防衛者である間、+1 :rb_might:。）`);
  assert.equal(explain("ユニット1体に[Shield]を与える。", { lang: "ja" }), "ユニット1体に[Shield]を与える。 （それが防衛者である間、+1 :rb_might:。）");
  const all = JSON.stringify([plain(live("JA")), plain(live("TERMS"))]);
  for (const w of ["レディ", "消耗", "ホールド", "能力", "フェイズ", "破壊"]) assert.equal(all.includes(w), false, w); // not what Riot calls them
  for (const [e, w] of live("TERMS").ja) { new RegExp(e); assert.ok(w); }
});

test("a card in another language says there what it was given, and the rest in English", () => {
  const v = { name: "Braum, Poro Herder", type: "Unit", tags: ["Freljord", "Mine"], champion: "Braum", text: "Draw 1.", flavour: "", tr: { ja: { name: "ブラウム、ポロの羊飼い", text: "", tags: [] } } };
  const ja = plain(G("translated")(v, "ja"));
  assert.deepEqual([ja.lang, ja.name, ja.text, ja.tags, ja.champion], ["ja", "ブラウム、ポロの羊飼い", "Draw 1.", ["フレヨルド", "Mine"], "ブラウム"]);
  assert.equal(G("translated")(v, "en").lang, null);
});

test("languages: only one's own cards are Japanese", () => {
  assert.equal(G("ALL_LANGS").includes("ja"), false);
  assert.equal(G("langOf")("ja"), "ja");
  for (const [l, x] of Object.entries(G("CARD_LANGS"))) if (l !== "en") for (const t of ["Unit", "Spell", "Gear", "Legend", "Battlefield", "Champion Unit", "Signature Spell", "Token Unit"]) assert.ok(x.types[t], `${l} ${t}`);
});
