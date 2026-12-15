import { expect, test } from '@playwright/test';
import { counts, msg, newInventory, scan, startSession } from './helpers';

test('Baza regałów: Regał 1–5, przypięte etykiety; przy liczeniu lista regałów, błąd przy rzeczy z innego regału z podpowiedzią', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Baza danych' }).click();
  await expect(page.getByTestId('rack-row')).toHaveCount(5);
  for (const [rack, code, name] of [['Regał 1', '5901234123457', 'Obudowa OP-1003'], ['Regał 3', '96385074', 'Obudowa OP-2001']]) {
    await page.getByTestId('rack-row').filter({ hasText: rack }).click();
    await page.getByTestId('rack-code').fill(code);
    await page.getByTestId('rack-name').fill(name);
    await page.getByRole('button', { name: `Przypnij do ${rack}` }).click();
    await expect(page.getByTestId('rack-codes')).toContainText(name);
    await page.getByRole('button', { name: 'Wstecz' }).click();
  }

  await newInventory(page);
  await startSession(page, { mode: 'a' });
  await scan(page, '96385074');
  await expect(msg(page)).toHaveText('Najpierw lokalizacja — to jest z regału „Regał 3”');
  await page.getByText('Regały z bazy (2)').click(); // collapsed until opened; only racks with labels
  await page.getByRole('button', { name: 'Regał 1', exact: true }).click();
  await expect(page.getByTestId('location')).toHaveText('REGAŁ 1');
  await scan(page, '5901234123457');
  await expect(msg(page)).toHaveText('Zapisano: 05901234123457 1 szt.');
  await scan(page, '96385074');
  await expect(msg(page)).toHaveText('To jest z regału „Regał 3”. Ustaw Regał 3 i zeskanuj ponownie.');
  expect(await counts(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Regał 3', exact: true }).click();
  await scan(page, '96385074');
  await expect(msg(page)).toHaveText('Zapisano: 00000096385074 1 szt.');
  expect((await counts(page)).map((e) => e.locationCode)).toEqual(['REGAŁ 1', 'REGAŁ 3']);
  // Not in the database: counted wherever it is.
  await scan(page, '4006381333931');
  await expect(msg(page)).toHaveText('Zapisano: 04006381333931 1 szt.');
});
