"use strict";
// What the extension makes of a game on Rift Atlas. No browser calls in here (test/atlas.test.mjs runs it in node).
//
// Two things are read, both of them on the page anyway:
//   the history  the answer the page gets when it shows your games: result, scores, names, legends
//   the board    score, turn and whose turn it is while you play: which points came when (a "track")
// The history decides what's saved; a track only adds the points by turn and who went first.

const ATLAS = {
  // the games in an answer, wherever they are in it, with the fields that are used and no others
  games(answer) {
    const out = [], isGame = (g) => g && typeof g.id === "string" && Array.isArray(g.players) && typeof g.startedAt === "number";
    const walk = (x, deep) => {
      if (!x || typeof x !== "object" || deep > 4) return;
      if (isGame(x)) { out.push(ATLAS.game(x)); return; }
      for (const v of Object.values(x)) walk(v, deep + 1);
    };
    walk(answer, 0);
    return out;
  },
  game: (g) => ({
    id: g.id, status: g.status, solo: !!g.soloLab, started: g.startedAt, ended: g.endedAt ?? null,
    format: g.matchFormat ?? null, number: g.gameNumber ?? null, series: g.seriesId ?? null,
    own: g.personalResult ?? null, winners: Array.isArray(g.winnerPlayerIds) ? g.winnerPlayerIds : [],
    players: g.players.map((p) => ({ id: p.playerId, you: !!p.isYou, name: p.name ?? "", score: Number.isFinite(p.score) ? p.score : null,
      legend: p.legend?.cardCode ?? null, legendName: p.legend?.name ?? "" })),
  }),
  me: (g) => g.players.find((p) => p.you),
  opp: (g) => g.players.find((p) => !p.you),

  // win, loss or draw; null for what isn't saved: a game still going, given up without a winner, against yourself, or
  // with more than two players (rb's games have one opponent)
  result(g) {
    if (g.solo || g.status === "in_progress" || g.players.length !== 2 || !ATLAS.me(g) || !ATLAS.opp(g)) return null;
    if (["win", "loss", "draw"].includes(g.own)) return g.own;
    if (g.status === "abandoned" || !g.winners.length) return null;
    return g.winners.includes(ATLAS.me(g).id) ? "win" : "loss";
  },

  // what was sent of a game, to notice when it's corrected on Rift Atlas afterwards
  key: (g) => JSON.stringify([ATLAS.result(g), ATLAS.me(g).score, ATLAS.opp(g).score, ATLAS.me(g).legend, ATLAS.opp(g).legend, ATLAS.opp(g).name]),

  // ---------- the board ----------

  // the board as it is now (s: {room, me, opp, phase, turn, step, active, my, their}) added to the track so far.
  // null between games. A track: {room, me, opp, started, seen, first, turn, step, active, my, their, log}
  follow(t, s, now) {
    if (s.phase !== "in_game" || !s.room || !s.me || !s.opp || !(s.turn > 0)) return null;
    if (!t || t.room !== s.room || t.me !== s.me || t.opp !== s.opp) {
      t = { room: s.room, me: s.me, opp: s.opp, started: now, first: null, turn: s.turn, step: s.step, active: s.active, my: 0, their: 0, log: [] };
    }
    const n = { ...t, seen: now, turn: s.turn, step: s.step, active: s.active, log: t.log };
    if (n.first == null && s.active) n.first = (s.turn % 2 === 1) === (s.active === s.me);
    // points for holding are given as the beginning phase ends, in one step with it (or with the turn before, as the
    // phase is usually skipped); whoever's turn it is gets the others by conquering
    const beginning = t.step === "beginning" || s.step === "beginning" || s.turn !== t.turn || s.active !== t.active;
    for (const [who, field, id] of [["me", "my", s.me], ["opp", "their", s.opp]]) {
      if (!Number.isFinite(s[field])) continue;
      const delta = s[field] - t[field];
      n[field] = s[field];
      if (delta > 0) n.log = [...n.log, { turn: s.turn, who, kind: s.active !== id ? "extra" : beginning ? "hold" : "conquer", delta }];
      else if (delta < 0) n.log = ATLAS.takeBack(n.log, who, -delta); // rewound, or corrected by hand
    }
    return n;
  },
  takeBack(log, who, n) {
    const out = [...log];
    for (let i = out.length - 1; i >= 0 && n > 0; i--) {
      if (out[i].who !== who) continue;
      const d = Math.min(n, out[i].delta);
      n -= d;
      if (d === out[i].delta) out.splice(i, 1); else out[i] = { ...out[i], delta: out[i].delta - d };
    }
    return out;
  },

  // the track of a game: of the same two players while it was played; if the ids don't tell, one seen for most of it
  trackOf(tracks, g) {
    const end = g.ended ?? g.started + 4 * 3600e3, from = g.started - 120e3, to = end + 120e3;
    const same = (t) => t.me === ATLAS.me(g).id && t.opp === ATLAS.opp(g).id;
    const shared = (t) => Math.min(t.seen, to) - Math.max(t.started, from);
    const most = (t) => g.ended != null && shared(t) > (g.ended - g.started) / 2;
    return tracks.filter((t) => (same(t) ? shared(t) >= 0 : most(t))).sort((a, b) => same(b) - same(a) || shared(b) - shared(a))[0] ?? null;
  },
  // whether a track noted before the page was loaded again is of the game that's on now
  goesOn: (t, s, now) => !!t && t.room === s.room && t.me === s.me && t.opp === s.opp && t.turn <= s.turn && now - t.seen < 1800e3,

  // ---------- the game as rb keeps it ----------

  // before: the key it was sent with, if it was. Then only what changed goes again, so nothing edited in rb is lost
  match(g, track, before = null) {
    const me = ATLAS.me(g), opp = ATLAS.opp(g);
    const m = { id: `atlas-${g.id}`, source: "atlas", result: ATLAS.result(g), oppLegend: opp.legend, oppName: opp.name };
    if (before) {
      const [, my, their] = JSON.parse(before);
      if (my === me.score && their === opp.score) return m;
    }
    m.date = new Date(g.ended ?? g.started).toISOString();
    if (g.format === "bo3") { m.game = g.number; if (g.series) m.series = `atlas-${g.series}`; }
    let log = track?.log ?? [];
    for (const [who, score] of [["me", me.score], ["opp", opp.score]]) {
      const sum = log.reduce((n, l) => n + (l.who === who ? l.delta : 0), 0), more = (score ?? sum) - sum;
      if (more > 0) log = [...log, { turn: track?.turn ?? 1, who, kind: "extra", delta: more }];
      else if (more < 0) log = ATLAS.takeBack(log, who, -more);
      m[who] = { conquer: 0, hold: 0, extra: 0 };
      for (const l of log) if (l.who === who) m[who][l.kind] += l.delta;
    }
    if (track) Object.assign(m, { log, turns: track.turn, first: track.first });
    return m;
  },

  // ---------- which of your decks it was ----------

  plain: (name) => String(name || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""),
  // the legend's name in a deck's list ("Legend:\n1 Jinx, Loose Cannon (OGN-301)")
  legendIn: (list) => (/^legend:?\s*\n\s*(?:\d+\s*x?\s+)?(.+?)\s*(?:\([A-Z]+-[^)]*\))?\s*$/im.exec(list || "") || [])[1] || "",
  // decks: [{id, legend, legendName, code}], opened: {code, at} the deck last opened from rb, chosen: {legend: deck id}
  // the only deck with that legend, else the one opened from rb for it, else the one picked last time; or null
  deckFor(g, decks, opened, chosen) {
    const me = ATLAS.me(g), name = ATLAS.plain(me.legendName);
    const fit = decks.filter((d) => (me.legend && d.legend === me.legend) || (name && ATLAS.plain(d.legendName) === name));
    if (fit.length < 2) return fit[0]?.id ?? null;
    const age = opened ? g.started - opened.at : Infinity;
    return (age > -60e3 && age < 12 * 3600e3 && fit.find((d) => d.code && d.code === opened.code)?.id)
      || fit.find((d) => d.id === chosen[name])?.id || null;
  },
};
