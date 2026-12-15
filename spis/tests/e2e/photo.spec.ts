import { deflateSync, crc32 } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { counts, msg, newInventory, scan, startSession } from './helpers';

const W = 800, H = 600;
const DISCS: [number, number][] = Array.from({ length: 25 }, (_, i) => [120 + (i % 5) * 140, 80 + Math.floor(i / 5) * 110]);

/** Grey PNG: dark screws on a lighter, unevenly lit tray (synthetic; AK-17 itself needs real photos). */
function png() {
  const rows: Buffer[] = [];
  for (let y = 0; y < H; y++) {
    const row = Buffer.alloc(1 + W);
    for (let x = 0; x < W; x++) row[1 + x] = DISCS.some(([cx, cy]) => (x - cx) ** 2 + (y - cy) ** 2 <= 18 ** 2) ? 60 : 170 + Math.round((60 * x) / W);
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4), crc = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 0, 0, 0, 0], 8); // 8-bit grey
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

test('XR-4: zdjęcie → podpowiedzi → poprawki człowieka (usuń, dodaj, cofnij) → zatwierdzenie; miniatura ≤ 200 KB jako dowód', async ({ page }) => {
  await newInventory(page, { items: 'indeks;nazwa;jednostka\nSRB-M3;Śruba M3;szt\n' });
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  await scan(page, 'SRB-M3');
  await page.getByTestId('photo-file').setInputFiles({ name: 'taca.png', mimeType: 'image/png', buffer: png() });
  const count = page.getByTestId('photo-count');
  await expect(count).toContainText('0 szt.');
  await page.getByRole('button', { name: 'Podpowiedz' }).click();
  await expect(count).toContainText('25 szt.');
  await expect(count).toContainText('podpowiedzi: 25');

  const box = (await page.getByTestId('photo-canvas').boundingBox())!;
  const at = (x: number, y: number) => page.mouse.click(box.x + (x / W) * box.width, box.y + (y / H) * box.height);
  await at(...DISCS[0]); // the person removes a suggestion…
  await expect(count).toContainText('24 szt.');
  await at(40, 560); // …and marks something the detector missed
  await expect(count).toContainText('25 szt.');
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(count).toContainText('24 szt.');
  await at(40, 560);
  await page.getByRole('button', { name: 'Zatwierdź 25' }).click();
  await expect(msg(page)).toHaveText('Zapisano: SRB-M3 25 szt.');

  const [e] = await counts(page);
  expect(e).toMatchObject({ method: 'photo', qty: '25', inputs: { photo: { auto: 25, kept: 24, added: 1, merged: 0 } } });
  expect(e.u).toBeUndefined(); // approved markers: exact
  const photo = await page.evaluate((id) => new Promise<{ bytes: number; dataUrl: string; entryId: string }>((resolve) => {
    const r = indexedDB.open('spis');
    r.onsuccess = () => {
      const g = r.result.transaction('photos').objectStore('photos').get(id);
      g.onsuccess = () => resolve(g.result);
    };
  }), e.photoId as string);
  expect(photo.entryId).toBe(e.id);
  expect(photo.bytes).toBeLessThanOrEqual(200 * 1024);
  expect(photo.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
});
