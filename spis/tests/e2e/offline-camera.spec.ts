import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { counts, msg, newInventory, scan, startSession } from './helpers';

/** EAN-13 bars (95 modules) for the fake camera; encoder kept here so the test needs no image library. */
function ean13Bits(code: string) {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const R = L.map((p) => [...p].map((c) => (c === '0' ? '1' : '0')).join(''));
  const G = R.map((p) => [...p].reverse().join(''));
  const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const d = [...code].map(Number);
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (PAR[d[0]][i - 1] === 'L' ? L : G)[d[i]];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[d[i]];
  return bits + '101';
}

/** Y4M video (YUV 4:2:0) with the barcode, looped by Chromium's fake capture device (AK-15). */
function y4m(code: string) {
  const W = 640, H = 480, M = 4, bits = ean13Bits(code), x0 = (W - bits.length * M) / 2;
  const y = Buffer.alloc(W * H, 235);
  for (let r = 150; r < 330; r++) for (let x = 0; x < bits.length * M; x++) if (bits[Math.floor(x / M)] === '1') y[r * W + x0 + x] = 16;
  const uv = Buffer.alloc((W / 2) * (H / 2) * 2, 128);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, uv]);
  const file = join(tmpdir(), `spis-ean-${code}.y4m`);
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(5).fill(frame)]));
  return file;
}

test.use({
  permissions: ['camera'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${y4m('5901234123457')}`] },
});

test('AK-14 + SKN-1/SKN-9: tryb samolotowy po pierwszym otwarciu; kamera z pliku (ZXing WASM z paczki); +1 dopiero po „Dodaj”; zero zapytań na zewnątrz', async ({ page, context, baseURL }) => {
  const external: string[] = [];
  context.on('request', (r) => {
    if (!r.url().startsWith(baseURL!) && !/^(blob|data):/.test(r.url())) external.push(r.url());
  });
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined)); // precache complete
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Spis', exact: true })).toBeVisible();

  await newInventory(page);
  await startSession(page, { mode: 'a' });
  await scan(page, 'L-A01-01');
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Kamera', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Dodaj +1 szt.' })).toBeVisible({ timeout: 20_000 });
  console.info(`Kamera: od włączenia do rozpoznania ${Date.now() - t0} ms (z uruchomieniem kamery i WASM)`);
  await expect(page.getByText(/Kamera: ZXing WASM|Kamera: natywny/)).toBeVisible();
  expect(await counts(page)).toHaveLength(0); // SKN-9: nothing added before „Dodaj”
  await page.getByRole('button', { name: 'Dodaj +1 szt.' }).click();
  await expect(msg(page)).toHaveText('Zapisano: 05901234123457 1 szt.');
  expect((await counts(page))[0].inputs).toMatchObject({ source: 'camera', format: 'ean_13' });
  await page.getByRole('button', { name: 'Zamknij kamerę' }).click();

  await page.goto('./kody-testowe.html');
  await expect(page.getByRole('heading', { name: /kody testowe/ })).toBeVisible();
  expect(external).toEqual([]);
});
