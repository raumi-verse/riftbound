// The Rift Atlas extension (atlas/): what it makes of the history and the board: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const ctx = vm.createContext({});
vm.runInContext(readFileSync(new URL("atlas/games.js", root), "utf8"), ctx);
const ATLAS = vm.runInContext("ATLAS", ctx), plain = (x) => JSON.parse(JSON.stringify(x));

const T = Date.UTC(2026, 11, 20, 18, 0), MIN = 60e3;
// a game as Rift Atlas's history has it
const raw = (over = {}, me = {}, opp = {}) => ({
  id: "g1", status: "completed", startedAt: T, endedAt: T + 20 * MIN, matchFormat: "bo1", gameNumber: 1, winnerPlayerIds: ["a"], replay: { gameKey: "secret" },
  players: [{ playerId: "b", isYou: false, name: "Eve", score: 5, legend: { cardCode: "OGN-249", name: "Volibear, Relentless Storm" }, ...opp },
    { playerId: "a", isYou: true, name: "Me", score: 8, legend: { cardCode: "OGN-251", name: "Jinx, Loose Cannon" }, ...me }], ...over });
const game = (...a) => ATLAS.game(raw(...a));
const board = (over = {}) => ({ room: "R1", me: "a", opp: "b", phase: "in_game", turn: 1, step: "main", active: "a", my: 0, their: 0, ...over });
const play = (...steps) => { let t = null, now = T; for (const s of steps) t = ATLAS.follow(t, board(s), (now += MIN)); return t; };

test("the games are found in an answer, however it's wrapped, without what isn't used", () => {
  for (const a of [{ page: [raw()], isDone: true }, { value: { page: [raw()] } }, [raw()]]) assert.equal(ATLAS.games(a).length, 1);
  assert.ok(!JSON.stringify(ATLAS.games({ page: [raw()] })).includes("secret"));
  assert.deepEqual(plain(ATLAS.games({ page: [], a: null, b: "x" })), []);
});

test("who won, and which games aren't saved", () => {
  const r = (...a) => ATLAS.result(game(...a));
  assert.equal(r(), "win");
  assert.equal(r({ winnerPlayerIds: ["b"] }), "loss");
  assert.equal(r({ winnerPlayerIds: ["b"], personalResult: "draw" }), "draw"); // corrected by the player
  assert.equal(r({ status: "abandoned", personalResult: "win" }), "win");
  for (const over of [{ status: "in_progress" }, { status: "abandoned" }, { winnerPlayerIds: [] }, { soloLab: true }]) assert.equal(r(over), null, JSON.stringify(over));
  const four = raw(); four.players.push({ playerId: "c" }, { playerId: "d" });
  assert.equal(ATLAS.result(ATLAS.game(four)), null);
  assert.equal(r({}, {}, { isYou: true }), null); // no opponent
});

test("points by turn: held as the turn begins, conquered later, others extra", () => {
  const t = play({}, { my: 1 }, { turn: 2, active: "b", my: 1 }, { turn: 2, active: "b", my: 1, their: 1 },
    { turn: 3, my: 3, their: 1 }, // two battlefields held, the beginning phase skipped
    { turn: 4, active: "b", step: "beginning", my: 3, their: 1 }, { turn: 4, active: "b", step: "main", my: 3, their: 2 }, // or not skipped
    { turn: 4, active: "b", my: 4, their: 2 });
  assert.deepEqual(plain(t.log), [{ turn: 1, who: "me", kind: "conquer", delta: 1 }, { turn: 2, who: "opp", kind: "conquer", delta: 1 }, { turn: 3, who: "me", kind: "hold", delta: 2 },
    { turn: 4, who: "opp", kind: "hold", delta: 1 }, { turn: 4, who: "me", kind: "extra", delta: 1 }]);
  assert.equal(t.first, true);
});

test("a rewind takes the points back; who went first is known from a later turn too", () => {
  const t = play({ turn: 2 }, { turn: 2, my: 1 }, { turn: 2, my: 3 }, { turn: 2, my: 2 }, { turn: 2, my: 0 }, { turn: 2, my: 1 });
  assert.deepEqual(plain(t.log), [{ turn: 2, who: "me", kind: "conquer", delta: 1 }]);
  assert.equal(t.first, false);
});

test("a score that isn't known changes nothing, and between games there's no track", () => {
  assert.equal(play({ my: 2 }, { my: NaN }).my, 2);
  assert.equal(play({ my: 2 }, { phase: "sideboarding" }), null);
  assert.equal(play({ my: 2 }, { room: "R2" }).log.length, 0);
  assert.equal(play({ turn: NaN }), null);
});

test("the track of a game is the one of its two players at that time", () => {
  const t = (over) => ({ room: "R", me: "a", opp: "b", started: T, seen: T + 19 * MIN, ...over });
  const mine = t({}), before = t({ started: T - 60 * MIN, seen: T - 40 * MIN }), watched = t({ me: "x", opp: "y" });
  assert.equal(ATLAS.trackOf([before, watched, mine], game()), mine);
  assert.equal(ATLAS.trackOf([before], game()), null);
  assert.equal(ATLAS.trackOf([t({ started: T + MIN, seen: T + MIN })], game()).started, T + MIN); // conceded at once
  assert.equal(ATLAS.trackOf([watched], game()), watched); // other ids: by the time alone
  assert.equal(ATLAS.trackOf([t({ me: "x", seen: T + 3 * MIN })], game()), null);
});

test("after a reload only the same game goes on", () => {
  const t = play({ turn: 4, my: 2 });
  assert.equal(ATLAS.goesOn(t, board({ turn: 5 }), t.seen + MIN), true);
  assert.equal(ATLAS.goesOn(t, board({ turn: 1 }), t.seen + MIN), false);
  assert.equal(ATLAS.goesOn(t, board({ turn: 5 }), t.seen + 60 * MIN), false);
  assert.equal(ATLAS.goesOn(null, board(), T), false);
});

test("the game rb gets, with the points it saw and the rest as extra", () => {
  const track = play({}, { my: 1 }, { turn: 2, active: "b", my: 1, their: 1 }, { turn: 3, my: 7, their: 1 });
  const m = plain(ATLAS.match(game(), track));
  assert.deepEqual([m.id, m.source, m.result, m.oppLegend, m.oppName, m.first, m.turns], ["atlas-g1", "atlas", "win", "OGN-249", "Eve", true, 3]);
  assert.deepEqual([m.me, m.opp], [{ conquer: 1, hold: 6, extra: 1 }, { conquer: 0, hold: 1, extra: 4 }]);
  assert.equal(m.log.reduce((n, l) => n + (l.who === "me" ? l.delta : 0), 0), 8);
  assert.equal(m.date, new Date(T + 20 * MIN).toISOString());
  assert.ok(!("game" in m) && !("series" in m) && !("deck" in m));
});

test("without a track only the score is known", () => {
  const m = plain(ATLAS.match(game({ matchFormat: "bo3", gameNumber: 2, seriesId: "s9" }), null));
  assert.deepEqual([m.me.extra, m.opp.extra, m.game, m.series, "log" in m, "first" in m], [8, 5, 2, "atlas-s9", false, false]);
});

test("more points seen than counted in the end: the last ones go", () => {
  const m = plain(ATLAS.match(game({}, { score: 2 }, { score: 0 }), play({}, { my: 2 }, { my: 3 })));
  assert.deepEqual([m.me, m.log], [{ conquer: 2, hold: 0, extra: 0 }, [{ turn: 1, who: "me", kind: "conquer", delta: 2 }]]);
});

test("corrected on Rift Atlas afterwards: only that is sent again", () => {
  const before = ATLAS.key(game()), now = game({ personalResult: "loss" });
  assert.notEqual(ATLAS.key(now), before);
  assert.deepEqual(plain(ATLAS.match(now, null, before)), { id: "atlas-g1", source: "atlas", result: "loss", oppLegend: "OGN-249", oppName: "Eve" });
  assert.equal(ATLAS.match(game({}, { score: 7 }), null, before).me.extra, 7);
});

test("the deck: the only one with the legend, the one opened from rb, the one picked last time", () => {
  const decks = [{ id: "d1", legend: "OGN-301", legendName: "Jinx, Loose Cannon", code: "CAAA" }, { id: "d2", legend: "OGN-249", legendName: "Volibear, Relentless Storm", code: "CBBB" }];
  const two = [...decks, { id: "d3", legend: "OGN-251", legendName: "Jinx, Loose Cannon", code: "CCCC" }], g = game();
  assert.equal(ATLAS.deckFor(g, decks, null, {}), "d1"); // another printing of the legend
  assert.equal(ATLAS.deckFor(g, [decks[1]], null, {}), null);
  assert.equal(ATLAS.deckFor(g, two, null, {}), null);
  assert.equal(ATLAS.deckFor(g, two, { code: "CCCC", at: T - 5 * MIN }, { jinxloosecannon: "d1" }), "d3");
  assert.equal(ATLAS.deckFor(g, two, { code: "CCCC", at: T - 2000 * MIN }, { jinxloosecannon: "d1" }), "d1");
  assert.equal(ATLAS.deckFor(g, two, { code: "CBBB", at: T - 5 * MIN }, {}), null); // a deck of another legend
});

test("the legend's name in a list", () => {
  assert.equal(ATLAS.legendIn("Legend:\n1 Jinx, Loose Cannon (OGN-301)\nChampion:\n1 Jinx, Demolitionist"), "Jinx, Loose Cannon");
  assert.equal(ATLAS.legendIn("Legend:\n1 Braum, Heart of the Freljord\n"), "Braum, Heart of the Freljord");
  assert.equal(ATLAS.legendIn(""), "");
});

test("the extension may only read Rift Atlas's page and talk to rb's server", () => {
  const m = JSON.parse(readFileSync(new URL("atlas/manifest.json", root), "utf8"));
  assert.deepEqual([m.permissions, m.host_permissions], [["storage"], ["https://rb-api.raumi.dev/*"]]);
  assert.deepEqual([...new Set(m.content_scripts.flatMap((c) => c.matches))], ["https://play.riftatlas.com/*"]);
});
