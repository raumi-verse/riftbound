"use strict";
// Keeps what the page's scripts noted and sends finished games to rb's sync server, with a token of its own that can only
// read decks and save games (the one the Tabletop Simulator table gets, for a code made in rb).
//
// In storage.local: token, since (when it was installed: games from before only go when asked to), tracks (the last
// boards), pending {game id: game} (not in rb yet), sent {game id: {key, at, …}}, opened {code, at}, chosen {legend:
// deck id}, error, report (what was seen, without names, for finding out why something doesn't work).

const API = "https://rb-api.raumi.dev", TRACKS = 20, PENDING = 500;
const store = browser.storage.local;
const FRESH = { token: null, since: 0, tracks: [], pending: {}, sent: {}, opened: null, chosen: {}, error: "", report: {} };
async function all() {
  const st = await store.get(FRESH);
  if (!st.since) await store.set({ since: st.since = Date.now() });
  return st;
}

// one thing at a time: two answers at once must not send a game twice
let line = Promise.resolve();
const inTurn = (f) => { const r = line.then(f); line = r.catch(() => {}); return r; };

async function call(method, path, body, token) {
  let r;
  try {
    r = await fetch(API + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body) });
  } catch { throw new Error("rb's server can't be reached"); }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && token) { await store.set({ token: null }); throw new Error("rb doesn't know this login any more: connect again"); }
  if (!r.ok) throw Object.assign(new Error(data.error || `rb's server answered ${r.status}`), { status: r.status });
  return data;
}

let decks = null; // {at, list}
async function myDecks(token) {
  if (decks && Date.now() - decks.at < 300e3) return decks.list;
  const list = await Promise.all((await call("GET", "/tts/decks", null, token)).map(async (d) => {
    const v = await call("GET", `/tts/deck/${encodeURIComponent(d.id)}`, null, token).catch(() => ({})); // one without a list
    return { id: d.id, name: d.name, legend: d.legend, legendName: ATLAS.legendIn(v.list), code: v.code || "" };
  }));
  decks = { at: Date.now(), list };
  return list;
}

// sends what's waiting; the games from before the extension only with `older`
async function flush(older = false) {
  const st = await all();
  const due = Object.values(st.pending).filter((g) => older || g.started >= st.since || st.sent[g.id]).sort((a, b) => a.started - b.started);
  if (!due.length || !st.token) return;
  let error = "";
  for (const g of due) {
    const before = st.sent[g.id];
    try {
      const m = ATLAS.match(g, ATLAS.trackOf(st.tracks, g), before?.key);
      const deck = before ? null : ATLAS.deckFor(g, await myDecks(st.token), st.opened, st.chosen);
      if (deck) m.deck = deck;
      await call("POST", "/tts/match", m, st.token);
      st.sent[g.id] = { key: ATLAS.key(g), at: g.ended ?? g.started, deck: before ? before.deck : deck, result: m.result, legend: ATLAS.me(g).legendName,
        opp: ATLAS.opp(g).legendName, score: [ATLAS.me(g).score, ATLAS.opp(g).score], turns: m.turns ?? before?.turns ?? null };
      delete st.pending[g.id];
      await store.set({ sent: st.sent, pending: st.pending });
    } catch (e) {
      error = e.message;
      if (e.status !== 400) break; // only this game is refused: the others may still go
    }
  }
  await store.set({ error });
}

async function noteGames(games) {
  const { pending, sent, report } = await all();
  for (const g of games) {
    if (!ATLAS.result(g)) continue;
    if (sent[g.id]?.key === ATLAS.key(g)) delete pending[g.id]; else pending[g.id] = g;
  }
  const kept = Object.values(pending).sort((a, b) => b.started - a.started).slice(0, PENDING);
  report.history = { at: new Date().toISOString(), answers: (report.history?.answers || 0) + 1, games: games.length, usable: games.filter((g) => ATLAS.result(g)).length,
    statuses: [...new Set(games.map((g) => `${g.status}/${g.format}/${g.players.length}${g.solo ? "/solo" : ""}`))], legends: games.slice(0, 3).flatMap((g) => g.players.map((p) => p.legend)) };
  await store.set({ pending: Object.fromEntries(kept.map((g) => [g.id, g])), report });
  await flush();
}

async function noteTrack(t) {
  const { tracks, report } = await all();
  const rest = tracks.filter((x) => !(x.room === t.room && x.started === t.started));
  report.board = { at: new Date().toISOString(), turn: t.turn, step: t.step, first: t.first, score: [t.my, t.their], points: t.log.map((l) => `${l.turn}${l.who === "me" ? "m" : "o"}${l.kind[0]}${l.delta}`).join(" ") };
  await store.set({ tracks: [...rest, t].slice(-TRACKS), report });
}

// what the popup shows
async function state() {
  const st = await all();
  const older = Object.values(st.pending).filter((g) => g.started < st.since && !st.sent[g.id]).length;
  let list = [];
  if (st.token) try { list = await myDecks(st.token); } catch { /* the games are shown anyway */ }
  return { connected: !!(await all()).token, older, waiting: Object.keys(st.pending).length - older, error: st.error,
    sent: Object.entries(st.sent).map(([id, s]) => ({ id, ...s })).sort((a, b) => b.at - a.at).slice(0, 8), decks: list.map(({ id, name }) => ({ id, name })) };
}

const ON = {
  games: ({ games }) => inTurn(() => noteGames(games)),
  track: ({ track }) => inTurn(() => noteTrack(track)),
  "track?": async ({ room }) => (await all()).tracks.findLast((t) => t.room === room) ?? null,
  opened: ({ code }) => store.set({ opened: { code, at: Date.now() } }),
  state,
  // "rb login ABCD-EFGH" as rb shows it for the table, or only the code
  connect: ({ code }) => inTurn(async () => {
    const { token } = await call("POST", "/tts/login", { code: String(code).trim().replace(/^rb\s+login\s+/i, "") });
    decks = null;
    await store.set({ token, error: "" });
    await flush();
  }),
  disconnect: () => inTurn(async () => {
    const { token } = await all();
    if (token) await call("POST", "/logout", {}, token).catch(() => {});
    decks = null;
    await store.set({ token: null, error: "" });
  }),
  older: () => inTurn(() => flush(true)),
  retry: () => inTurn(() => { decks = null; return flush(); }),
  deck: ({ id, deck }) => inTurn(async () => {
    const { token, sent, chosen } = await all();
    await call("POST", "/tts/match", { id: `atlas-${id}`, source: "atlas", deck }, token);
    sent[id].deck = deck;
    await store.set({ sent, chosen: { ...chosen, [ATLAS.plain(sent[id].legend)]: deck } });
  }),
  report: async () => { const { report, error, pending, sent, tracks } = await all(); return { version: browser.runtime.getManifest().version, error, pending: Object.keys(pending).length, sent: Object.keys(sent).length, tracks: tracks.length, ...report }; },
};
// an error goes back as {error}: thrown, the popup would only get its text wrapped in the browser's own
browser.runtime.onMessage.addListener((m) => { const f = Object.hasOwn(ON, m?.type) && ON[m.type]; return f ? Promise.resolve(f(m)).catch((e) => ({ error: e.message })) : undefined; });
inTurn(() => flush()); // also notes when it was installed
