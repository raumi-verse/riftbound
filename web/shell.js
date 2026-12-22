"use strict";
// What every page has around its content: the bar of the game being played (store record game/current), above the
// navigation, and the service worker. Needs query.js, store.js and ui.js first.

(() => {
  // cards of your own changed on another device or tab: the page has them from when it loaded
  if (typeof CUSTOM !== "undefined" && document.body.dataset.page !== "custom") {
    let told = false;
    STORE.on((kinds) => { if (kinds.has("card") && !told && CUSTOM.changed()) { told = true; toast("Your custom cards changed", { act: ["Reload", () => location.reload()] }); } });
  }
  // rb.raumi.dev/decks instead of /decks.html, where the server knows both (settings' cleanAddresses)
  if ((window.SETTINGS?.cleanAddresses || []).includes(location.host) && /\.html$/.test(location.pathname)) {
    history.replaceState(history.state, "", location.pathname.replace(/(index)?\.html$/, "") + location.search + location.hash);
  }
  if (document.body.dataset.page !== "play") {
    const bar = document.createElement("a");
    bar.id = "now";
    bar.href = "play.html";
    document.body.append(bar);
    const sum = (s) => ["conquer", "hold", "extra"].reduce((n, k) => n + (s?.[k] || 0), 0);
    const show = () => {
      const g = STORE.get("game", "current");
      bar.hidden = !g;
      document.body.toggleAttribute("data-now", !!g);
      if (!g) return;
      const deck = STORE.get("deck", g.deck), legend = CARDS.find((c) => c.id === deck?.legend), opp = CARDS.find((c) => c.id === g.oppLegend);
      bar.style.cssText = domainStyle(legend);
      bar.innerHTML = `${coverPic(deck)}
        <span class="txt"><b>${esc(deck?.name || "Game")}</b><small>vs ${esc(g.oppName || opp?.champion || "opponent")} · turn ${g.turn}</small></span>
        <span class="score">${sum(g.me)}–${sum(g.opp)}</span><span class="go" aria-hidden="true">▶</span>`;
      bar.setAttribute("aria-label", `Back to the game, ${sum(g.me)} to ${sum(g.opp)}`);
    };
    STORE.on((kinds) => { if (kinds.has("game") || kinds.has("deck")) show(); });
    show();
  }
  // what friends sent: a dot on the page it waits on, and a word when it comes
  const links = { deck: "decks", coll: "collection" }, waiting = () => STORE.all("sent"), known = new Set(waiting().map((r) => r.id));
  const dots = () => { for (const [what, page] of Object.entries(links)) document.querySelector(`nav.pages a[href="${page}.html"]`)?.toggleAttribute("data-new", waiting().some((r) => r.data.what === what)); };
  STORE.on((kinds) => {
    if (!kinds.has("sent")) return;
    dots();
    const fresh = waiting().filter((r) => !known.has(r.id)), o = fresh.at(-1);
    for (const r of fresh) known.add(r.id);
    if (o) toast(`${o.data.from} ${o.data.what === "deck" ? "sent you a deck" : "shared their collection"}`, { act: ["Look", () => { location.href = `${links[o.data.what]}.html#${o.data.what === "deck" ? `o/${o.id}` : `s/${encodeURIComponent(o.data.share)}`}`; }] });
  });
  dots();
  // offline use on the website (sw.js); file:// has no service workers
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js");
})();
