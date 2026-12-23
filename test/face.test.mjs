// What a frame's layers are named, and where pictures lie: node --test test/   (reading and drawing one needs a browser)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url), ctx = vm.createContext({ console, URL });
ctx.window = ctx;
ctx.localStorage = { getItem: () => null, setItem() {} };
ctx.document = { addEventListener() {}, querySelector: () => null, body: { dataset: {} }, createElement: () => ({ getContext: () => ({}) }) };
for (const f of ["settings", "ui", "cards", "store", "query", "cardtext", "face"]) vm.runInContext(readFileSync(new URL(`web/${f}.js`, root), "utf8"), ctx, { filename: f });
const G = (n) => vm.runInContext(n, ctx), plain = (v) => JSON.parse(JSON.stringify(v));
const layer = (attrs) => plain(G("FRAME").meaning(G("FRAME").nameOf({ id: attrs.id || "", getAttribute: (k) => attrs[k] ?? null })));

test("layer names, as the drawing programs write them", () => {
  assert.deepEqual(layer({ id: "art" }), { is: "art" });
  assert.deepEqual(layer({ id: "art-front" }), { is: "front" });
  assert.deepEqual(layer({ id: "name--center--upper-", "serif:id": "name (center, upper)" }), { is: "slot", k: "name", options: { align: "center", upper: true } });
  assert.deepEqual(layer({ id: "box12", "serif:id": "box" }), { is: "box" });
  assert.deepEqual(layer({ id: "box3" }), { is: "box" });
  assert.deepEqual(layer({ id: "g12", "inkscape:label": "Full art" }), { is: "only", what: "full" });
  assert.deepEqual(layer({ id: "art_x5F_front-2", "data-name": "art front" }), { is: "front" });
  assert.deepEqual(layer({ id: "domain1", "serif:id": "domain" }), { is: "domain", n: 0 });
  assert.deepEqual(layer({ id: "domain-2" }), { is: "domain", n: 2 });
  assert.deepEqual(layer({ id: "Colours" }), { is: "colors" });
  assert.deepEqual(layer({ id: "Fury" }), { is: "only", what: "fury" });
  assert.deepEqual([layer({ id: "domain-plate" }), layer({ id: "domain-plate-both" }), layer({ id: "domain-plate-clear" })], [{ is: "plate", how: "" }, { is: "plate", how: "both" }, { is: "plate", how: "clear" }]);
  assert.deepEqual(["keep-free", "grained-paper", "flavour-band", "flavour-band-top"].map((id) => layer({ id }).is), ["gap", "paper", "band", "band top"]);
  assert.deepEqual(["plate", "gap", "band"].map((id) => layer({ id })), [null, null, null], "too ordinary to mean something");
  assert.deepEqual([layer({ id: "one-domain" }), layer({ id: "two-domains" })], [{ is: "only", what: "one domain" }, { is: "only", what: "two domains" }]);
  assert.deepEqual(layer({ id: "copyright-right" }), { is: "slot", k: "copyright", options: { align: "right" } });
  assert.deepEqual(layer({ id: "type-icon" }), { is: "slot", k: "typeicon", options: {} });
  assert.deepEqual(layer({ id: "text-flipped" }), { is: "slot", k: "flipped", options: {} });
  assert.deepEqual(layer({ id: "tagline-diamonds" }), { is: "slot", k: "tagline", options: { line: "diamonds" } });
  assert.deepEqual(layer({ id: "brush" }), { is: "brush" });
  assert.deepEqual(layer({ id: "line" }), { is: "line" });
  assert.deepEqual(layer({ id: "stamp" }), { is: "only", what: "stamp" });
  assert.deepEqual(layer({ id: "type" }), { is: "slot", k: "type", options: {} });
});

test("other names are only drawings", () => {
  for (const id of ["", "Background", "name plate", "text shadow", "artboard1", "energy ring", "box shadow", "constructor"]) assert.equal(layer({ id }), null, id);
});

test("artwork fills its window, or the card when it goes past it, unless it was moved", () => {
  const frame = { W: 1000, H: 1400, art: { x: 100, y: 100, w: 800, h: 400 } }, img = { width: 400, height: 400 };
  assert.deepEqual(plain(G("picAt")(img, null, frame, false)), { x: 100, y: -100, w: 800, h: 800 });
  assert.deepEqual(plain(G("picAt")(img, null, frame, true)), { x: -200, y: 0, w: 1400, h: 1400 });
  const r = { x: 50, y: 20, w: 600, h: 600 };
  assert.deepEqual(plain(G("picAt")(img, G("placed")(r, frame), frame, true)), r);
});

test("a cut-out lies on the art it was cut from, else whole on the card", () => {
  const frame = { W: 1000, H: 1400, art: { x: 100, y: 100, w: 800, h: 400 } }, art = { img: { width: 400, height: 400 }, at: { x: 0.5, y: 0.5, w: 2 } };
  assert.deepEqual(plain(G("frontAt")({ frame, art, front: { img: { width: 800, height: 800 }, at: null } })), { x: -500, y: -300, w: 2000, h: 2000 });
  assert.deepEqual(plain(G("frontAt")({ frame, art, front: { img: { width: 500, height: 1400 }, at: null } })), { x: 250, y: 0, w: 500, h: 1400 });
});

test("quotes as they're printed", () => {
  assert.equal(G("curly")(`"Don't tell," said ('Jinx') "I'm 'loud'."`), "“Don’t tell,” said (‘Jinx’) “I’m ‘loud’.”");
  assert.equal(G("curly")(null), "");
});

test("single quotes, with an apostrophe between them", () => {
  assert.equal(G(`curly("Mother always said: 'Don't lose!'")`), "Mother always said: ‘Don’t lose!’");
  assert.equal(G(`curly("the players' turn, don't")`), "the players’ turn, don’t");
});

test("the look-alike fonts are all there, for every style the cards use", () => {
  const styles = G("LIKE_STYLES"), like = G("LIKE"), dir = new URL("web/fonts/", root);
  for (const [n, list] of Object.entries(styles)) for (const s of list) assert.equal(readFileSync(new URL(`${n.slice(3).toLowerCase()}-${s}.woff2`, dir)).subarray(0, 4).toString(), "wOF2", `${n} ${s}`);
  for (const st of [...Object.values(G("STYLES")), G("KEYWORD")]) assert.ok(styles[like[st.role]].includes(`${st.weight}${st.italic ? "i" : ""}`), JSON.stringify(st));
  assert.match(readFileSync(new URL("OFL.txt", dir), "utf8"), /SIL OPEN FONT LICENSE Version 1\.1/);
});

test("a hyphen before a name is a long dash in the flavour text", () => {
  const f = (t) => G(`flavourPieces(${JSON.stringify(t)})`).map((p) => (p.br ? "/" : p.text)).join("");
  assert.equal(f("“A-ha!” -Heimerdinger"), "“A-ha!” —Heimerdinger");
  assert.equal(f("“Hi.”\n- Braum"), "“Hi.”/—Braum");
  assert.equal(f("“Hi.” --Braum"), "“Hi.” —Braum");
  assert.equal(f("A well-known -1 trick"), "A well-known -1 trick");
  assert.equal(f("• no list here"), "• no list here");
});

test("every symbol has its size and its picture", () => {
  const dir = new URL("web/", root);
  for (const s of ["might", "exhaust", "energy_0", "energy_12", ...["rainbow", "fury", "calm", "mind", "body", "chaos", "order"].map((d) => `rune_${d}`)]) {
    assert.ok(G(`symbolOf("${s}")`).length === 4, s);
    assert.ok(existsSync(new URL(G(`symFile("${s}")`), dir)), s);
  }
});

test("every slot with text has its style, and sizes are in points of a card 63 mm wide", () => {
  assert.deepEqual(plain(G("FRAME.SLOTS.filter((k) => !STYLES[k])")), ["icon", "emblems", "typeicon", "rarity"]);
  assert.equal(Math.round(G("PT") * 72), Math.round((1030 / 63) * 25.4));
});
test("grains: the same every time, none before the edge and all after it", () => {
  assert.equal(plain(G("CARD_DARK")).fury, "#8a0306");
  assert.deepEqual(plain(G("Object.keys(CARD_DARK)")), plain(G("Object.keys(CARD_COLORS)")));
  assert.deepEqual([G("edge(-60)"), G("edge(60)")].map((x) => Math.round(x * 100) / 100), [0, 1]);
  assert.equal(Math.round(G("edge(0)") * 10) / 10, 0.5);
  assert.ok(G("edge(-4)") > 0.2 && G("edge(-4)") < 0.35 && G("edge(3)") > 0.6 && G("edge(3)") < 0.8, "as measured on a Legacy card");
});

test("the set line has the card's own code and number, or the frame's code and its number here", () => {
  const line = (sample, v, n = "7") => G("setLine")(sample, v, n);
  assert.equal(line("CUS • 001 • EN", {}), "CUS • 007 • EN");
  assert.equal(line(undefined, {}), "CUS • 007");
  assert.equal(line("CUS • 001 • EN", { code: "RUM", no: "10/18" }), "RUM • 10/18 • EN");
  assert.equal(line("LGC • 214/239 • EN", { code: "RUM", no: "10/18" }), "RUM • 10/18 • EN");
  assert.equal(line("LGC • 214/239 • EN", { no: "3" }), "LGC • 3 • EN");
  assert.equal(line("CUS • 001 • EN", { code: "RUM" }), "RUM • 007 • EN");
  assert.equal(line("001", { code: "RUM" }), "RUM • 007");
  assert.equal(line("CUS • 001 • EN", { code: "S2", no: "$&1" }), "S2 • $&1 • EN", "taken as typed");
});

test("rb's own frames: all there, as named, one for every type and rarity", () => {
  const list = plain(G("RB_FRAMES")), at = (f) => new URL(`web/${f.file.split("?")[0]}`, root);
  for (const f of list) {
    const svg = readFileSync(at(f));
    assert.equal(f.file.split("?")[1], createHash("sha1").update(svg).digest("hex").slice(0, 8), `${f.file}: changed, so put its new sum in RB_FRAMES`);
    assert.doesNotMatch(String(svg), /<script|\bon\w+=|(href|src)="(?!#|data:image\/)|@import|url\((?!#)/i, `${f.file} loads something`);
  }
  assert.deepEqual(readdirSync(new URL("web/frames/", root)).sort(), list.map((f) => f.file.slice(7).split("?")[0]).sort());
  for (const type of ["Unit", "Spell", "Gear", "Legend", "Battlefield"]) for (const r of ["Common", "Uncommon", "Rare", "Epic", "Showcase", "Promo"]) assert.equal(list.filter((f) => !f.token && f.types.includes(type) && (!f.rarities.length || f.rarities.includes(r))).length, 1, `${type} ${r}`);
  assert.deepEqual(list.filter((f) => f.token).map((f) => f.types[0]), ["Unit", "Gear"]);
});

test("what a page loads is there offline too", () => {
  const sw = readFileSync(new URL("web/sw.js", root), "utf8"), kept = new Set([...sw.matchAll(/"([\w./-]+\.(?:js|css|html))"/g)].map((m) => m[1]));
  for (const f of readdirSync(new URL("web/", root)).filter((x) => x.endsWith(".html"))) {
    const html = readFileSync(new URL(`web/${f}`, root), "utf8");
    for (const [, x] of html.matchAll(/(?:src|href)="([\w./-]+\.(?:js|css))"/g)) assert.ok(kept.has(x), `${f}: ${x}`);
  }
});
