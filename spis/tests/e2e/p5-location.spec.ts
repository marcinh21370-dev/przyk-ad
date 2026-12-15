import { expect, test } from '@playwright/test';
import { counts, dbEntries, msg, newInventory, scan, startSession } from './helpers';

const LOCS = 'kod;nazwa;typ;wlasciciel\nL-A01-01;Regał A półka 1;regał;\nL-A01-02;Regał A półka 2;regał;\nL-A01-03;Regał A półka 3;regał;\n';
const EAN = '5901234123457';

test('P5 lokalizacja: „Najpierw lokalizacja”, Zakończ, Pusta, postęp X z Y; przeliczenie od nowa (LCZ-5); Cofnij ostatni (LCZ-4)', async ({ page }) => {
  await newInventory(page, { locations: LOCS });
  await startSession(page, { mode: 'a' });
  await scan(page, EAN);
  await expect(msg(page)).toHaveText('Najpierw lokalizacja');

  await scan(page, 'L-A01-01');
  await expect(page.getByTestId('location')).toHaveText('L-A01-01');
  await expect(page.getByText('Regał A półka 1')).toBeVisible();
  for (let i = 1; i <= 3; i++) {
    await scan(page, EAN);
    await expect(page.getByTestId('progress')).toContainText(`${i} zapisów`);
  }
  await page.getByRole('button', { name: 'Zakończ lokalizację' }).click();
  await expect(page.getByTestId('location')).toHaveText('Zeskanuj lokalizację');
  await expect(page.getByTestId('progress')).toContainText('1 z 3 lokalizacji zakończonych');

  await scan(page, 'L-A01-02');
  await page.getByRole('button', { name: 'Pusta' }).click();
  await expect(msg(page)).toHaveText('L-A01-02: pusta (0)');
  await expect(page.getByTestId('progress')).toContainText('2 z 3 lokalizacji zakończonych');

  // Finished location scanned again → choice; recount: the first new record supersedes the old ones.
  await scan(page, 'L-A01-01');
  await expect(page.getByRole('dialog', { name: 'L-A01-01: już zakończona' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Przelicz od nowa' }).click();
  await expect(page.getByText(/Przeliczanie L-A01-01: pierwszy zapis zastąpi 4 poprzednich/)).toBeVisible();
  await scan(page, EAN);
  await expect(msg(page)).toHaveText('Zapisano: 05901234123457 1 szt.');
  await scan(page, EAN);
  await expect(page.getByTestId('progress')).toContainText('7 zapisów');

  // Undo last → a correcting entry, nothing is deleted.
  await page.getByRole('button', { name: 'Cofnij ostatni' }).click();
  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  await expect(msg(page)).toHaveText('Cofnięto: 05901234123457 1 szt.');

  const all = await dbEntries(page);
  expect(all).toHaveLength(8);
  const first = all.find((e) => (e.supersedes as string[] | undefined)?.length)!;
  expect(first.supersedes).toHaveLength(4); // 3 counts + the „done” mark of L-A01-01
  const voided = all.find((e) => e.kind === 'void')!;
  expect(voided).toMatchObject({ reason: 'Cofnij ostatni', qty: '0', corrects: all[6].id });

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: /Podsumowanie/ }).click();
  await expect(page.getByTestId('sum-row')).toHaveCount(1);
  await expect(page.getByTestId('sum-row')).toContainText('1 szt.'); // only the new count of L-A01-01
  expect((await counts(page)).length).toBe(5);
});

test('P5: po 10 min bez wpisu pytanie „Nadal {lokalizacja}?”', async ({ page }) => {
  await page.clock.install();
  await newInventory(page);
  await startSession(page);
  await scan(page, 'L-A01-01');
  await expect(page.getByTestId('location')).toHaveText('L-A01-01');
  await page.clock.fastForward('09:00');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.clock.fastForward('01:30');
  await expect(page.getByRole('dialog', { name: 'Nadal L-A01-01?' })).toBeVisible();
  await page.getByRole('button', { name: 'Nie — zeskanuję inną' }).click();
  await expect(page.getByTestId('location')).toHaveText('Zeskanuj lokalizację');
});
