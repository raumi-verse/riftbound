"use strict";
// Your own cards as files, from the Custom cards page: sheets to print and cut (PDF), pictures with bleed for a print shop,
// plain pictures, and what they're made of (values, artwork, frames).
//
//   EXPORT.zip([{name, bytes}])                     -> Blob, stored without compression: pictures don't get smaller
//   EXPORT.pdf({paper, images, pages, marks})       -> Blob; everything in mm from the top left
//   EXPORT.dpi(png bytes, n)                        -> the same picture, saying how large it is
//   EXPORT.layout(n, paper)                         -> where n cards go on sheets of nine, and the cutting marks
//   exportSheet()                                   -> the dialog
//
// Needs custom-page.js, face.js and library.js first (the dialog only).

const CARD_MM = { w: 63, h: 88, bleed: 3 }, PAPERS = { A4: [210, 297], Letter: [215.9, 279.4] };

const EXPORT = (() => {
  const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (bytes) => { let c = ~0; for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const text = (s) => new TextEncoder().encode(s);
  // numbers of so many bytes each, the lowest byte first
  const le = (...list) => { const out = []; for (const [v, n] of list) for (let i = 0; i < n; i++) out.push(Math.floor(v / 256 ** i) & 255); return new Uint8Array(out); };

  function zip(files, now = new Date()) {
    const parts = [], dir = [], time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    let at = 0, long = 0;
    for (const { name, bytes } of files) {
      const n = text(name), same = [[20, 2], [0x800, 2], [0, 2], [time, 2], [day, 2], [crc(bytes), 4], [bytes.length, 4], [bytes.length, 4], [n.length, 2], [0, 2]]; // 0x800: names in UTF-8
      const head = le([0x04034b50, 4], ...same), entry = le([0x02014b50, 4], [20, 2], ...same, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]);
      parts.push(head, n, bytes);
      dir.push(entry, n);
      at += head.length + n.length + bytes.length;
      long += entry.length + n.length;
    }
    return new Blob([...parts, ...dir, le([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [long, 4], [at, 4], [0, 2])], { type: "application/zip" });
  }

  // a PNG's size in the world goes right after its first chunk
  function dpi(png, n) {
    const be = (v) => [24, 16, 8, 0].map((s) => (v >>> s) & 255), each = Math.round(n / 0.0254), body = new Uint8Array([...text("pHYs"), ...be(each), ...be(each), 1]);
    const out = new Uint8Array(png.length + 21);
    out.set(png.subarray(0, 33)); out.set([0, 0, 0, 9], 33); out.set(body, 37); out.set(be(crc(body)), 50); out.set(png.subarray(33), 54);
    return out;
  }

  // images: [{bytes (JPEG), w, h}]; pages: [[{image, x, y, w, h}]]; marks: per page [[x1, y1, x2, y2]]
  function pdf({ paper, images, pages, marks = [] }) {
    const parts = [], starts = [], mm = (v) => ((v * 72) / 25.4).toFixed(3);
    let at = 0;
    const put = (x) => { const b = typeof x === "string" ? text(x) : x; parts.push(b); at += b.length; };
    const obj = (n, head, body) => { starts[n] = at; put(`${n} 0 obj\n${body ? head.replace(">>", `/Length ${body.length} >>`) : head}\n`); if (body) { put("stream\n"); put(body); put("\nendstream\n"); } put("endobj\n"); };
    const img = (i) => 3 + i, page = (i) => 3 + images.length + 2 * i;
    put("%PDF-1.4\n"); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
    obj(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>");
    obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${page(i)} 0 R`).join(" ")}] /MediaBox [0 0 ${paper.map(mm).join(" ")}] >>`);
    images.forEach((x, i) => obj(img(i), `<< /Type /XObject /Subtype /Image /Width ${x.w} /Height ${x.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode >>`, x.bytes));
    pages.forEach((list, i) => {
      const used = [...new Set(list.map((x) => x.image))];
      obj(page(i), `<< /Type /Page /Parent 2 0 R /Contents ${page(i) + 1} 0 R /Resources << /XObject << ${used.map((k) => `/I${k} ${img(k)} 0 R`).join(" ")} >> >> >>`);
      obj(page(i) + 1, "<< >>", text([...list.map((x) => `q ${mm(x.w)} 0 0 ${mm(x.h)} ${mm(x.x)} ${mm(paper[1] - x.y - x.h)} cm /I${x.image} Do Q`),
        "0.4 w 0.45 G", ...(marks[i] || []).map(([a, b, c, d]) => `${mm(a)} ${mm(paper[1] - b)} m ${mm(c)} ${mm(paper[1] - d)} l S`)].join("\n")));
    });
    const table = at, n = starts.length;
    put(`xref\n0 ${n}\n0000000000 65535 f \n${starts.slice(1).map((s) => `${String(s).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
    return new Blob(parts, { type: "application/pdf" });
  }

  // nine to a sheet, edge to edge, so one cut parts two cards. -> {pages: [[{x, y, w, h}]], marks}
  function layout(n, paper) {
    const { w, h } = CARD_MM, left = (paper[0] - 3 * w) / 2, top = (paper[1] - 3 * h) / 2, pages = [], marks = [], off = 1.5, long = Math.min(5, top - off - 1);
    for (let i = 0; i < n; i += 9) {
      const here = Math.min(9, n - i), cols = Math.min(3, here), rows = Math.ceil(here / 3), right = left + cols * w, low = top + rows * h;
      pages.push(Array.from({ length: here }, (_, k) => ({ x: left + (k % 3) * w, y: top + Math.floor(k / 3) * h, w, h })));
      marks.push([...Array.from({ length: cols + 1 }, (_, c) => left + c * w).flatMap((x) => [[x, top - off - long, x, top - off], [x, low + off, x, low + off + long]]),
        ...Array.from({ length: rows + 1 }, (_, r) => top + r * h).flatMap((y) => [[left - off - long, y, left - off, y], [right + off, y, right + off + long, y]])]);
    }
    return { pages, marks };
  }

  // the card's edge mirrored around it, so a cut that's a little off shows no white
  function bleed(face) {
    const { width: w, height: h } = face, b = Math.round((Math.min(w, h) / CARD_MM.w) * CARD_MM.bleed), c = canvasOf(w + 2 * b, h + 2 * b), g = c.getContext("2d");
    for (const y of [-1, 0, 1]) for (const x of [-1, 0, 1]) {
      g.setTransform(x ? -1 : 1, 0, 0, y ? -1 : 1, x > 0 ? b + 2 * w : b, y > 0 ? b + 2 * h : b);
      g.drawImage(face, 0, 0);
    }
    return c;
  }
  // a file's name on every system
  const fileName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 80) || "card";
  return { zip, pdf, dpi, layout, bleed, fileName, crc };
})();

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const blobOf = (canvas, type, q) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("the browser can't make a picture that large"))), type, q));

// A saved card's face, drawn anew at scale times its size if everything for that is here, else its kept picture.
// -> {face, sharp: drawn anew}, or null: it has no picture
async function faceFor(rec, scale) {
  if (rec.drawn) try {
    const look = await lookOf(rec);
    if (!fontsAsked(look.frame, rec.frame, rec.fonts).length && !demoGone(rec, look.frame).length) return { face: await painted(rec, { ...look, scale }), sharp: true };
  } catch { /* offline, or a file of it is gone: the kept picture will do */ }
  const url = CUSTOM.pic(rec.pic);
  if (!url) return null;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`the picture of ${rec.name} can't be loaded`);
  return { face: faceOf(await createImageBitmap(await r.blob()), rec.type), sharp: false };
}

// what: "sheet", "shop", "png" or "source"; picks: [{rec, n: copies}]. -> {blob, name, said: [what to know about it]}
async function exported(what, picks, paper, step) {
  const files = [], images = [], order = [], none = [], soft = [], day = new Date().toISOString().slice(0, 10);
  const called = (rec) => EXPORT.fileName(`${rec.id} ${rec.name}`);
  for (const [i, { rec, n }] of picks.entries()) {
    step(i, picks.length);
    if (what === "source") {
      for (const k of ["art", "front"]) if (rec[k]?.file) { const b = new Uint8Array(await getFile(rec[k].file)); files.push({ name: `${k === "art" ? "artwork" : "cut-outs"}/${called(rec)}.${b[0] === 0x89 ? "png" : b[0] === 0xff ? "jpg" : "webp"}`, bytes: b }); }
      if (rec.pic) { const r = await fetch(CUSTOM.pic(rec.pic)); if (r.ok) files.push({ name: `pictures/${called(rec)}.jpg`, bytes: await bytesOf(await r.blob()) }); }
      continue;
    }
    const got = await faceFor(rec, what === "png" ? 1 : 2);
    if (!got) { none.push(rec.name); continue; }
    if (!got.sharp && what !== "png") soft.push(rec.name);
    if (what === "sheet") {
      const face = got.face.width > got.face.height ? turn(got.face, 1) : got.face;
      images.push({ bytes: await bytesOf(await blobOf(face, "image/jpeg", 0.95)), w: face.width, h: face.height });
      order.push(...Array(n).fill(images.length - 1));
    } else {
      const face = what === "shop" ? EXPORT.bleed(got.face) : cut(got.face), dots = (Math.min(got.face.width, got.face.height) / CARD_MM.w) * 25.4;
      files.push({ name: `${what === "shop" && n > 1 ? `${n}x ` : ""}${called(rec)}.png`, bytes: EXPORT.dpi(await bytesOf(await blobOf(face, "image/png")), dots) });
    }
  }
  const said = [];
  if (none.length) said.push(`Left out, as ${none.length > 1 ? "they have" : "it has"} no picture: ${none.join(", ")}.`);
  if (soft.length) said.push(`Taken from the kept picture, less sharp: ${soft.join(", ")}.`);
  if (what === "sheet") {
    if (!order.length) throw new Error("none of these cards has a picture yet");
    const { pages, marks } = EXPORT.layout(order.length, PAPERS[paper]);
    return { blob: EXPORT.pdf({ paper: PAPERS[paper], images, marks, pages: pages.map((p, i) => p.map((x, k) => ({ ...x, image: order[i * 9 + k] }))) }), name: `cards ${day}.pdf`, said };
  }
  if (what === "source") {
    const mine = allFrames().filter((f) => picks.some(({ rec }) => rec.frame === f.id));
    for (const f of mine) files.push({ name: `frames/${EXPORT.fileName(f.name)}.svg`, bytes: new Uint8Array(await frameBytes(f)) });
    files.unshift({ name: "cards.json", bytes: new TextEncoder().encode(JSON.stringify({ cards: picks.map((p) => p.rec), frames: mine }, null, 1)) });
  }
  if (!files.length) throw new Error("none of these cards has a picture yet");
  if (files.length === 1 && what !== "source") return { blob: new Blob([files[0].bytes], { type: "image/png" }), name: files[0].name, said };
  return { blob: EXPORT.zip(files), name: `cards ${day}.zip`, said };
}

function exportSheet() {
  const mine = CUSTOM.all().filter((c) => !c.gone), decks = LIB.decks().map((k) => ({ ...k, ids: `${LIB.version(k.version)?.ids || ""} ${LIB.version(k.version)?.side || ""}`.split(/\s+/) })).filter((k) => k.ids.some((id) => mine.some((c) => c.id === id)));
  const ABOUT = { sheet: "To print yourself: a PDF with nine cards to a page and marks to cut along. Print it at 100%, not fitted to the page.", shop: "To have printed: a PNG per card at about 830 dpi, with 3 mm of bleed on every side (69 × 94 mm).",
    png: "A PNG per card with round, transparent corners, 63 × 88 mm at 415 dpi.", source: "A ZIP with the values, artwork, cut-outs, frames and pictures, to keep or to use elsewhere." };
  const d = sheet({ title: "Export", cls: "wide tall", html: `<form class="export-form">
      ${seg("As", "what", [["sheet", "Sheets"], ["shop", "Print shop"], ["png", "Pictures"], ["source", "Source"]], "sheet")}<p class="note about"></p>
      <div class="paper">${seg("Paper", "paper", Object.keys(PAPERS).map((k) => [k, k]), /^en-(US|CA)$/.test(navigator.language) ? "Letter" : "A4")}</div>
      <div class="row"><button type="button" class="btn text" data-all="1">One of each</button><button type="button" class="btn text" data-all="0">None</button>
        ${decks.length ? `<label class="field"><span class="sr">As many as in a deck</span><select name="deck"><option value="">As many as in…</option>${decks.map((k) => `<option value="${esc(k.id)}">${esc(k.name)}</option>`).join("")}</select></label>` : ""}</div>
      <div class="export-list">${mine.map((c) => { const img = CUSTOM.pic(c.pic); return `<div>${img ? `<img loading="lazy" src="${esc(img)}" alt="">` : "<span></span>"}<b>${esc(c.name)}</b>${stepper(`n-${c.id}`, 1, { max: 30, label: `Copies of ${c.name}` })}</div>`; }).join("")}</div>
      <p class="note said" role="status"></p><p class="err" role="alert"></p><div class="row end"><button class="btn filled go">Export</button></div></form>` });
  const f = $("form", d), go = $(".go", d), field = (c) => f.elements[`n-${c.id}`], count = (c) => Math.max(0, Math.min(30, parseInt(field(c).value) || 0));
  const show = () => {
    const n = mine.reduce((a, c) => a + count(c), 0), kinds = mine.filter(count).length, what = f.what.value;
    $(".about", d).textContent = ABOUT[what];
    $(".paper", d).hidden = what !== "sheet";
    go.disabled = !n;
    go.textContent = !n ? "Export" : what === "sheet" ? `Export ${n} ${n > 1 ? "cards" : "card"} on ${Math.ceil(n / 9)} ${n > 9 ? "pages" : "page"}` : `Export ${kinds} ${kinds > 1 ? "cards" : "card"}`;
  };
  f.addEventListener("input", (e) => {
    if (e.target.name === "deck" && e.target.value) { const { ids } = decks.find((k) => k.id === e.target.value); for (const c of mine) field(c).value = ids.filter((id) => id === c.id).length; }
    show();
  });
  for (const b of d.querySelectorAll("[data-all]")) b.onclick = () => { for (const c of mine) field(c).value = b.dataset.all; if (f.deck) f.deck.value = ""; show(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const picks = mine.map((rec) => ({ rec, n: count(rec) })).filter((x) => x.n), err = $(".err", d);
    err.textContent = $(".said", d).textContent = "";
    go.disabled = true;
    try {
      const { blob, name, said } = await exported(f.what.value, picks, f.paper.value, (i, n) => { go.textContent = `Card ${i + 1} of ${n}…`; });
      if (!d.open) return; // closed meanwhile
      save(blob, name);
      $(".said", d).textContent = said.join(" ");
      toast(`Saved ${name}`);
    } catch (x) { err.textContent = `That didn't work: ${x.message}`; }
    show();
  };
  show();
}
$("#export").onclick = exportSheet;
