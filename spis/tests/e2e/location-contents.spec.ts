import { expect, test } from '@playwright/test';
import { newInventory, scan, startSession } from './helpers';

test('Zawartość lokalizacji: każda pokazuje swoje policzone pozycje; powrót do poprzedniej z listy pokazuje jej zawartość', async ({ page }) => {
  await newInventory(page);
  await startSession(page, { mode: 'a' });
  await scan(page, 'L-A01-01');
  await scan(page, '5901234123457');
  await scan(page, '5901234123457');
  const box = page.getByTestId('loc-contents');
  await expect(box).toContainText('Policzone w L-A01-01: 1 poz., 2 wpis(ów)');
  await expect(box).toContainText('05901234123457');

  // Next location typed by hand: starts empty, gets its own items.
  await page.getByRole('button', { name: 'Wybierz lok.' }).click();
  await page.getByRole('dialog').getByLabel('Szukaj').fill('regał przy oknie');
  await page.keyboard.press('Enter');
  await expect(box).toContainText('Policzone w REGAŁ PRZY OKNIE: nic');
  await scan(page, '96385074');
  await expect(box).toContainText('00000096385074');
  await expect(box).not.toContainText('05901234123457');

  // Back to the previous one from the list (locations of this session come first).
  await page.getByRole('button', { name: 'Wybierz lok.' }).click();
  await expect(page.getByRole('dialog')).toContainText('REGAŁ PRZY OKNIE');
  await page.getByRole('dialog').getByRole('button', { name: /^L-A01-01/ }).click();
  await expect(box).toContainText('Policzone w L-A01-01: 1 poz., 2 wpis(ów)');
  await expect(box).toContainText('2 szt.');
});
