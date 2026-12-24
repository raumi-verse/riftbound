"use strict";
// Beside Rift Atlas's page: passes on the games of the history (page.js) and follows the board during a game.

const tell = (type, data) => browser.runtime.sendMessage({ type, ...data }).catch(() => { /* the extension was just updated */ });

window.addEventListener("message", (e) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.rb !== "history") return;
  tell("games", { games: ATLAS.games(e.data.answer) });
});

// opened from a deck in rb: the link has its code
const code = new URLSearchParams(location.search).get("deckCode");
if (code) tell("opened", { code });

const BOARD = '[data-testid="game-state"]';
const WATCHED = ["data-room-phase", "data-turn-number", "data-turn-step", "data-active-player-id", "data-viewer-score", "data-opponent-score", "data-room-code"];
let board = null, track = null, asked = "", asking = false;

function read() {
  const a = (el, name) => { const v = el?.getAttribute(name); return v && v !== "unknown" ? v : null; };
  const number = (name) => { const v = a(board, name); return v == null ? NaN : +v; };
  return { room: a(board.querySelector("[data-room-code]"), "data-room-code"), phase: a(board, "data-room-phase"), mode: a(board, "data-room-mode"),
    me: a(board, "data-viewer-player-id"), opp: a(board, "data-opponent-player-id"), active: a(board, "data-active-player-id"),
    turn: number("data-turn-number"), step: a(board.querySelector("[data-turn-step]"), "data-turn-step"), my: number("data-viewer-score"), their: number("data-opponent-score") };
}

async function look() {
  if (!board?.isConnected || asking) return;
  let s = read();
  if (s.mode && s.mode !== "multiplayer") return;
  // a room seen for the first time since the page was loaded: perhaps in the middle of a game noted before
  if (s.phase === "in_game" && s.room && asked !== s.room) {
    asked = s.room;
    asking = true;
    const old = await browser.runtime.sendMessage({ type: "track?", room: s.room }).catch(() => null);
    asking = false;
    if (!board?.isConnected) return;
    s = read();
    if (!track && ATLAS.goesOn(old, s, Date.now())) track = old;
  }
  const next = ATLAS.follow(track, s, Date.now());
  const changed = next && (!track || ["started", "turn", "my", "their"].some((k) => next[k] !== track[k]));
  track = next;
  if (changed) tell("track", { track });
}

// a new board comes with every room; its own changes are few, so only those are listened to
const watch = new MutationObserver(look);
setInterval(() => {
  const el = document.querySelector(BOARD);
  if (el === board) return;
  watch.disconnect();
  board = el;
  if (el) { watch.observe(el, { attributes: true, subtree: true, attributeFilter: WATCHED }); look(); }
}, 1000);
