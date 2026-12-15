import { expect, test } from '@playwright/test';
import { counts, msg, newInventory, scan, startSession } from './helpers';

test('Lokalizacja wpisana ręcznie (regał bez etykiety): przyjęta, zapamiętana po ponownym otwarciu, wpisy z tą lokalizacją', async ({ page }) => {
  await newInventory(page);
  await startSession(page, { mode: 'a' });
  await page.getByRole('button', { name: 'lub wpisz / wybierz z listy' }).click();
  await page.getByRole('dialog').getByLabel('Szukaj').fill('regał przy oknie');
  await page.getByRole('button', { name: 'Użyj „REGAŁ PRZY OKNIE”' }).click();
  await expect(page.getByTestId('location')).toHaveText('REGAŁ PRZY OKNIE');
  await expect(page.getByText('(spoza listy)').first()).toBeVisible();
  await scan(page, '5901234123457');
  await expect(msg(page)).toHaveText('Zapisano: 05901234123457 1 szt.');
  await page.reload();
  await expect(page.getByTestId('location')).toHaveText('REGAŁ PRZY OKNIE');
  expect((await counts(page))[0].locationCode).toBe('REGAŁ PRZY OKNIE');
});
