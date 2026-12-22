// The files your own cards are exported as: node --test test/   (drawing them needs a browser)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = vm.createContext({ console, Blob, TextEncoder, Uint8Array, $: () => ({}) });
vm.runInContext(readFileSync(new URL("../web/export.js", import.meta.url), "utf8"), ctx, { filename: "export" });
const X = vm.runInContext("EXPORT", ctx), PAPERS = vm.runInContext("PAPERS", ctx), bytes = async (b) => Buffer.from(await b.arrayBuffer());

test("a ZIP: names, contents and where they are", async () => {
  assert.equal(X.crc(Buffer.from("123456789")), 0xcbf43926);
  const z = await bytes(X.zip([{ name: "a.txt", bytes: Buffer.from("one") }, { name: "Bärbel.txt", bytes: Buffer.from("two!") }], new Date(2026, 11, 22, 23, 30, 0)));
  const end = z.length - 22;
  assert.equal(z.readUInt32LE(end), 0x06054b50);
  assert.equal(z.readUInt16LE(end + 10), 2);
  assert.equal(z.readUInt32LE(end + 12) + z.readUInt32LE(end + 16), end);
  let at = z.readUInt32LE(end + 16);
  for (const [name, body] of [["a.txt", "one"], ["Bärbel.txt", "two!"]]) {
    const n = z.readUInt16LE(at + 28), local = z.readUInt32LE(at + 42);
    assert.equal(z.subarray(at + 46, at + 46 + n).toString(), name);
    assert.equal(z.readUInt32LE(local), 0x04034b50);
    assert.equal(z.subarray(local + 30 + n, local + 30 + n + z.readUInt32LE(at + 24)).toString(), body);
    at += 46 + n;
  }
});

test("a PDF: every object is where the table says", async () => {
  const p = await bytes(X.pdf({ paper: [210, 297], images: [{ bytes: Buffer.from([255, 216, 255]), w: 2, h: 3 }], pages: [[{ image: 0, x: 10.5, y: 16.5, w: 63, h: 88 }], []], marks: [[[1, 2, 3, 4]]] }));
  const s = p.toString("latin1"), table = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert.ok(s.startsWith("xref", table));
  const rows = [...s.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  rows.forEach((at, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, at), `object ${i + 1}`));
  assert.equal(rows.length, 7);
  assert.match(s, /\/Count 2 /);
  assert.match(s, /q 178\.583 0 0 249\.449 29\.764 545\.669 cm \/I0 Do Q/);
  assert.match(s, /\/PrintScaling \/None/);
});

test("nine cards to a sheet, inside the paper with its marks", () => {
  for (const paper of Object.values(PAPERS)) for (const n of [1, 4, 9, 10]) {
    const { pages, marks } = X.layout(n, paper);
    assert.equal(pages.length, Math.ceil(n / 9));
    assert.equal(pages.flat().length, n);
    for (const p of pages.flat()) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= paper[0] && p.y + p.h <= paper[1]);
    for (const [a, b, c, d] of marks.flat()) assert.ok([a, c].every((v) => v >= 0 && v <= paper[0]) && [b, d].every((v) => v >= 0 && v <= paper[1]));
  }
});

test("a picture says its size, a file's name is one everywhere", () => {
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(25), Buffer.from("rest")]), out = Buffer.from(X.dpi(png, 415));
  assert.equal(out.subarray(37, 41).toString(), "pHYs");
  assert.equal(out.readUInt32BE(41), 16339);
  assert.equal(out.subarray(54).toString(), "rest");
  assert.equal(X.fileName('CUS-001 Who? "Me": a/b\\c.'), "CUS-001 Who- -Me- a-b-c");
  assert.equal(X.fileName("..."), "card");
});
