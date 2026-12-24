"use strict";
// The button's window: connect to rb, what was saved, games from before.

const main = document.querySelector("main");
const ask = (type, data) => browser.runtime.sendMessage({ type, ...data });
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null && k !== "")); return e; };
const short = (name) => (name || "?").split(",")[0];

async function draw(note = "") {
  const s = await ask("state");
  const run = (b, type, data, done = "") => { b.onclick = async () => { b.disabled = true; const r = await ask(type, data); draw(r?.error || done); }; return b; };
  const out = [el("h1", { textContent: "rb for Rift Atlas" })];
  const error = note || s.error;
  if (!s.connected) {
    const input = el("input", { placeholder: "Code from rb", autocomplete: "off", spellcheck: false, required: true });
    input.setAttribute("aria-label", "Code from rb");
    const form = el("form", {}, input, el("button", { textContent: "Connect" }));
    form.onsubmit = async (e) => { e.preventDefault(); form.lastChild.disabled = true; const r = await ask("connect", { code: input.value }); draw(r?.error); };
    out.push(el("p", { textContent: "In rb, open your account and choose New code. Paste it here:" }), form);
    if (s.waiting) out.push(el("small", { textContent: `${s.waiting} ${s.waiting === 1 ? "game is" : "games are"} waiting to be saved.` }));
  } else if (!s.sent.length) {
    out.push(el("p", { textContent: "Connected. A game you finish is saved when you're back in the lobby or open Game history." }));
  }
  if (error) out.push(el("p", { className: "err", textContent: error }));
  if (s.connected && s.waiting) out.push(el("div", { className: "row" }, el("span", { className: "soft", textContent: `${s.waiting} not saved yet` }), run(el("button", { textContent: "Try again" }), "retry")));
  if (s.connected && s.older) {
    out.push(el("div", { className: "row" }, el("span", { textContent: `${s.older} earlier ${s.older === 1 ? "game" : "games"} in your history` }), run(el("button", { textContent: "Add to rb" }), "older")),
      el("small", { textContent: "Scroll down in Game history for more of them." }));
  }
  if (s.sent.length) {
    out.push(el("ul", {}, ...s.sent.map((g) => {
      const deck = s.decks.find((d) => d.id === g.deck);
      const row = el("li", { className: g.result }, el("span", { textContent: `${short(g.legend)} vs ${short(g.opp)}` }), el("b", { textContent: `${g.result} ${g.score[0] ?? "?"}–${g.score[1] ?? "?"}` }),
        el("small", { textContent: [new Date(g.at).toLocaleDateString(undefined, { day: "numeric", month: "short" }), g.turns ? `${g.turns} turns` : "", deck?.name].filter(Boolean).join(" · ") }));
      if (!g.deck && s.decks.length) {
        const pick = el("select", {}, el("option", { value: "", textContent: "Which deck was it?" }), ...s.decks.map((d) => el("option", { value: d.id, textContent: d.name })));
        pick.setAttribute("aria-label", "Deck");
        pick.onchange = async () => { const r = await ask("deck", { id: g.id, deck: pick.value }); draw(r?.error); };
        row.append(pick);
      }
      return row;
    })));
  }
  const report = el("button", { className: "text", textContent: "Copy report", title: "What the extension saw, without names" });
  report.onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(await ask("report"), null, 1)); report.textContent = "Copied"; };
  const open = el("button", { className: "text", textContent: "Open rb" });
  open.onclick = () => { browser.tabs.create({ url: "https://rb.raumi.dev/decks.html" }); window.close(); };
  out.push(el("footer", {}, open, report, ...(s.connected ? [run(el("button", { className: "text", textContent: "Disconnect" }), "disconnect")] : [])));
  main.replaceChildren(...out);
}
draw();
