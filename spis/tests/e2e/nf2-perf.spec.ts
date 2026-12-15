import { expect, test } from '@playwright/test';
import { newInventory, scan, startSession } from './helpers';

test('NF-2: 10 000 wpisów w sesji — skan → zapis → sygnał ≤ 300 ms, lista wirtualizowana', async ({ page }) => {
  // Time from the scanner's Enter to the feedback signal, measured inside the page.
  await page.addInitScript(() => {
    const w = window as unknown as { __lat: number[] };
    w.__lat = [];
    let t = 0;
    window.addEventListener('keydown', (e) => { if (e.key === 'Enter') t = performance.now(); }, true);
    new MutationObserver(() => {
      if (t) w.__lat.push(performance.now() - t);
      t = 0;
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-feedback'] });
  });
  await newInventory(page);
  await startSession(page, { mode: 'a' });
  const sid = page.url().split('#/count/')[1];
  await page.evaluate((sid) => new Promise<void>((resolve, reject) => {
    const r = indexedDB.open('spis');
    r.onsuccess = () => {
      const tx = r.result.transaction('entries', 'readwrite');
      const st = tx.objectStore('entries');
      const t0 = Date.now() - 4 * 3600_000;
      for (let i = 0; i < 10_000; i++) {
        st.put({ id: crypto.randomUUID(), sessionId: sid, ts: new Date(t0 + i * 1000).toISOString(), locationCode: `L-X${i % 300}`, itemKey: `IDX-${i % 2000}`,
          rawCode: `IDX-${i % 2000}`, owner: 'zakład', qty: String(1 + (i % 40)), unit: 'szt', method: 'manual', inputs: {} });
      }
      tx.oncomplete = () => { r.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    r.onerror = () => reject(r.error);
  }), sid);
  await page.reload();
  await expect(page.getByTestId('progress')).toContainText('10000 zapisów');
  await page.evaluate(() => ((window as unknown as { __lat: number[] }).__lat = []));

  await scan(page, 'L-A01-01');
  for (let i = 1; i <= 30; i++) {
    await scan(page, '5901234123457', 1);
    await expect(page.getByTestId('progress')).toContainText(`${10_000 + i} zapisów`);
  }
  const lat = (await page.evaluate(() => (window as unknown as { __lat: number[] }).__lat)).slice(1); // [0] = location
  lat.sort((a, b) => a - b);
  console.info(`NF-2: skan→zapis→sygnał przy 10 000 wpisach: mediana ${lat[lat.length >> 1].toFixed(0)} ms, max ${lat[lat.length - 1].toFixed(0)} ms (n=${lat.length})`);
  expect(lat).toHaveLength(30);
  expect(lat[lat.length - 1]).toBeLessThanOrEqual(300);

  const t = Date.now();
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: /Wszystkie wpisy/ }).click();
  await expect(page.getByRole('heading', { name: 'Wpisy (10030)' })).toBeVisible();
  console.info(`NF-2: lista 10 030 wpisów otwarta w ${Date.now() - t} ms`);
  expect(await page.getByTestId('entry-row').count()).toBeLessThan(60); // only visible rows are rendered
});
