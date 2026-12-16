import { expect, test } from '@playwright/test';
import { download, newInventory, save, scan, startSession, msg } from './helpers';

const ITEMS = 'indeks;nazwa;jednostka;rodzaj;wlasciciel\nA-100;Śruba M6;szt;ilościowa;\n';
const ALIASES = 'alias;indeks;przelicznik\n15901234123454;A-100;12\n';
const LOCS = 'kod;nazwa;typ;wlasciciel\nL-A01-01;Regał A;regał;\n';

test('DAN-9: pakiet spisu od koordynatora → drugie urządzenie dołącza i liczy z aliasami', async ({ page, browser }) => {
  await newInventory(page, { items: ITEMS, aliases: ALIASES, locations: LOCS });
  const pkg = await download(page, 'Eksportuj pakiet spisu (plik)');
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  const o = JSON.parse(pkg.text);
  expect(o.format).toBe('spis-pakiet');
  expect(o.payload.items[0]).toMatchObject({ key: 'A-100', aliases: [{ code: '15901234123454', factor: '12' }] });
  expect(Object.keys(o.payload)).toEqual(['inventory', 'round', 'items', 'patterns', 'racks', 'tares', 'locations']); // never entries

  const other = await browser.newContext();
  const p2 = await other.newPage();
  await p2.goto('./');
  await p2.getByRole('button', { name: 'Dołącz do spisu (kod)' }).click();
  await p2.getByTestId('home-file-package').setInputFiles({ name: pkg.name, mimeType: 'application/json', buffer: Buffer.from(pkg.text) });
  await expect(p2.getByRole('heading', { name: 'Test' })).toBeVisible();
  await expect(p2.getByText('dołączono pakietem')).toBeVisible();
  await startSession(p2);
  await scan(p2, 'L-A01-01');
  await scan(p2, '15901234123454');
  await expect(p2.getByTestId('qty')).toHaveValue('12');
  await save(p2);
  await expect(msg(p2)).toHaveText('Zapisano: A-100 12 szt.');

  // A damaged package is refused (SHA-256).
  await p2.goto('./');
  await p2.getByRole('button', { name: 'Dołącz do spisu (kod)' }).click();
  await p2.getByTestId('home-file-package').setInputFiles({ name: 'zly.json', mimeType: 'application/json', buffer: Buffer.from(pkg.text.replace('Śruba', 'Sruba')) });
  await expect(p2.getByRole('dialog', { name: 'Nie wczytano pakietu' })).toContainText('SHA-256');
  await other.close();
});

test.describe('DAN-3 iOS', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  test('w karcie Safari: instrukcja instalacji zamiast zakładania spisu', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByTestId('ios-install')).toContainText('Do ekranu początkowego');
    await expect(page.getByRole('button', { name: 'Nowy spis (koordynator)' })).toHaveCount(0);
    await expect(page.getByText('Dołącz (pakiet spisu)')).toHaveCount(0);
  });
});
