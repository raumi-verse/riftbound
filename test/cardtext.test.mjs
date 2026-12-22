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
  for (const c of G("CARDS")) assert.equal(bare(pieces(c.text || "").map((p) => p.text ?? p.kw ?? "").join("").replaceAll("▶", "")), bare(c.text || ""), c.name);
});

test("what isn't a symbol stays as written, and nothing in it is markup", () => {
  assert.equal(html("<b>[SFD-001]</b> :rb_rune_nope:"), "&lt;b&gt;[SFD-001]&lt;/b&gt; :rb_rune_nope:");
});

test("a keyword with a cost is found", () => {
  const n = (k) => G("run")(`kw:${k}`).count, has = (k) => G("CARDS").filter((c) => c.supertype !== "Token" && new RegExp(`\\[${k}[ \\]]`).test(c.text || "")).length;
  for (const k of ["Equip", "Repeat", "Flow"]) assert.equal(n(k.toLowerCase()), has(k), k);
});
