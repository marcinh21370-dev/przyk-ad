import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { closeSession, download, msg, newInventory, save, scan, startSession, toSummary } from './helpers';

const CODES = Array.from({ length: 10 }, (_, i) => `INV-${String(i + 1).padStart(6, '0')}`);

/** AK-21: a "recording" with 10 unique-ID labels (Code 128), two columns, for Chromium's fake camera. */
function y4m(codes: string[]) {
  const W = 960, H = 540, M = 2, BAR = 50;
  const y = Buffer.alloc(W * H, 235);
  // bwip-js (dev dependency, also used for the test-codes page): bar/space widths of each label.
  const { raw } = createRequire(import.meta.url)('bwip-js') as { raw: (bcid: string, text: string, opts: string) => { sbs: number[] }[] };
  codes.forEach((text, i) => {
    let x = 60 + (i % 2) * 450;
    const top = 30 + Math.floor(i / 2) * 100;
    raw('code128', text, '')[0].sbs.forEach((w, j) => {
      if (j % 2 === 0) for (let r = top; r < top + BAR; r++) y.fill(16, r * W + x, r * W + x + w * M);
      x += w * M;
    });
  });
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, Buffer.alloc((W / 2) * (H / 2) * 2, 128)]);
  const file = join(tmpdir(), 'spis-ak21.y4m');
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(5).fill(frame)]));
  return file;
}

test.use({
  permissions: ['camera'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${y4m(CODES)}`] },
});

const statuses = async (page: Page) => Object.fromEntries(await Promise.all(['counted', 'new', 'conflict'].map(async (s) => [s, await page.locator(`[data-testid=mark][data-status=${s}]`).count()])));
const openVision = async (page: Page) => {
  await page.getByRole('button', { name: 'Wstecz' }).click();
  await page.getByRole('button', { name: 'X-ray', exact: true }).click();
  await page.getByRole('button', { name: /Statusy w kamerze/ }).click();
};

test('AK-21 (XR-2): 10 unikalnych ID, 4 policzone w tej sesji → 4 zielone, 6 szarych; tryb seryjny; konflikt; runda 2 nie zdradza rundy 1', async ({ page }) => {
  await newInventory(page, { assetPrefix: 'INV-', locations: 'kod;nazwa;typ;wlasciciel\nL-A01-01;Szafa narzędziowa 1;szafa;\nL-A01-02;Szafa narzędziowa 2;szafa;\n' });
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  for (const c of CODES.slice(0, 4)) {
    await scan(page, c);
    await save(page);
    await expect(msg(page)).toHaveText(`Zapisano: ${c} 1 szt.`);
  }

  await openVision(page);
  await expect.poll(() => statuses(page), { timeout: 20_000 }).toEqual({ counted: 4, new: 6, conflict: 0 });
  for (const c of CODES.slice(0, 4)) await expect(page.locator(`[data-status=counted][data-code="${c}"]`)).toHaveCount(1);

  // Serial mode: new IDs matching the prefix go to the list, one tap saves them all.
  await page.getByTestId('serial').check();
  await expect(page.getByTestId('serial-list').locator('li')).toHaveCount(6);
  await page.getByRole('button', { name: 'Zatwierdź 6' }).click();
  await expect(page.getByTestId('msg')).toHaveText('Zapisano 6.');
  await expect.poll(() => statuses(page)).toEqual({ counted: 10, new: 0, conflict: 0 });

  // Another location: the same IDs are already counted elsewhere → conflict (red).
  await scan(page, 'L-A01-02');
  await expect(page.getByTestId('location')).toHaveText('L-A01-02');
  await expect.poll(() => statuses(page)).toEqual({ counted: 0, new: 0, conflict: 10 });

  // Round 2 on the same device: nothing on the picture tells about round 1.
  await page.getByRole('button', { name: 'Wstecz' }).click();
  await toSummary(page);
  await closeSession(page);
  await page.getByRole('button', { name: 'Wstecz' }).click();
  await page.getByRole('button', { name: 'X-ray', exact: true }).click();
  await page.getByRole('button', { name: /Raport różnic/ }).click();
  await download(page, 'Eksportuj pakiet rundy 2');
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await page.getByRole('button', { name: 'Wstecz' }).click();
  await page.getByRole('button', { name: 'Wstecz' }).click();
  await startSession(page, { round: 2, person: 'Kontroler' });
  await scan(page, 'L-A01-02');
  await openVision(page);
  await expect.poll(() => statuses(page), { timeout: 20_000 }).toEqual({ counted: 0, new: 10, conflict: 0 });
});
