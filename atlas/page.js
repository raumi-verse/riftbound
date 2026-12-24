"use strict";
// Runs in Rift Atlas's own page, before its scripts: when the page has asked for your game history, the answer is also
// handed to board.js. Nothing is asked for that the page doesn't ask itself, and the request (it carries the login)
// isn't looked at beyond its address.
(() => {
  const HISTORY = /\/rpc\/gameHistory:list(Brief)?$/, real = window.fetch;
  window.fetch = function (input) {
    const got = real.apply(this, arguments);
    try {
      const url = new URL(typeof input === "string" ? input : input?.url ?? String(input), location.href);
      if (HISTORY.test(decodeURIComponent(url.pathname))) {
        got.then((r) => (r.ok ? r.clone().json() : null))
          .then((answer) => answer && window.postMessage({ rb: "history", answer }, location.origin)).catch(() => {});
      }
    } catch { /* the page's own business */ }
    return got;
  };
})();
