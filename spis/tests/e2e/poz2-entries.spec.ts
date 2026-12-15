import { expect, test } from '@playwright/test';
import { counts, keypad, msg, newInventory, save, scan, startSession } from './helpers';

const ITEMS = 'indeks;nazwa;jednostka;rodzaj;wlasciciel\nR-1;Rezystor 10k;szt;ilościowa;\nR-1K;Rezystor 10k (klienta);szt;ilościowa;Klient X\n';
const ALIASES = 'alias;indeks;przelicznik\nRC0603FR-0710KL;R-1;1\nRC0603FR-0710KL;R-1K;1\n';

test('POZ-2: alias do dwóch indeksów → pytanie; nieznany kod → przypisanie albo „nieznany”; korekta w historii (LCZ-4)', async ({ page }) => {
  await newInventory(page, { items: ITEMS });
  await page.getByTestId('file-aliases').setInputFiles({ name: 'aliasy.csv', mimeType: 'text/csv', buffer: Buffer.from(ALIASES) });
  await expect(page.getByTestId('import-report')).toContainText('wskazuje kilka indeksów');
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');

  await scan(page, '1PRC0603FR-0710KL');
  await expect(msg(page)).toHaveText('Kod pasuje do kilku indeksów — wybierz właściwy');
  await page.getByRole('button', { name: /^R-1K / }).click();
  await keypad(page, '100');
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: R-1K 100 szt.');

  await scan(page, 'XYZ-999');
  await expect(msg(page)).toHaveText('Kod XYZ-999 nie występuje w kartotece');
  await page.getByRole('button', { name: 'Przypisz do indeksu…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^R-1 Rezystor/ }).click();
  await keypad(page, '5');
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: R-1 5 szt.');
  await scan(page, 'XYZ-999'); // assigned once for this session: no question
  await expect(page.getByTestId('pending')).toContainText('przypisany');
  await page.getByRole('button', { name: 'Anuluj' }).click();

  await scan(page, 'ABC-777');
  await page.getByRole('button', { name: 'Oznacz jako nieznany' }).click();
  await keypad(page, '3');
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: ABC-777 3 szt.');

  // Correction from the history: a new entry pointing at the old one.
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: /Wszystkie wpisy/ }).click();
  await page.getByTestId('entry-row').filter({ hasText: 'R-1K' }).click();
  await page.getByRole('button', { name: 'Korekta' }).click();
  await page.getByTestId('corr-qty').fill('90');
  await page.getByTestId('corr-reason').fill('przeliczono ponownie');
  await page.getByRole('button', { name: 'Zapisz korektę' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.getByTestId('entry-row').filter({ hasText: 'skorygowany' })).toHaveCount(1);

  const e = await counts(page);
  expect(e.map((x) => [x.itemKey, x.owner, x.qty])).toEqual([['R-1K', 'Klient X', '100'], ['R-1', 'zakład', '5'], ['ABC-777', 'zakład', '3'], ['R-1K', 'Klient X', '90']]);
  expect(e[1].inputs).toMatchObject({ assigned: true });
  expect(e[2].inputs).toMatchObject({ unknown: true });
  expect(e[3]).toMatchObject({ corrects: e[0].id, reason: 'przeliczono ponownie' });

  await page.goto(page.url().replace('#/entries/', '#/summary/'));
  await expect(page.getByTestId('sum-row').filter({ hasText: 'R-1K' })).toContainText('90 szt.');
  await expect(page.getByTestId('stats')).toContainText('1kodów nieznanych');
});
