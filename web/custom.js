"use strict";
// Your own cards, made on custom.html: records of your account, put among the cards when a page loads, so they can be
// found, built with and taken to the Tabletop Simulator table (server.py's /tts/…). They aren't in cards.js, and a search
// leaves them out unless it asks (is:custom) or Custom is on (query.js run). No DOM. Needs cards.js and store.js, before query.js.
//
//   card   "CUS-001": {name, type, supertype, champion, domains: [], energy, might (gear: what it gives), power, rarity,
//          tags: [], text, flavour, artist, makes: [token names or ids of yours], replaces: the table's token
//          this one comes instead of, for you ("Recruit"), pic, table, drawn, gone, created}
//          pic: the id of its picture on the server (POST /pics), or an address; table: a battlefield's, turned as the
//          table wants it; drawn: the picture was drawn from the values, not given; gone: taken out, kept for old decks

const CUSTOM = (() => {
  const SET = "CUS", IS_ID = /^CUS-\d+$/i;
  const server = () => {
    let at = null;
    try { at = JSON.parse(localStorage.getItem("rb-sync"))?.server; } catch { /* not logged in, or no storage */ }
    return (at || window.SETTINGS?.syncServer || "https://rb-api.raumi.dev").replace(/\/+$/, "");
  };
  const pic = (ref) => (!ref ? null : /^https?:/.test(ref) ? ref : `${server()}/pics/${ref}.jpg`);
  // a record as cards.js has its cards
  function card(id, d) {
    const name = d.name || id, champion = d.champion || (d.type === "Legend" ? name.split(", ")[0] : null), unit = /Unit/.test(d.type), rarity = d.rarity || "Common";
    return {
      id, name, champion, role: !champion ? null : d.type === "Legend" ? 0 : d.supertype === "Champion" ? 1 : d.supertype === "Signature" ? 2 : 3,
      type: d.type || "Unit", supertype: d.supertype || null, domains: d.domains || [], energy: d.energy || 0, might: unit ? d.might || 0 : 0, power: d.power || 0, rarity,
      tags: [...new Set([...(d.tags || []), ...(champion ? [champion] : [])])], text: d.text || "", alltext: d.text || "", flavour: d.flavour || null, banned: null,
      landscape: d.type === "Battlefield", custom: true, ...(d.gone ? { gone: true } : {}),
      printings: [{ id, set: SET, num: Number(id.split("-")[1]) || null, rarity, kind: "", alt: false, overnumbered: false, signature: false, promo: false,
        artist: d.artist || null, img: pic(d.pic), foil: "no", langs: {} }],
    };
  }
  const all = () => STORE.all("card").filter((r) => IS_ID.test(r.id)).map(({ id, data }) => ({ id, ...data })).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  // the next free number; of those taken out too, as decks may still name them
  const nextId = () => `${SET}-${String(Math.max(0, ...all().map((c) => Number(c.id.split("-")[1]))) + 1).padStart(3, "0")}`;
  // is it in a version of a deck, a deck being built, or a game?
  const used = (id) => {
    const has = (s) => ` ${s || ""} `.includes(` ${id} `);
    return STORE.all("deckver").some((v) => has(v.data.ids) || has(v.data.side)) || STORE.all("draft").some(({ data: d }) => d.legend === id || d.cards?.[id] || d.side?.[id])
      || STORE.all("match").some((m) => m.data.oppLegend === id) || STORE.get("game", "current")?.oppLegend === id;
  };
  const stamp = () => JSON.stringify(all());

  // among the page's cards; one named like a real card says it's yours, as lists go by name
  const mine = all(), loaded = stamp();
  if (mine.length && window.DATA) {
    const names = new Set(window.DATA.cards.map((c) => c.name.toLowerCase()));
    window.DATA.cards.push(...mine.map((r) => { const c = card(r.id, r); return names.has(c.name.toLowerCase()) ? { ...c, name: `${c.name} (custom)` } : c; }));
    window.DATA.sets.push({ id: SET, name: "Custom", date: "9999-12-31" });
  }
  return { SET, IS_ID, card, all, pic, nextId, used, any: mine.some((c) => !c.gone), changed: () => stamp() !== loaded };
})();
