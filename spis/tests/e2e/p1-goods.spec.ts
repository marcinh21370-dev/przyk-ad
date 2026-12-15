import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { counts, download, feedbackSeq, keypad, msg, newInventory, save, scan, startSession } from './helpers';

const ITEMS = 'indeks;nazwa;jednostka;rodzaj;wlasciciel\nA-100;Śruba M6;szt;ilościowa;\nB-200;Smar;kg;ilościowa;\n';
const ALIASES = 'alias;indeks;przelicznik\n5901234123457;A-100;1\n15901234123454;A-100;12\n';

test('P1 towar: EAN → kalkulator → Zapisz; karton z przelicznikiem (AK-10); AK-1; skan = +1 (AK-9); eksport (DAN-4)', async ({ page }) => {
  await newInventory(page, { items: ITEMS, aliases: ALIASES });
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  await expect(page.getByTestId('location')).toHaveText('L-A01-01');

  // P1: scan → number on the app keypad → Zapisz: one tap besides the number.
  await scan(page, '5901234123457');
  await expect(page.getByTestId('pending')).toContainText('A-100');
  await expect(page.getByTestId('pending')).toContainText('Śruba M6');
  await keypad(page, '12×24+7');
  await expect(page.getByTestId('pending')).toContainText('= 295 szt.');
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: A-100 295 szt.');

  // AK-10, mode (b): carton GTIN-14 from the aliases → 12 is the default.
  await scan(page, '15901234123454');
  await expect(page.getByTestId('qty')).toHaveValue('12');
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: A-100 12 szt.');

  // AK-1: wrong check digit → error signal, nothing saved; ]E0 prefix accepted.
  const fb = await feedbackSeq(page);
  await scan(page, '5901234123458');
  await expect(msg(page)).toContainText('Błędna cyfra kontrolna');
  expect(await page.evaluate(() => document.body.dataset.feedback)).toBe(`error:${fb + 1}`);
  await scan(page, ']E05901234123457');
  await expect(page.getByTestId('pending')).toContainText('A-100');
  await page.getByRole('button', { name: 'Anuluj' }).click();

  // LCZ-6: kg item accepts a decimal quantity; fraction of pieces is refused (AK-4 in the UI).
  await scan(page, 'B-200');
  await keypad(page, '7,5');
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: B-200 7,5 kg');
  await scan(page, '5901234123457');
  await keypad(page, '7÷2');
  await expect(page.getByTestId('pending')).toContainText('Ułamek przy sztukach');
  await save(page);
  await expect(msg(page)).toHaveText('Ułamek przy sztukach');
  await page.getByRole('button', { name: 'Anuluj' }).click();

  // AK-10 mode (a): carton adds 12 at once; AK-9: the same EAN twice from the scanner → 2 szt.
  await page.getByRole('radio', { name: 'Skan = +1' }).click();
  await scan(page, '15901234123454');
  await expect(msg(page)).toHaveText('Zapisano: A-100 12 szt.');
  await scan(page, '5901234123457');
  await expect(page.getByTestId('progress')).toContainText('5 zapisów');
  await scan(page, '5901234123457');
  await expect(page.getByTestId('progress')).toContainText('6 zapisów');

  const e = await counts(page);
  expect(e.map((x) => [x.itemKey, x.qty, x.method])).toEqual([
    ['A-100', '295', 'expression'], ['A-100', '12', 'manual'], ['B-200', '7.5', 'manual'],
    ['A-100', '12', 'scan_each'], ['A-100', '1', 'scan_each'], ['A-100', '1', 'scan_each'],
  ]);
  expect(e[0].inputs).toMatchObject({ expr: '12*24+7', source: 'wedge' });
  expect(e[1].inputs).toMatchObject({ factor: '12' });
  expect(e[0].rawCode).toBe('5901234123457');
  expect(e.every((x) => /T.*(Z|[+-]\d\d:\d\d)$/.test(x.ts as string))).toBe(true);

  // Summary: sums per item, owner and unit (321 szt. of A-100, 7.5 kg of B-200).
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: /Podsumowanie/ }).click();
  await expect(page.getByTestId('sum-row').filter({ hasText: 'A-100' })).toContainText('321 szt.');
  await expect(page.getByTestId('sum-row').filter({ hasText: 'B-200' })).toContainText('7,5 kg');

  // DAN-4: CSV with ';', decimal comma and quoted codes; JSON with a verifiable SHA-256.
  const c = await download(page, 'CSV (systemy)');
  expect(c.name).toMatch(/\.csv$/);
  const lines = c.text.trim().split(/\r\n/);
  expect(lines[0].split(';')[0]).toBe('id_wpisu');
  expect(lines.find((l) => l.includes('"B-200"'))).toContain(';7,5;kg;');
  const j = await download(page, 'JSON (pełna kopia)');
  const o = JSON.parse(j.text);
  expect(o.format).toBe('spis-eksport');
  expect(createHash('sha256').update(JSON.stringify(o.payload)).digest('hex')).toBe(o.sha256);
  expect(o.payload.entries).toHaveLength(6);
});
