import { expect, test } from '@playwright/test';
import { counts, msg, newInventory, save, scan, startSession } from './helpers';

test('P4 środek trwały: stan i ilość 1; to samo ID drugi raz → ostrzeżenie bez dodania (AK-9)', async ({ page }) => {
  await newInventory(page, { assetPrefix: 'INV-' });
  await startSession(page);
  await scan(page, 'L-B02-01');
  await scan(page, 'INV-000123');
  await page.getByRole('radio', { name: 'Uszkodzony' }).click();
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: INV-000123 1 szt.');

  await scan(page, 'INV-000123');
  await expect(page.getByRole('dialog', { name: 'Już policzone w tej sesji' })).toBeVisible();
  await page.getByRole('button', { name: 'Pomiń', exact: true }).click();
  await expect(msg(page)).toHaveText('Duplikat INV:INV-000123 — nie dodano');

  const e = await counts(page);
  expect(e).toHaveLength(1);
  expect(e[0]).toMatchObject({ qty: '1', unit: 'szt', condition: 'uszkodzony', uniqueId: 'INV:INV-000123', method: 'scan_each', locationCode: 'L-B02-01' });
});
