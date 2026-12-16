import { expect, test } from '@playwright/test';
import { keypad, msg, save, scan, startSession } from './helpers';

test('Przykład: jeden przycisk tworzy spis z kartoteką, aliasami, lokalizacjami i wagami; przykład da się policzyć', async ({ page }) => {
  await page.goto('./#/settings');
  await page.getByRole('button', { name: /Przykład krok po kroku/ }).click();
  await expect(page.getByRole('heading', { name: /Drobnica na wadze/ })).toBeVisible();
  await page.getByTestId('create-example').click();
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.getByText('Kartoteka: 5 · lokalizacje: 4')).toBeVisible();
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  await expect(page.getByText('Regał A, półka 1')).toBeVisible();
  await scan(page, '15901234123454'); // carton alias = 500 washers
  await expect(page.getByTestId('qty')).toHaveValue('500');
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: PDK-M6 500 szt.');
  await scan(page, 'PDK-M6');
  await page.getByRole('button', { name: 'Waga', exact: true }).click();
  await page.getByTestId('ns').click();
  await keypad(page, '50');
  await page.getByTestId('m1').click();
  await keypad(page, '0,6');
  await page.getByTestId('mnet').click();
  await keypad(page, '12');
  await expect(page.getByTestId('weigh-result')).toContainText('1000 ±');
});
