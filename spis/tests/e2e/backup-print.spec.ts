import { expect, test } from '@playwright/test';
import { download, EOT, GS, keypad, msg, newInventory, RS, save, scan, sessionId, startSession, toSummary } from './helpers';

test('DAN-6: przypomnienie o kopii poza telefonem po 30 min', async ({ page }) => {
  await page.clock.install();
  await newInventory(page);
  await startSession(page, { mode: 'a' });
  await scan(page, 'L-A01-01');
  await scan(page, '5901234123457');
  await expect(msg(page)).toHaveText('Zapisano: 05901234123457 1 szt.');
  await expect(page.getByTestId('backup')).toHaveCount(0);
  await page.clock.fastForward('31:00');
  await page.getByRole('button', { name: 'Tak, nadal L-A01-01' }).click(); // P5 question comes first
  await expect(page.getByTestId('backup')).toContainText('ostatnia: brak');
  const f = await download(page, 'Eksportuj JSON');
  expect(JSON.parse(f.text).format).toBe('spis-eksport');
  await expect(page.getByTestId('backup')).toHaveCount(0);
});

test('DAN-6: przypomnienie o kopii po 200 wpisach', async ({ page }) => {
  await newInventory(page);
  await startSession(page, { mode: 'a' });
  const sid = sessionId(page);
  await page.evaluate((sid) => new Promise<void>((resolve) => {
    const r = indexedDB.open('spis');
    r.onsuccess = () => {
      const tx = r.result.transaction('entries', 'readwrite');
      for (let i = 0; i < 199; i++) tx.objectStore('entries').put({ id: crypto.randomUUID(), sessionId: sid, ts: new Date(Date.now() - 60_000 + i).toISOString(), locationCode: 'L-X', itemKey: 'X', rawCode: 'X', owner: 'zakład', qty: '1', unit: 'szt', method: 'manual', inputs: {} });
      tx.oncomplete = () => resolve();
    };
  }), sid);
  await page.reload();
  await expect(page.getByTestId('progress')).toContainText('199 zapisów');
  await expect(page.getByTestId('backup')).toHaveCount(0);
  await scan(page, 'L-A01-01');
  await scan(page, '5901234123457');
  await expect(page.getByTestId('backup')).toBeVisible();
});

test('DAN-7: arkusz do druku z SHA-256 pliku JSON; pusty formularz awaryjny', async ({ page }) => {
  await newInventory(page, { items: 'indeks;nazwa;jednostka;rodzaj;wlasciciel\nA-100;Śruba M6;szt;ilościowa;\nB-200;Smar;kg;ilościowa;Klient X\n' });
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  await scan(page, 'A-100');
  await keypad(page, '12');
  await save(page);
  await scan(page, 'B-200');
  await keypad(page, '7,5');
  await save(page);
  await toSummary(page);
  const f = await download(page, 'JSON (pełna kopia)');
  const sha = JSON.parse(f.text).sha256 as string;
  await page.getByRole('button', { name: 'Arkusz do druku' }).click();
  const rows = page.getByTestId('sheet-rows').locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('A-100');
  await expect(rows.nth(0)).toContainText('12');
  await expect(rows.nth(1)).toContainText('(własność: Klient X)');
  await expect(rows.nth(1)).toContainText('7,5');
  await expect(page.getByText('Spis zakończono na pozycji nr 2.')).toBeVisible();
  await expect(page.getByText(sha)).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { printed: number };
    w.printed = 0;
    window.print = () => void w.printed++;
  });
  await page.getByRole('button', { name: 'Drukuj' }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

  await page.getByRole('button', { name: 'Wróć' }).click();
  await page.getByRole('button', { name: 'Wstecz' }).click(); // summary → counting
  await page.getByRole('button', { name: 'Wstecz' }).click(); // counting → inventory
  await page.getByRole('button', { name: 'Formularz papierowy' }).click();
  await expect(page.getByTestId('sheet-rows').locator('tbody tr')).toHaveCount(30);
  await expect(page.getByText('Spis zakończono na pozycji nr ……')).toBeVisible();
});

test('XR-3: zakładka X-ray → Licznik RTG: skan etykiety rolki od razu do wyniku licznika', async ({ page }) => {
  await newInventory(page);
  await startSession(page, { mode: 'b', check: 'scan' });
  await page.getByRole('button', { name: 'Wstecz' }).click();
  await page.getByRole('button', { name: 'X-ray', exact: true }).click();
  await page.getByRole('button', { name: /Licznik RTG/ }).click();
  await expect(page.getByText(/Tryb licznika RTG \(XR-3\)/)).toBeVisible();
  await scan(page, 'L-A01-01');
  await scan(page, `[)>${RS}06${GS}1PRC0603FR-0710KL${GS}Q5000${GS}1T2412A${RS}${EOT}`);
  await expect(page.getByText('Fabryczna plomba nienaruszona?')).toHaveCount(0);
  await scan(page, '4990');
  await expect(page.getByTestId('qty')).toHaveValue('4990');
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: RC0603FR-0710KL 4990 szt.');
});
