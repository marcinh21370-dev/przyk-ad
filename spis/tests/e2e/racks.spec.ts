import { expect, test } from '@playwright/test';
import { counts, labelPng, msg, newInventory, scan, startSession } from './helpers';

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

test('Etykieta na regale: zdjęcie z pliku (kod odczytany ze zdjęcia), podgląd po dotknięciu, zdjęcie dodane później', async ({ page }) => {
  await page.goto('./#/db');
  await page.getByTestId('rack-row').filter({ hasText: 'Regał 2' }).click();
  await page.getByTestId('rack-photo').setInputFiles({ name: 'etykieta.png', mimeType: 'image/png', buffer: labelPng('2000000137254') });
  await expect(page.getByTestId('rack-code')).toHaveValue('2000000137254', { timeout: 20_000 });
  await page.getByTestId('rack-name').fill('KOMPLET OP-1003');
  await page.getByRole('button', { name: 'Przypnij do Regał 2' }).click();
  await page.getByTestId('rack-label').filter({ hasText: 'KOMPLET OP-1003' }).click();
  const prev = page.getByTestId('label-preview');
  await expect(prev.locator('img')).toBeVisible();
  await expect(prev).toContainText('02000000137254');
  await page.getByRole('dialog').getByRole('button', { name: 'Zamknij' }).click();

  // A label attached without a photo gets one from its preview.
  await page.getByTestId('rack-code').fill('96385074');
  await page.getByRole('button', { name: 'Przypnij do Regał 2' }).click();
  await page.getByTestId('rack-label').filter({ hasText: '96385074' }).click();
  await expect(page.getByTestId('label-preview')).toContainText('Brak zdjęcia etykiety.');
  await page.getByTestId('label-preview').locator('input[type=file]').last().setInputFiles({ name: 'e.png', mimeType: 'image/png', buffer: labelPng('2000000137254') });
  await expect(page.getByTestId('label-preview').locator('img')).toBeVisible({ timeout: 20_000 });
});
