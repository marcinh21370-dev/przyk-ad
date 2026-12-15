import { expect, test } from '@playwright/test';
import { counts, EOT, GS, msg, newInventory, RS, scan, startSession } from './helpers';

const LABEL = `[)>${RS}06${GS}P12345-ABC${GS}1PRC0603FR-0710KL${GS}Q5000${GS}1T2412A${GS}10D2448${RS}${EOT}`;

test('P3 rolka bez średnicy: etykieta 2D z plombą (label_full); druga etykieta (SKN-8); kody 1D + licznik RTG (XR-3)', async ({ page }) => {
  await newInventory(page);
  await startSession(page, { mode: 'b', check: 'scan' }); // SKN-11: separators verified
  await scan(page, 'L-A01-01');
  let taps = 0;
  const tap = async (name: string) => {
    taps++;
    await page.getByRole('button', { name, exact: true }).click();
  };

  // One 2D code, seal intact → label quantity.
  await scan(page, LABEL);
  await expect(page.getByTestId('pending')).toContainText('partia 2412A');
  await expect(page.getByTestId('pending')).toContainText('etykieta 5000');
  await tap('Tak');
  await expect(page.getByTestId('label-qty')).toContainText('5000 szt.');
  await tap('Zapisz');
  expect(taps).toBeLessThanOrEqual(4);
  await expect(msg(page)).toHaveText('Zapisano: RC0603FR-0710KL 5000 szt.');

  // SKN-8: same item, lot and quantity in this location within 60 s, no unique ID → question.
  await scan(page, LABEL);
  await expect(page.getByRole('dialog', { name: 'Ta sama rolka, druga etykieta?' })).toBeVisible();
  await page.getByRole('button', { name: 'Tak — pomiń' }).click();
  await expect(msg(page)).toContainText('Pominięto drugą etykietę');

  // Separate 1D codes build one entry (SKN-6); seal broken → X-ray counter, result scanned from its printout.
  await scan(page, 'L-A01-02');
  taps = 0;
  await scan(page, '1PRC0603FR-0710KL');
  await scan(page, 'Q5000');
  await scan(page, '1T2412A');
  await expect(page.getByTestId('pending')).toContainText('partia 2412A');
  await expect(page.getByText('Fabryczna plomba nienaruszona?').first()).toBeVisible();
  await tap('Nie');
  await expect(page.getByText('J-STD-033')).toBeVisible();
  await tap('Licznik RTG');
  await scan(page, '4980');
  await expect(page.getByTestId('qty')).toHaveValue('4980');
  await tap('Zapisz');
  expect(taps).toBeLessThanOrEqual(4);
  await expect(msg(page)).toHaveText('Zapisano: RC0603FR-0710KL 4980 szt.');

  const e = await counts(page);
  expect(e.map((x) => [x.locationCode, x.method, x.qty, x.lot, x.dateCode, x.u])).toEqual([
    ['L-A01-01', 'label_full', '5000', '2412A', '2448', undefined],
    ['L-A01-02', 'xray_counter', '4980', '2412A', undefined, undefined], // δ empty → exact
  ]);
  expect(e[0].inputs).toMatchObject({ labelQty: '5000', labelQtySrc: 'Q', mpn: 'RC0603FR-0710KL' });
  expect(e[1].rawCode).toBe('1PRC0603FR-0710KL + Q5000 + 1T2412A');
});

test('D8: bez sprawdzonych separatorów etykieta MH10 bez ⟨GS⟩ jest odrzucana, nie zgadywana', async ({ page }) => {
  await newInventory(page);
  await startSession(page, { check: 'skip' });
  await scan(page, 'L-A01-01');
  await scan(page, `[)>${RS}06P12345-ABC1PRC0603FR-0710KLQ50001T2412A10D2448`);
  await expect(msg(page)).toContainText('Brak separatorów');
  expect(await counts(page)).toHaveLength(0);
});
