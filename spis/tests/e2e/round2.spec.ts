import { expect, test, type Page } from '@playwright/test';
import { closeSession, counts, download, EOT, GS, keypad, msg, newInventory, RS, save, scan, sessionId, startSession, toSummary } from './helpers';

const ITEMS = 'indeks;nazwa;jednostka;rodzaj;wlasciciel;klasa_abc\nR-1;Rezystor 10k 0603;szt;ilościowa;;A\nM-006;Nakrętka M6;szt;ilościowa;;C\n';
const ALIASES = 'alias;indeks;przelicznik\nRC0603FR-0710KL;R-1;1\nW-123456;R-1;1\n';
const LOCS = 'kod;nazwa;typ;wlasciciel\nL-A01-01;Regał A półka 1;regał;\nL-A01-02;Regał A półka 2;regał;\n';
const REEL = [{ name: '7″', hub: '60' }];
const reel = (lot: string, extra = '') => `[)>${RS}06${GS}1PRC0603FR-0710KL${GS}Q5000${GS}1T${lot}${extra}${RS}${EOT}`;
const json = (f: { name: string; text: string }) => ({ name: f.name, mimeType: 'application/json', buffer: Buffer.from(f.text) });
const back = (page: Page) => page.getByRole('button', { name: 'Wstecz' }).click();

async function sealedWithD(page: Page, label: string) {
  await scan(page, label);
  await page.getByRole('button', { name: 'Tak', exact: true }).click();
  await keypad(page, '170');
  await page.getByTestId('reel-type').selectOption({ label: '7″ (piasta 60 mm)' });
  await save(page);
}

async function report(page: Page) {
  await page.getByRole('button', { name: 'X-ray', exact: true }).click();
  await page.getByRole('button', { name: /Raport różnic/ }).click();
}

test('P6 runda 2: raport → pakiet rundy 2 → sesja na drugim urządzeniu → eksport → import → raport różnic (AK-10, AK-7)', async ({ page, browser }) => {
  await newInventory(page, { items: ITEMS, aliases: ALIASES, locations: LOCS, reelTypes: REEL });
  await startSession(page, { mode: 'b', check: 'scan', person: 'Anna' });
  await scan(page, 'L-A01-01');
  await sealedWithD(page, reel('2412A')); // manufacturer label (1P) → R-1 via alias; calibration point
  await scan(page, reel('2412B'));
  await page.getByRole('button', { name: 'Nie', exact: true }).click();
  await page.getByRole('button', { name: 'Średnica', exact: true }).click();
  await keypad(page, '120');
  await save(page);
  await expect(msg(page)).toHaveText(/Zapisano: R-1 2134 ± 111 szt\./);
  await page.getByRole('button', { name: 'Zakończ lokalizację' }).click();
  await scan(page, 'L-A01-02');
  await page.getByRole('button', { name: 'Pusta' }).click();
  await toSummary(page);
  await closeSession(page);

  // XR-1 after round 1: class A item without round 2, empty location → recount list; package for round 2.
  await back(page);
  await report(page);
  const list = page.getByTestId('recount');
  await expect(list).toContainText('L-A01-01');
  await expect(list).toContainText('klasa A');
  await list.locator('label', { hasText: 'L-A01-02' }).getByRole('checkbox').uncheck();
  const pkg = await download(page, 'Eksportuj pakiet rundy 2 (1 lokalizacji)');
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  const o = JSON.parse(pkg.text);
  expect(o.payload.round).toBe(2);
  expect(o.payload.inventory.round2Locations).toEqual(['L-A01-01']);
  expect(Object.keys(o.payload)).toEqual(['inventory', 'round', 'items', 'patterns', 'racks', 'tares', 'locations']); // nothing from round 1

  // Device B: another person, blind, only the list of whole locations.
  const ctxB = await browser.newContext();
  const b = await ctxB.newPage();
  await b.goto('./');
  await b.getByRole('button', { name: 'Dołącz do spisu (kod)' }).click();
  await b.getByTestId('home-file-package').setInputFiles(json(pkg));
  await expect(b.getByRole('button', { name: '2 — kontrola na ślepo' })).toHaveAttribute('aria-pressed', 'true');
  await startSession(b, { mode: 'b', check: 'scan', person: 'Kontroler' });
  await expect(b.getByTestId('progress')).toContainText('0 z 1 lokalizacji do przeliczenia');
  await b.getByRole('button', { name: 'Lista do przeliczenia (runda 2)' }).click();
  await expect(b.getByRole('dialog')).toContainText('L-A01-01 Regał A półka 1');
  await expect(b.getByRole('dialog')).not.toContainText('R-1');
  await b.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await scan(b, 'L-A01-01');
  await scan(b, 'W-123456'); // AK-10: internal label of the same reel → the same index
  await expect(b.getByTestId('pending')).toContainText('R-1');
  await keypad(b, '5000');
  await save(b);
  await scan(b, 'W-123456');
  await keypad(b, '2190');
  await save(b);
  await b.getByRole('button', { name: 'Zakończ lokalizację' }).click();
  await expect(b.getByTestId('progress')).toContainText('1 z 1 lokalizacji do przeliczenia');
  await toSummary(b);
  const r2 = await download(b, 'JSON (pełna kopia)');
  await closeSession(b);
  await ctxB.close();

  // Aggregating device: import round 2 → differences.
  await back(page);
  await back(page);
  await page.getByTestId('file-sessions').setInputFiles(json(r2));
  await expect(page.getByRole('dialog', { name: 'Import sesji' })).toContainText('sesje 1, nowe wpisy 3, już były 0');
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await report(page);
  const diffs = page.getByTestId('diffs');
  await expect(diffs).toContainText('R1: 7134 ± 111 szt.');
  await expect(diffs).toContainText('R2: 7190 szt.');
  await expect(diffs).toContainText('Δ = 56 (granica 110,9)'); // AK-7: |Δ| ≤ 2·√(u₁² + u₂²)
  await expect(diffs.locator('.tag', { hasText: 'zgodne' })).toBeVisible();
  await expect(diffs).not.toContainText('niezweryfikowane');
  await diffs.getByRole('button', { name: /^R-1/ }).click();
  await expect(page.getByTestId('history').locator('li')).toHaveCount(4); // both rounds, every entry
});

test('AK-12: eksport JSON → import na czystym urządzeniu → dane identyczne; ponowny import nie dubluje wpisów', async ({ page, browser }) => {
  await newInventory(page, { items: ITEMS, scales: [{ name: 'Waga A', unit: 'kg', d: '0,002' }] });
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  await scan(page, 'M-006');
  await page.getByRole('button', { name: 'Waga', exact: true }).click();
  await keypad(page, '50');
  await page.getByTestId('m1').click();
  await keypad(page, '0,6');
  await page.getByTestId('mnet').click();
  await keypad(page, '12');
  await save(page);
  await scan(page, 'M-006');
  await keypad(page, '7');
  await save(page);
  await page.getByRole('button', { name: 'Cofnij ostatni' }).click();
  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  await toSummary(page);
  const file = await download(page, 'JSON (pełna kopia)');
  const dump = (p: Page) => p.evaluate(() => new Promise<Record<string, unknown[]>>((resolve) => {
    const r = indexedDB.open('spis');
    r.onsuccess = () => {
      const tx = r.result.transaction(['entries', 'profile', 'sessions']);
      const out: Record<string, unknown[]> = {};
      for (const n of ['entries', 'profile', 'sessions']) {
        const q = tx.objectStore(n).getAll();
        q.onsuccess = () => (out[n] = (q.result as { id: string }[]).sort((a, b) => a.id.localeCompare(b.id)));
      }
      tx.oncomplete = () => resolve(out);
    };
  }));
  const a = await dump(page);

  const ctxB = await browser.newContext();
  const b = await ctxB.newPage();
  for (const expected of ['sesje 1, nowe wpisy 3, już były 0', 'sesje 1, nowe wpisy 0, już były 3']) {
    await b.goto('./');
    await b.getByRole('button', { name: 'Dołącz do spisu (kod)' }).click();
    await b.getByTestId('home-file-sessions').setInputFiles(json(file));
    await expect(b.getByRole('dialog', { name: 'Import sesji' })).toContainText(expected);
    await b.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  }
  const c = await dump(b);
  expect(c.entries).toEqual(a.entries);
  expect(c.profile).toEqual(a.profile);
  expect(c.profile).toHaveLength(1);
  const { lastBackup: _, ...sa } = a.sessions[0] as Record<string, unknown>;
  expect(c.sessions).toEqual([sa]); // the copy-made marker is set on the source only after the file left
  await expect(b.getByText('zaimportowana')).toBeVisible();
  await ctxB.close();
});

test('AK-19: eksport przed i po „Przelicz od nowa” → po imporcie obu plików ilość lokalizacji tylko z nowego liczenia', async ({ page, browser }) => {
  await newInventory(page);
  await startSession(page, { mode: 'a' });
  await scan(page, 'L-A01-01');
  for (let i = 1; i <= 3; i++) {
    await scan(page, '5901234123457');
    await expect(page.getByTestId('progress')).toContainText(`${i} zapisów`);
  }
  await page.getByRole('button', { name: 'Zakończ lokalizację' }).click();
  await toSummary(page);
  const before = await download(page, 'JSON (pełna kopia)');
  await back(page);
  await scan(page, 'L-A01-01');
  await page.getByRole('dialog').getByRole('button', { name: 'Przelicz od nowa' }).click();
  await scan(page, '5901234123457');
  await page.getByRole('button', { name: 'Zakończ lokalizację' }).click();
  await toSummary(page);
  const after = await download(page, 'JSON (pełna kopia)');

  const ctxB = await browser.newContext();
  const b = await ctxB.newPage();
  for (const f of [before, after]) {
    await b.goto('./');
    await b.getByRole('button', { name: 'Dołącz do spisu (kod)' }).click();
    await b.getByTestId('home-file-sessions').setInputFiles(json(f));
    await b.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  }
  await b.getByRole('button', { name: /Tester · runda 1/ }).click();
  await expect(b.getByTestId('sum-row')).toHaveCount(1);
  await expect(b.getByTestId('sum-row')).toContainText('1 szt.');
  await expect(b.getByText('Sesja z innego urządzenia — tylko odczyt.')).toBeVisible();
  await ctxB.close();
});

test('AK-20 + AK-9: urządzenie zbiorcze z rundą 1 — sesja rundy 2 na ślepo, wzorce i próbki tylko z własnych danych', async ({ page }) => {
  await newInventory(page, { items: ITEMS, aliases: ALIASES, locations: LOCS, reelTypes: REEL, scales: [{ name: 'Waga A', unit: 'kg', d: '0,002' }] });
  await startSession(page, { mode: 'b', check: 'scan', person: 'Anna' });
  await scan(page, 'L-A01-01');
  await sealedWithD(page, reel('2412A', `${GS}3SPKG-1`)); // package ID + calibration point
  await scan(page, 'M-006');
  await page.getByRole('button', { name: 'Waga', exact: true }).click();
  await keypad(page, '50');
  await page.getByTestId('m1').click();
  await keypad(page, '0,6');
  await page.getByTestId('mnet').click();
  await keypad(page, '12');
  await save(page);
  await page.getByRole('button', { name: 'Zakończ lokalizację' }).click();
  await toSummary(page);
  const r1 = sessionId(page);
  await closeSession(page);
  await back(page);
  await report(page);
  await download(page, 'Eksportuj pakiet rundy 2');
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await back(page);
  await back(page);

  // Round 2 on the same (aggregating) device.
  await startSession(page, { mode: 'b', check: 'scan', person: 'Kontroler', round: 2 });
  const r2 = sessionId(page);
  await page.goto(`./#/summary/${r1}`);
  await expect(page.getByText(/Ukryte: na tym urządzeniu trwa sesja rundy 2/)).toBeVisible();
  await page.goto(`./#/count/${r2}`);
  await page.getByRole('button', { name: 'Wstecz' }).click();
  await expect(page.getByText(/Trwa sesja rundy 2 \(na ślepo\)/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Anna · runda 1/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'X-ray', exact: true }).click();
  await page.getByRole('button', { name: /Raport różnic/ }).click();
  await expect(page.getByText(/Raport będzie dostępny po jej zamknięciu/)).toBeVisible();
  await page.goto(`./#/count/${r2}`);

  await scan(page, 'L-A01-01');
  await expect(page.getByRole('dialog')).toHaveCount(0); // round 1 closed it — not visible here
  await expect(page.getByTestId('location')).toHaveText('L-A01-01');
  await scan(page, reel('2412A', `${GS}3SPKG-1`));
  await expect(page.getByRole('dialog', { name: 'Już policzone w tej sesji' })).toHaveCount(0); // AK-9: no info about round 1
  await page.getByRole('button', { name: 'Nie', exact: true }).click();
  await page.getByRole('button', { name: 'Średnica', exact: true }).click();
  await keypad(page, '120');
  await expect(page.getByTestId('reel-result')).toContainText('Brak punktu kalibracji'); // round 1's point is not used
  await page.getByRole('button', { name: 'Anuluj' }).click();
  await scan(page, 'M-006');
  await page.getByRole('button', { name: 'Waga', exact: true }).click();
  await expect(page.getByTestId('sample')).toHaveCount(0); // no sample from round 1
  await expect(page.getByTestId('ns')).toBeVisible();
});

test('SKN-7: w rundzie 2 wylosowany wybór label_full wymaga potwierdzenia wagą (ziarno w sesji)', async ({ page }) => {
  await newInventory(page, { locations: LOCS, scales: [{ name: 'Waga A', unit: 'kg', d: '0,002' }] });
  await report(page);
  await download(page, 'Eksportuj pakiet rundy 2 (2 lokalizacji)');
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await back(page);
  await back(page);
  await startSession(page, { mode: 'b', check: 'scan', round: 2 });
  const sid = sessionId(page);
  // Seed 39: draw 0 < 10 %, draw 1 ≥ 10 % (tests/unit/stage2.test.ts checks the generator).
  await page.evaluate((sid) => new Promise<void>((resolve) => {
    const r = indexedDB.open('spis');
    r.onsuccess = () => {
      const st = r.result.transaction('sessions', 'readwrite').objectStore('sessions');
      const g = st.get(sid);
      g.onsuccess = () => st.put({ ...g.result, seed: 39 }).onsuccess = () => resolve();
    };
  }), sid);
  await page.reload();
  await expect(page.getByTestId('location')).toHaveText('Zeskanuj lokalizację'); // screen ready
  await scan(page, 'L-A01-01');
  await scan(page, reel('2412A'));
  await page.getByRole('button', { name: 'Tak', exact: true }).click();
  await expect(page.getByTestId('skn7')).toContainText('potwierdź wagą');
  for (const n of ['Średnica', 'Odczyt z maszyny', 'Ręcznie']) await expect(page.getByRole('button', { name: n, exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Waga', exact: true }).click();
  await keypad(page, '100');
  await page.getByTestId('m1').click();
  await keypad(page, '0,2');
  await page.getByTestId('mnet').click();
  await keypad(page, '9,96');
  await save(page);
  await expect(msg(page)).toHaveText('Kontrola losowa: zmierzono 4980, etykieta 5000. Zapisano wynik pomiaru.');

  await scan(page, reel('2412B'));
  await page.getByRole('button', { name: 'Tak', exact: true }).click();
  await expect(page.getByTestId('label-qty')).toContainText('5000');
  await save(page);
  const e = await counts(page);
  expect(e.map((x) => [x.method, x.qty, x.inputs.skn7])).toEqual([['weight', '4980', 0], ['label_full', '5000', undefined]]);
});
