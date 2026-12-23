"use strict";
// Sharing a deck or the collection: the sheet with its link and "send to a friend", and what friends sent (records of the
// kind "sent", which the server writes: {what: "deck"|"coll", from, note, created, deck | share, scope}). decks.js and
// collection-page.js show what's shared, at #s/<link id> and #o/<sent record's id>. Needs ui.js, store.js, sync.js, custom.js,
// for a deck library.js.

const SHARE = (() => {
  const PAGE = { deck: "decks", coll: "collection" };
  const loggedIn = () => SYNC.state().status !== "local";
  const date = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
  function address(kind, id) {
    const web = location.protocol.startsWith("http"), tidy = !web || (window.SETTINGS?.cleanAddresses || []).includes(location.host);
    return `${new URL(PAGE[kind] + (tidy ? "" : ".html"), web ? location.href : "https://rb.raumi.dev/").href}#s/${id}`;
  }
  const oldServer = (e) => (e.status === 404 && /^not found$/i.test(e.message) ? "The server can't share yet: it needs the newest server.py" : e.message);

  // what a link shows, kept while the page is open. -> the server's answer, or {error}
  const seen = new Map();
  async function get(id) {
    if (!seen.has(id)) {
      try { seen.set(id, await SYNC.call("GET", `/shared/${encodeURIComponent(id)}`)); } catch (e) { return { error: oldServer(e) }; }
    }
    return seen.get(id);
  }

  const sentTo = () => { try { return JSON.parse(localStorage.getItem("rb-sent-to")) || []; } catch { return []; } };
  const remember = (name) => { try { localStorage.setItem("rb-sent-to", JSON.stringify([name, ...sentTo().filter((n) => n.toLowerCase() !== name.toLowerCase())].slice(0, 20))); } catch { /* */ } };

  // kind "deck": ref its id; kind "coll": the sheet asks whether everything or the spares
  async function open(kind, { ref = "all", name = "" } = {}) {
    if (!loggedIn()) return toast("Log in first (top right): the server keeps what you share");
    if (kind === "deck") LIB.noteTokens(ref);
    const spares = kind === "coll" ? STORE.all("aside").reduce((n, r) => n + Object.values(r.data).reduce((a, b) => a + b, 0), 0) : 0;
    const d = sheet({ title: kind === "deck" ? `Share ${name}` : "Share your collection", cls: "share", html: `<div class="stack">
      ${kind === "coll" ? `<form class="scope">${seg("What they see", "scope", [["all", "Everything"], ["spares", `Only the spares (${spares})`]], ref)}</form>` : ""}
      <section><h3>With a link</h3><div class="link"><p class="note">loading…</p></div></section>
      <section><h3>Send to a friend</h3><form class="fields">
        <label class="field"><span>Their account name</span><input name="to" list="sent-to" maxlength="80" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
        <datalist id="sent-to">${sentTo().map((n) => `<option>${esc(n)}</option>`).join("")}</datalist>
        <label class="field"><span>Note</span><input name="note" maxlength="500" autocomplete="off"></label>
        <p class="err" role="alert"></p>
        <div class="row end"><button class="btn filled">Send</button></div></form></section></div>` });
    const box = $(".link", d), f = $("form.fields", d);
    let links = null;
    const says = () => (kind === "deck" ? "Anybody with the link sees the list, its custom cards and tokens, also after you change them. Not your notes, tags or games."
      : ref === "all" ? "Anybody with the link sees every card you have and how many, as it is that day. Not your decks or games." : "Anybody with the link sees the copies you put aside as spares, nothing else.");
    function draw() {
      const l = links.find((x) => x.kind === kind && x.ref === ref), url = l && address(kind, l.id);
      box.innerHTML = `${l ? `<div class="row"><input readonly value="${esc(url)}" aria-label="Link"><button type="button" class="btn filled copy">Copy</button><button type="button" class="btn text danger-text stop">Stop</button></div>` : `<button type="button" class="btn tonal make">Make a link</button>`}<p class="note">${says()}</p>`;
      const copy = async () => { try { await navigator.clipboard.writeText(address(kind, links.find((x) => x.kind === kind && x.ref === ref).id)); toast("Link copied"); } catch { $("input", box)?.select(); } };
      if (l) {
        $(".copy", box).onclick = copy;
        $(".stop", box).onclick = async () => { try { await SYNC.call("DELETE", `/shares/${l.id}`); links = links.filter((x) => x !== l); draw(); toast("The link doesn't work any more"); } catch (e) { toast(e.message); } };
      } else $(".make", box).onclick = async (e) => {
        e.target.disabled = true;
        try { await SYNC.now(); links.push({ kind, ref, ...(await SYNC.call("POST", "/shares", { kind, ref })) }); draw(); copy(); } catch (x) { toast(oldServer(x)); e.target.disabled = false; }
      };
    }
    if (kind === "coll") $(".scope", d).onchange = (e) => { ref = e.target.value; if (links) draw(); };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = $("button.filled", f), to = f.elements.to.value.trim();
      $(".err", f).textContent = "";
      b.disabled = true;
      try {
        await SYNC.now();
        await SYNC.call("POST", "/send", { to, kind, ref, note: f.elements.note.value.trim() });
        remember(to);
        d.close();
        toast(`Sent to ${to}`);
      } catch (x) { $(".err", f).textContent = oldServer(x); b.disabled = false; }
    };
    try { links = await SYNC.call("GET", "/shares"); if (d.open) draw(); } catch (e) { box.innerHTML = `<p class="note">${esc(oldServer(e))}</p>`; }
  }

  // ---------- what friends sent ----------

  const offers = (what) => STORE.all("sent").filter((r) => r.data.what === what).sort((a, b) => (b.data.created || "").localeCompare(a.data.created || ""));
  const offersHtml = (what) => offers(what).map(({ id, data: o }) => `<div class="note-bar offer" data-offer="${esc(id)}"><span><b>${esc(what === "deck" ? o.deck?.name || "A deck" : o.scope === "spares" ? "Spares" : "Their collection")}</b> from ${esc(o.from)} <small>${date(o.created)}</small>${o.note ? `<br><q>${esc(o.note)}</q>` : ""}</span>
    <a class="btn tonal" href="${what === "deck" ? `#o/${esc(id)}` : `#s/${esc(encodeURIComponent(o.share || ""))}`}">Look</a><button type="button" class="btn text" data-dismiss>Dismiss</button><button type="button" class="btn text danger-text" data-block>Block</button></div>`).join("");
  async function block(name) {
    if (!(await ask(`${name} can't send you anything any more, and isn't told. What they sent goes. You can undo this in your account sheet.`, { yes: `Block ${name}`, danger: true }))) return false;
    STORE.put("block", name.toLowerCase(), { name, created: new Date().toISOString() });
    for (const r of STORE.all("sent")) if (r.data.from === name) STORE.del("sent", r.id);
    return true;
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-offer] [data-dismiss], [data-offer] [data-block]");
    if (!b) return;
    const id = b.closest("[data-offer]").dataset.offer, o = STORE.get("sent", id);
    if (!o) return;
    if ("block" in b.dataset) return void block(o.from);
    STORE.del("sent", id);
    toast("Dismissed", { undo: () => STORE.put("sent", id, o) });
  });

  // a shared deck into your decks, its custom cards into yours; into: the deck of yours it's a new version of
  async function add(data, into = null) {
    await SYNC.now(); // the next numbers for cards, after what other devices made
    const { list, ids, instead } = CUSTOM.take(data), name = String(data.name || "").slice(0, 200);
    // what you chose for your copy stays, but a token that came with somebody's deck gives way to the one that comes now
    for (const [t, id] of Object.entries((into && LIB.deck(into)?.instead) || {})) if (!instead[t] || !(id && STORE.get("card", id)?.origin)) instead[t] = id;
    const r = LIB.save(into, list, { origin: String(data.origin || ""), ...(Object.keys(instead).length ? { instead } : {}), ...(into ? {} : { name: name || "Shared deck" }) });
    keepPictures(ids);
    return r;
  }
  // a copy of their pictures for your account, as they go when the other's card does
  async function keepPictures(ids) {
    if (!loggedIn()) return;
    const refs = new Set(ids.flatMap((id) => { const c = STORE.get("card", id); return [c?.pic, c?.table]; }).filter(Boolean));
    for (const id of refs) try { await SYNC.call("POST", "/pics", { id }); } catch (e) { return toast(`A picture couldn't be kept: ${e.message}`); }
  }
  return { open, get, offers, offersHtml, block, add, date, address, loggedIn };
})();
