// SKN-12: printable test-codes page and PNG icons, generated at build time (bwip-js is a dev dependency only).
import bwipjs from 'bwip-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const out = new URL('../public/', import.meta.url);
mkdirSync(out, { recursive: true });

// Same contents as src/core/scannerCheck.ts (AK-2, AK-3). bwip-js: ^029 = GS, ^030 = RS, ^004 = EOT.
const GS1_TEST = '(01)05901234123457(10)ABC123(17)261231(30)250';
const MH10_TEST = '[)>^03006^029P12345-ABC^0291PRC0603FR-0710KL^029Q5000^0291T2412A^02910D2448^030^004';

const sections = [
  ['Etykieta testowa skanera (SKN-11) — zeskanuj na starcie sesji', [
    { bcid: 'gs1datamatrix', text: GS1_TEST, label: 'GS1 DataMatrix: (01)05901234123457 (10)ABC123 (17)261231 (30)250', scale: 4 },
    { bcid: 'datamatrix', text: MH10_TEST, parse: true, label: 'MH10.8.2 DataMatrix: P12345-ABC, 1PRC0603FR-0710KL, Q5000, 1T2412A, 10D2448', scale: 4 },
  ]],
  ['Lokalizacje (P5)', ['L-A01-01', 'L-A01-02', 'L-A01-03', 'L-B02-01'].map((t) => ({ bcid: 'code128', text: t, label: t, includetext: true }))],
  ['Towary (P1, AK-1, AK-10)', [
    { bcid: 'ean13', text: '5901234123457', label: 'EAN-13 5901234123457', includetext: true },
    { bcid: 'itf14', text: '15901234123454', label: 'ITF-14 karton 15901234123454 (alias z przelicznikiem)', includetext: true },
    { bcid: 'ean8', text: '96385074', label: 'EAN-8 96385074', includetext: true },
    { bcid: 'upca', text: '036000291452', label: 'UPC-A 036000291452', includetext: true },
    { bcid: 'upce', text: '04252614', label: 'UPC-E 04252614', includetext: true },
    { bcid: 'code39', text: 'SPIS-39', label: 'Code 39 SPIS-39', includetext: true },
  ]],
  ['GS1 (AK-2)', [
    { bcid: 'gs1-128', text: GS1_TEST, label: 'GS1-128', includetext: true },
    { bcid: 'databarexpanded', text: '(01)05901234123457(10)ABC123', label: 'GS1 DataBar Expanded (01)(10)' },
    { bcid: 'qrcode', text: 'L-A01-04', label: 'QR: lokalizacja L-A01-04', scale: 4 },
    { bcid: 'pdf417', text: 'L-A01-05', label: 'PDF417: lokalizacja L-A01-05' },
  ]],
  ['Rolka SMD z osobnymi kodami 1D (SKN-6, AK-3)', ['1PRC0603FR-0710KL', 'Q5000', '1T2412A'].map((t) => ({ bcid: 'code128', text: t, label: t, includetext: true }))],
  ['Środek trwały (P4) — ustaw prefiks INV- w ustawieniach spisu', [{ bcid: 'code128', text: 'INV-000123', label: 'INV-000123', includetext: true }]],
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const cards = sections.map(([title, codes]) => `<h2>${esc(title)}</h2><div class="grid">${codes.map(({ label, ...o }) => {
  const svg = bwipjs.toSVG({ scale: 3, height: 12, textsize: 11, ...o });
  return `<figure>${svg}<figcaption>${esc(label)}</figcaption></figure>`;
}).join('')}</div>`).join('\n');

writeFileSync(new URL('kody-testowe.html', out), `<!doctype html>
<html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Spis — kody testowe</title>
<style>
body{font:14px system-ui,sans-serif;margin:16px;color:#000;background:#fff}
h1{font-size:20px}h2{font-size:16px;margin:18px 0 6px;border-bottom:1px solid #999}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
figure{margin:0;padding:10px;border:1px dashed #999;break-inside:avoid;text-align:center}
figure svg{max-width:100%;height:auto;max-height:160px}
figcaption{font-size:12px;word-break:break-all;margin-top:4px}
@media print{body{margin:8mm}button{display:none}}
</style></head><body>
<h1>Spis — kody testowe (SKN-12)</h1>
<p>Drukuj w skali 100%. Kody syntetyczne do testu skanera i pilotażu; nie są etykietami prawdziwych towarów.</p>
<button onclick="print()">Drukuj</button>
${cards}
</body></html>
`);

// ---- icons: dark tile, white bars, green line (maskable-safe: drawing within the central 60 %) ----
function png(size) {
  const bars = [2, 1, 1, 2, 3, 1, 1, 2, 1, 3, 2, 1, 1, 1, 2, 2, 1, 3, 1, 1, 2, 1, 1, 2, 3, 1, 2];
  const units = bars.reduce((a, b) => a + b, 0);
  const row = Buffer.alloc(1 + size * 4);
  const rows = [];
  for (let y = 0; y < size; y++) {
    row.fill(0);
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size, v = (y + 0.5) / size;
      let c = [15, 18, 22];
      if (u >= 0.22 && u < 0.78 && v >= 0.27 && v < 0.64) {
        let pos = ((u - 0.22) / 0.56) * units, i = 0;
        while (pos >= bars[i]) pos -= bars[i++];
        if (i % 2 === 0) c = [238, 241, 244];
      } else if (u >= 0.22 && u < 0.78 && v >= 0.69 && v < 0.75) c = [47, 191, 107];
      row.set([...c, 255], 1 + x * 4);
    }
    rows.push(Buffer.from(row));
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
writeFileSync(new URL('icon-192.png', out), png(192));
writeFileSync(new URL('icon-512.png', out), png(512));
writeFileSync(new URL('apple-touch-icon.png', out), png(180));
console.log('public/kody-testowe.html + ikony gotowe');
