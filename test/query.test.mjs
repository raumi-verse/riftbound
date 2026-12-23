// The query engine on the real card data: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const ctx = vm.createContext({});
ctx.window = ctx;
for (const f of ["web/settings.js", "web/cards.js", "web/query.js"]) vm.runInContext(readFileSync(new URL(f, root), "utf8"), ctx, { filename: f });
// values from the vm have that realm's Array/Object prototypes; compare plain copies
const plain = (x) => JSON.parse(JSON.stringify(x));
const Q = (name) => {
  const v = vm.runInContext(name, ctx);
  return typeof v === "function" ? (...a) => { const r = v(...a); return typeof r === "object" && r && !r.sections ? plain(r) : r; } : v;
};
const run = Q("run"), playable = Q("playable");

const res = (q) => {
  const r = run(q);
  assert.deepEqual(plain(r.errors), [], `errors in ${q}`);
  return r;
};
const ids = (q) => res(q).sections.flatMap((s) => s.rows.map((r) => r.p.id + r.p.kind)).sort();
const same = (a, b) => {
  const x = ids(a);
  assert.ok(x.length > 0, `${a} finds nothing`);
  assert.deepEqual(x, ids(b), `${a}  ≠  ${b}`);
};

test("alternatives, ranges and negation agree with the long forms", () => {
  same("t:unit|gear", "t:unit or t:gear");
  same("t:unit e!=1|2|3", "t:unit -e:1|2|3");
  same("t:unit -e:1|2|3", "t:unit -(e:1 or e:2 or e:3)");
  same("t:unit e:7+", "t:unit e>=7");
  same("d:fury|chaos", "d:fury or d:chaos");
  same("kw:tank|shield", "kw:tank or kw:shield");
  same("for:jinx|viktor", "for:jinx or for:viktor");
});

test("subqueries", () => {
  same("champ:(t:legend d:calm)", "group:champion has:(t:legend d:calm)");
  same("champ!=(t:legend d:calm) is:linked", "-champ:(t:legend d:calm) is:linked");
  same("for:(t:legend champ=jinx)", "for:jinx");
  assert.match(run("champ:(kw:nothinglikethis)").errors[0], /no champion matches/);
  assert.match(run("champ:(t:legend sort:name)").errors.at(-1), /only takes card terms/);
});

test("for: is the cards the legend's deck may play", () => {
  const legend = Q("LEGENDS").find((l) => l.champion === "Jinx");
  const rows = res("for:jinx").sections[0].rows;
  assert.ok(rows.length > 50);
  for (const r of rows) assert.ok(playable(r, legend), r.name);
  assert.ok(!rows.some((r) => r.supertype === "Signature" && r.champion !== "Jinx"));
});

test("a legend's text can let in cards of other domains", () => {
  const CARDS = Q("CARDS");
  const base = CARDS.find((c) => c.name === "Jinx, Loose Cannon"), of = (text) => ({ ...base, id: "CUS-001", domains: ["Calm", "Order"], champion: "Braum", text });
  const card = (n) => CARDS.find((c) => c.name === n), ok = (n, l) => playable(card(n), l);
  const plainer = of("Draw 1."), braum = of("Your deck can have Poro units of any domain.\n:rb_exhaust:: [Reaction] — [Add] :rb_rune_rainbow:. Use only to play Poro units or cards that create tokens.");
  assert.ok(!ok("Pouty Poro", plainer) && ok("Stalwart Poro", plainer));
  for (const n of ["Pouty Poro", "Mystic Poro", "Plundering Poro", "Veteran Poro", "Daring Poro"]) assert.ok(ok(n, braum), n);
  for (const n of ["Blazing Scorcher", "Fury Rune", "Jinx, Demolitionist"]) assert.ok(!ok(n, braum), n);
  assert.ok(ok("Calm Rune", braum));
  const poros = CARDS.filter((c) => c.type === "Unit" && c.supertype !== "Token" && !c.banned && (c.tags || []).includes("Poro"));
  assert.ok(poros.length > 10 && poros.every((c) => playable(c, braum)));
  assert.ok(ok("Pouty Poro", of("Your deck may include Poros from any domain.")));
  assert.ok(ok("Pouty Poro", of("Your deck can include Mech and Poro units of any domain.")));
  assert.ok(ok("Blazing Scorcher", of("Your deck can have cards of any domain.")) && !ok("Fury Rune", of("Your deck can have cards of any domain.")));
  assert.ok(!ok("Blazing Scorcher", of("Your deck can have purple units of any domain.")), "a word rb doesn't know lets nothing in");
});

test("group:champion puts the legend first", () => {
  for (const s of res("group:champion has:legend").sections) {
    if (!s.key) continue;
    assert.equal(s.rows[0].type, "Legend", s.label);
    const roles = plain(s.rows.map((r) => r.role));
    assert.deepEqual(roles, [...roles].sort(), s.label);
  }
});

test("errors", () => {
  assert.match(run("foo:bar").errors[0], /unknown field "foo"/);
  assert.match(run("has:legend").errors[0], /has: filters groups/);
  assert.match(run("group:nope").errors[0], /can't group by/);
  assert.match(run("sort:nope").errors[0], /unknown sort key/);
  // a comparison without a number used to mean "> 0"
  for (const q of ["m>(t:unit)", "t:unit m>", "m>abc", "e:"]) assert.match(run(q).errors[0], /needs a number/, q);
  assert.equal(run("-m> t:unit").count, res("t:unit").count); // the term is dropped, with its "-"
  same("t:unit e:2|3|8+", "t:unit (e:2 or e:3 or e>=8)");
});

test("every example query in the README runs cleanly and finds cards", () => {
  const readme = readFileSync(new URL("README.md", root), "utf8");
  const examples = [...readme.matchAll(/^\| `(.+?)`(?: \/ `(.+?)`)? \|/gm)].flatMap((m) => m.slice(1).filter(Boolean)).map((q) => q.replace(/\\\|/g, "|"));
  assert.ok(examples.length >= 10);
  for (const q of examples) assert.ok(res(q).count > 0, q);
});

test("filter bar terms", () => {
  const [readTerm, writeTerm, readDomains, writeDomains, readList] = ["readTerm", "writeTerm", "readDomains", "writeDomains", "readList"].map(Q);
  for (const mode of ["any", "all", "within"]) {
    const q = writeDomains("t:unit", mode, ["fury", "chaos"]);
    assert.deepEqual(readDomains(q), { mode, vals: ["fury", "chaos"] }, q);
  }
  assert.equal(writeDomains("t:unit", "any", ["fury", "chaos"]), "t:unit d:fury|chaos");
  assert.equal(writeDomains("t:unit", "within", ["fury", "chaos"]), "t:unit d<=fury,chaos");
  assert.equal(writeDomains("d:fury t:unit", "any", []), "t:unit");
  assert.equal(readDomains("d:fury", "all").mode, "all");
  assert.deepEqual(readList("t:unit e:2|7+", "energy"), ["2", "7+"]);
  assert.equal(writeTerm("e:2 t:unit", "energy", "e:2|3"), "t:unit e:2|3");
  assert.equal(writeTerm("(t:spell or t:gear) d:fury", "type", "t:unit"), "(t:spell or t:gear) d:fury t:unit");
  assert.equal(writeTerm("-t:spell", "type", "t:unit"), "-t:spell t:unit");
  assert.deepEqual(readTerm('for:"jinx, loose cannon" x', "for"), { op: ":", raw: "jinx, loose cannon" });
});

test("suggestions", () => {
  const suggest = Q("suggest");
  const first = (q, caret) => suggest(q, caret).items[0]?.insert;
  assert.equal(first("dom"), "d:");
  assert.deepEqual(suggest("t").items.map((i) => i.insert).slice(0, 2), ["t:", "tag:"]);
  assert.equal(first("t:u"), "t:unit");
  assert.equal(first("d:fury|ch"), "d:fury|chaos");
  assert.equal(first("champ:lee"), 'champ:"Lee Sin"');
  assert.equal(first("kw:sho"), 'kw:"show off"');
  assert.equal(first("sort:energy,-mi"), "sort:energy,-might");
  assert.equal(first("has:le"), "has:legend");
  const sub = suggest("champ:(t:le");
  assert.deepEqual([sub.from, sub.to, sub.items[0].insert], [7, 11, "t:legend"]);
  const mid = suggest("t:un d:fury", 3); // caret inside the first term: it is replaced whole
  assert.deepEqual([mid.from, mid.to, mid.items[0].insert], [0, 4, "t:unit"]);
  assert.equal(suggest("t:unit").items.length, 0); // already complete
  assert.equal(suggest('o:"when you').items.length, 0); // no values for rules text
});

test("stats of the results", () => {
  const stats = Q("stats");
  const st = stats(res("t:unit d:calm").sections[0].rows);
  assert.equal(st.might.n, res("t:unit d:calm").count);
  assert.ok(st.might.min <= st.might.median && st.might.median <= st.might.max);
  // printings count once, spells don't count for might
  assert.deepEqual(stats(res("show:printings t:unit d:calm").sections[0].rows), st);
  const mixed = stats(res("d:calm").sections[0].rows);
  assert.equal(mixed.might.avg, stats(res("d:calm t:unit").sections[0].rows).might.avg);
  assert.equal(stats(res("t:legend").sections[0].rows).energy, undefined);
  assert.deepEqual(stats([]), {});
});

test("folded, a card shows the printing that matched", () => {
  const rows = (q) => res(q).sections.flatMap((s) => s.rows);
  for (const [q, ok] of [["r:showcase", (p) => p.rarity === "Showcase"], ["s:sfd", (p) => p.set === "SFD"], ["is:alt", (p) => p.alt]]) {
    const folded = rows(q);
    assert.ok(folded.every((r) => ok(r.p)), q);
    assert.equal(folded.length, new Set(rows(`${q} show:printings`).map((r) => r.id)).size, q);
    assert.ok(folded.every((r) => r.printings.length === r.prints.length), q); // the dialog still lists every printing
  }
});

test("ranges and printing ids", () => {
  same("t:unit e:2..4", "t:unit e>=2 e<=4");
  same("t:unit e:2-4", "t:unit e:2..4");
  same("t:unit e!=2..4", "t:unit -e:2..4");
  same("t:unit e:1|3..5", "t:unit (e:1 or e>=3 e<=5)");
  same("num:1..10 s:ogn", "num>=1 num<=10 s:ogn");
  for (const q of ["m>2..4", "e!=7+", "id:ogn-1..x"]) assert.ok(run(q).errors.length, q);
  const pids = (q) => plain(res(q).sections.flatMap((s) => s.rows.map((r) => r.p.id)));
  assert.deepEqual(pids("id=OGN-275"), ["OGN-275"]);
  const variants = pids("id:ogn-007 show:printings");
  assert.ok(variants.includes("OGN-007") && variants.includes("OGN-007a"), variants);
  assert.ok(variants.every((id) => /^OGN-007(\D|$)/.test(id)), variants);
  const range = pids("id:ogn-270..280 show:printings");
  assert.ok(range.length > 5 && range.every((id) => /^OGN-(\d+)/.exec(id)[1] >= 270 && /^OGN-(\d+)/.exec(id)[1] <= 280), range);
  same("id:ogn-270..ogn-280", "id:ogn-270..280");
  assert.deepEqual(pids("id=SFD-R01"), ["SFD-R01"]); // a rune, though the settings hide runes
});

test("export", () => {
  const exportList = Q("exportList");
  const r = res("t:battlefield s:ogn");
  const ids = exportList(r, "ids").split("\n");
  assert.equal(ids.length, r.count);
  for (const q of ["t:battlefield s:ogn", "r:showcase show:printings sort:name"]) {
    const shown = (x) => plain(x.sections.flatMap((s) => s.rows.map((row) => row.p.id)));
    assert.deepEqual(shown(res(exportList(res(q), "link"))), shown(res(q)), q); // the link gives the same list back
  }
  assert.equal(exportList(res("champ:jinx show:printings"), "names").split("\n").length, res("champ:jinx").count);
  const csv = exportList(r, "csv").trim().split("\r\n");
  assert.equal(csv.length, r.count + 1);
  assert.match(csv[0], /^name,id,set,num,rarity,type/);
  assert.match(csv[1], /,Battlefield,/);
  assert.ok(csv.slice(1).every((l) => /,Battlefield,,[^,]*,,,0,/.test(l)), "battlefields: no energy, no might"); // supertype, domains, energy, might empty
  const tricky = exportList({ sections: [{ rows: [{ ...res("t:battlefield s:ogn").sections[0].rows[0], name: 'A "B", C' }] }] }, "csv");
  assert.match(tricky, /^.*\r\n"A ""B"", C",/);
});

test("the collection: own, ownp, is:owned, is:missing, sort:own, CSV", () => {
  const CARDS = Q("CARDS"), exportList = Q("exportList");
  const names = (q) => [...new Set(res(q).sections.flatMap((s) => s.rows.map((r) => r.name)))];
  const jinx = CARDS.find((c) => c.name === "Jinx, Demolitionist"), alt = jinx.printings.find((p) => p.alt) || jinx.printings[1];
  ctx.OWNED = new Map([[jinx.printings[0].id, 2], [alt.id, 1]]);
  try {
    assert.deepEqual(names("is:owned"), ["Jinx, Demolitionist"]);
    assert.deepEqual(names("own>=3"), ["Jinx, Demolitionist"]); // 2 + 1 in different printings
    assert.deepEqual(names("ownp>=2"), ["Jinx, Demolitionist"]);
    assert.deepEqual(names("ownp>=3"), []);
    assert.ok(run("is:missing").count > 1000);
    assert.equal(run("is:missing champ:jinx").count, run("champ:jinx").count - 1);
    assert.equal(run("t:unit sort:-own").sections[0].rows[0].name, "Jinx, Demolitionist");
    assert.match(run("own>").errors[0], /needs a number/);
    const csv = exportList(run("ownp>=1 show:printings"), "csv").trim().split("\r\n");
    assert.ok(csv[0].endsWith(",own,foil,zh,zh-foil,tc,tc-foil,fr,fr-foil,ko,ko-foil,spare,aside")); // every version
    assert.deepEqual(csv.slice(1).map((l) => +l.split(",").at(-12)).sort(), [1, 2]);
  } finally { ctx.OWNED = undefined; }
});

test("spares: spare, aside, is:spare, is:playset, is:keep, sort:spare, CSV", () => {
  const CARDS = Q("CARDS"), exportList = Q("exportList");
  const names = (q) => [...new Set(res(q).sections.flatMap((s) => s.rows.map((r) => r.name)))];
  const jinx = CARDS.find((c) => c.name === "Jinx, Demolitionist"), alt = jinx.printings.find((p) => p.alt) || jinx.printings[1];
  const legend = CARDS.find((c) => c.type === "Legend"), spider = CARDS.find((c) => c.name === "Spiderling");
  ctx.OWNED = new Map([[jinx.printings[0].id, 5], [alt.id, 2], [legend.id, 2], [spider.id, 9]]);
  ctx.ASIDE = new Map([[jinx.printings[0].id, 1]]);
  ctx.KEEPALL = new Set([spider.id]);
  try {
    assert.deepEqual(names("is:spare").sort(), [jinx.name, legend.name].sort()); // 5 of 3, 2 of 1; not Spiderling
    assert.deepEqual(names("spare>=2"), [jinx.name]); // per printing: the alt's 2 aren't more than 3
    assert.deepEqual(names("aside>=1"), [jinx.name]);
    assert.deepEqual(names("is:playset").sort(), [jinx.name, legend.name, spider.name].sort());
    assert.deepEqual(names("is:keep"), [spider.name]);
    assert.equal(run("sort:-spare").sections[0].rows[0].name, jinx.name);
    const csv = exportList(run(`id=${jinx.printings[0].id}`), "csv").trim().split("\r\n");
    assert.ok(csv[0].endsWith(",spare,aside"));
    assert.deepEqual(csv[1].split(",").slice(-2), ["2", "1"]);
  } finally { ctx.OWNED = ctx.ASIDE = ctx.KEEPALL = undefined; }
  assert.equal(run("is:owned").count, 0); // no collection: nothing owned
});

test("a set's search has every printing the collection counts for it, runes too", () => {
  const n = {};
  for (const c of Q("CARDS")) if (c.supertype !== "Token") for (const p of c.printings) n[p.set] = (n[p.set] || 0) + 1;
  for (const [set, k] of Object.entries(n)) assert.equal(res(`set:${set.toLowerCase()} show:printings`).count, k, set);
  assert.equal(res("is:owned or is:missing show:printings").count, Object.values(n).reduce((a, b) => a + b), "every set");
  assert.ok(!res("fury").sections.some((s) => s.rows.some((r) => r.type === "Rune")), "otherwise no runes");
});

test("lang: printed in it; is:english … copies in it; sparep of one printing", () => {
  const ids = (q) => [...res(`${q} show:printings`).sections.flatMap((s) => s.rows.map((r) => r.p.id))];
  const all = Q("EXPANDED").filter((r) => r.supertype !== "Token" && r.p.set === "OGN").map((r) => r.p), langsOf = Q("langsOf");
  assert.equal(ids("set:ogn lang:zh").length, all.filter((p) => langsOf(p).includes("zh")).length);
  assert.deepEqual(ids("set:ogn lang:chinese"), ids("set:ogn lang=zh"));
  assert.equal(ids("set:ogn lang:en|zh").length + ids("set:ogn -lang:en|zh").length, all.length);
  assert.ok(ids("id:arc-001 lang:zh").includes("ARC-001-zh") && !ids("id:arc-001 lang:en").length);
  assert.match(run("lang:klingon").errors[0], /no language/);
  const n = ids("set:ogn").length;
  ctx.OWNED = new Map([["OGN-001", 3], ["OGN-002", 1], ["OGN-007a", 5]]);
  ctx.OWNED_X = new Map([["OGN-001", { zh: 2 }], ["OGN-002", { "tc-foil": 1 }]]);
  try {
    assert.deepEqual(ids("is:english").sort(), ["OGN-001", "OGN-007a"]); // the rune too
    assert.deepEqual(ids("is:chinese"), ["OGN-001"]);
    assert.deepEqual(ids("is:traditional"), ["OGN-002"]);
    // what a set's tile says and what its links open: by printing, a rune's alt art too
    assert.equal(ids("set:ogn ownp>=1").length, 3);
    assert.equal(ids("set:ogn ownp:0").length, n - 3);
    assert.equal(ids("ownp>=1").length, 3);
    ctx.OWNED.set("OGN-001", 4);
    assert.deepEqual(ids("set:ogn sparep>=1"), ["OGN-001"]);
  } finally { ctx.OWNED = ctx.OWNED_X = undefined; }
});

test("a term knows where it stands, so its chip can take it out", () => {
  const dropSpan = Q("dropSpan");
  const drop = (q, i) => { const t = run(q).tree, terms = []; (function walk(n) { if (n.at) terms.push(n); (n.and || n.or || []).forEach(walk); if (n.not) walk(n.not); })(t); const [a, b] = terms[i].at; return dropSpan(q, a, b); };
  assert.equal(drop("d:fury e<=3 sort:name", 0), "e<=3 sort:name");
  assert.equal(drop("d:fury -t:spell", 1), "d:fury");
  assert.equal(drop("(t:unit or t:spell) e:2", 1), "(t:unit) e:2");
  assert.equal(drop('"get excited" fury', 0), "fury");
  assert.equal(drop('for:(jinx) e:1', 0), "e:1");
});
