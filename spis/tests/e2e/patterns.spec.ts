import { expect, test } from '@playwright/test';
import { counts, keypad, labelPng, msg, newInventory, save, scan, startSession } from './helpers';

test('Wzorzec kartonu: zdjęcie etykiety (kod odczytany ze zdjęcia) → skan → etykieta i wzorzec → waga z wzorca minus tara, tara edytowalna', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Baza danych' }).click();
  await page.getByRole('button', { name: /Wzorce kartonów/ }).click();
  await page.getByRole('button', { name: 'Dodaj wzorzec' }).click();
  await page.getByTestId('pat-photo').setInputFiles({ name: 'etykieta.png', mimeType: 'image/png', buffer: labelPng('2000000137254') });
  await expect(page.getByTestId('pat-code')).toHaveValue('2000000137254', { timeout: 20_000 });
  await page.getByTestId('pat-name').fill('KOMPLET OP-1003-D,E biały');
  await page.getByTestId('pat-pcs').fill('200');
  await page.getByTestId('pat-unitMassG').fill('24,36');
  await page.getByTestId('pat-runnerMassG').fill('31,68');
  await page.getByTestId('pat-taraG').fill('247,6');
  await page.getByTestId('pat-note').fill('OP-1003-D spód + OP-1003-E góra');
  await page.getByRole('button', { name: 'Zapisz wzorzec' }).click();
  await expect(page.getByText('200 szt. · MasaR 24,36 g · tara 247,6 g')).toBeVisible();

  await newInventory(page, { scales: [{ name: 'Waga gramowa', unit: 'g', d: '0,1' }] });
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  await scan(page, '2000000137254');
  const card = page.getByTestId('pattern');
  await expect(card).toContainText('KOMPLET OP-1003-D,E biały');
  await expect(card).toContainText('Pełny karton: 200 szt.');
  await expect(card.locator('img')).toBeVisible();
  await page.getByRole('button', { name: 'Pełny karton: 200' }).click();
  await expect(page.getByTestId('qty')).toHaveValue('200');

  // Half-empty carton: (2683,6 − 247,6) ÷ 24,36 = 100.
  await page.getByRole('button', { name: 'Waga z wzorca' }).click();
  await expect(page.getByTestId('tara')).toHaveValue('247,6');
  await keypad(page, '2683,6');
  await expect(page.getByTestId('pattern-result')).toHaveText('= 100 ± 1 szt. (szacunek; niepewność zaniżona: brak rozrzutu mas)');
  // A different empty carton: tara typed by hand.
  await page.getByTestId('tara').click();
  await page.locator('.keypad').getByRole('button', { name: 'Wyczyść' }).click();
  await keypad(page, '200');
  await expect(page.getByTestId('pattern-result')).toContainText('= 102 ± 1 szt.');
  await save(page);
  await expect(msg(page)).toContainText('Zapisano: 02000000137254 102 ± 1 szt.');
  const [e] = await counts(page);
  expect(e).toMatchObject({ method: 'weight', qty: '102', inputs: { pattern: { brutto: '2683.6', tara: '200', unitMassG: '24.36', taraEdited: true } } });
});

test('Komplet dwóch detali: suma MasaR; tara wybrana z listy, nowa tara dodana przy ważeniu', async ({ page }) => {
  await page.goto('./#/db');
  await page.getByRole('button', { name: 'Dodaj tarę' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Skrzynka');
  await page.getByRole('dialog').getByRole('button', { name: 'Dalej' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('500');
  await page.getByRole('dialog').getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByTestId('tares')).toContainText('Skrzynka — 500 g');

  await page.goto('./#/patterns');
  await page.getByRole('button', { name: 'Dodaj wzorzec' }).click();
  await page.getByTestId('pat-code').fill('2000000137254');
  await page.getByTestId('pat-name').fill('KOMPLET OP-1003-D,E');
  await page.getByTestId('pat-pcs').fill('200');
  await page.getByTestId('pat-unitMassG').fill('12,18');
  await page.getByTestId('pat-massR2G').fill('12,18');
  await page.getByRole('button', { name: 'Zapisz wzorzec' }).click(); // no tara on the pattern
  await expect(page.getByText('MasaR 12,18 g + 12,18 g = 24,36 g')).toBeVisible();

  await newInventory(page, { scales: [{ name: 'Waga gramowa', unit: 'g', d: '0,1' }] });
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  await scan(page, '2000000137254');
  await page.getByRole('button', { name: 'Waga z wzorca' }).click();
  await expect(page.getByTestId('tara-pick')).toHaveValue('manual');
  await page.getByTestId('tara-pick').selectOption({ label: 'Skrzynka — 500 g' });
  await expect(page.getByTestId('tara')).toHaveValue('500');
  await page.getByRole('button', { name: '+ Dodaj tarę' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Karton 60×40');
  await page.getByRole('dialog').getByRole('button', { name: 'Dalej' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('247,6');
  await page.getByRole('dialog').getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByTestId('tara')).toHaveValue('247,6');
  await page.getByTestId('brutto').click();
  await keypad(page, '2683,6');
  // (2683,6 − 247,6) ÷ (12,18 + 12,18) = 100 sets.
  await expect(page.getByTestId('pattern-result')).toContainText('= 100 ± 1 szt.');
  await save(page);
  const [e] = await counts(page);
  expect(e).toMatchObject({ qty: '100', inputs: { pattern: { unitMassG: '12.18', massR2G: '12.18', massG: '24.36', taraName: 'Karton 60×40', tara: '247.6' } } });
});
