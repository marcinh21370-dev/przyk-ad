import { expect, test } from '@playwright/test';
import { counts, EOT, GS, keypad, msg, newInventory, RS, save, scan, startSession } from './helpers';

const reel = (lot: string) => `[)>${RS}06${GS}1PRC0603FR-0710KL${GS}Q5000${GS}1T${lot}${RS}${EOT}`;

test('P3 rolka ze średnicą: punkt kalibracji z rolki z plombą, potem „Średnica” → 2134 ± 111 (AK-6 w UI); „prawie pusta”', async ({ page }) => {
  await newInventory(page, { reelTypes: [{ name: '7″', hub: '60' }] });
  await startSession(page, { mode: 'b', check: 'scan' });
  await scan(page, 'L-A01-01');

  // A sealed reel with D measured becomes the calibration point (N = 5000 from the label, D = 170 mm).
  await scan(page, reel('2412A'));
  await page.getByRole('button', { name: 'Tak', exact: true }).click();
  await keypad(page, '170');
  await page.getByTestId('reel-type').selectOption({ label: '7″ (piasta 60 mm)' });
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: RC0603FR-0710KL 5000 szt.');

  // Another reel without a seal: Nie → Średnica → D → Zapisz (3 taps besides the number).
  let taps = 0;
  const tap = async (name: string) => {
    taps++;
    await page.getByRole('button', { name, exact: true }).click();
  };
  await scan(page, reel('2412B'));
  await tap('Nie');
  await tap('Średnica');
  await keypad(page, '120');
  await expect(page.getByTestId('reel-result')).toHaveText('= 2134 ± 111 szt. (szacunek; niepewność zaniżona: nieznany rozrzut między rolkami)');
  await expect(page.getByText(/a = 0,197628 szt\.\/mm² z 1 punktu/)).toBeVisible();
  await tap('Zapisz');
  expect(taps).toBeLessThanOrEqual(4);
  await expect(msg(page)).toHaveText('Zapisano: RC0603FR-0710KL 2134 ± 111 szt. (szacunek; niepewność zaniżona: nieznany rozrzut między rolkami)');

  // Nearly empty reel: below 10 % of the reference quantity.
  await scan(page, reel('2412C'));
  await page.getByRole('button', { name: 'Nie', exact: true }).click();
  await page.getByRole('button', { name: 'Średnica', exact: true }).click();
  await keypad(page, '65');
  await expect(page.getByText('prawie pusta: policz licznikiem RTG albo ręcznie')).toBeVisible();
  await page.getByRole('button', { name: 'Anuluj' }).click();

  const e = await counts(page);
  expect(e.map((x) => [x.method, x.qty])).toEqual([['label_full', '5000'], ['reel_calc', '2134']]);
  expect(e[1].u as number).toBeCloseTo(55.4, 1);
  expect((e[1].inputs.profileIds as string[]).length).toBe(1);
  expect(e[1].inputs.reel).toMatchObject({ D: '120', hub: '60', points: 1 });
});
