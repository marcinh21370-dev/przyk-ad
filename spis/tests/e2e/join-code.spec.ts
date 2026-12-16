import { expect, test } from '@playwright/test';
import { newInventory, scan } from './helpers';

const ITEMS = 'indeks;nazwa;jednostka;rodzaj;wlasciciel\n' + Array.from({ length: 150 }, (_, i) => `A-${i};Śruba M${i};szt;ilościowa;\n`).join('');

test('Generuj kod: koordynator pokazuje kod QR, pracownik dołącza skanując go (bez pliku, bez internetu)', async ({ page, browser }) => {
  await newInventory(page, { items: ITEMS });
  await page.getByTestId('gen-code').click();
  const qr = page.getByTestId('join-qr');
  await expect(qr.locator('svg')).toBeVisible();
  // Collect every part as the codes cycle on screen.
  const parts = new Set<string>();
  let total = 0;
  while (!total || parts.size < total) {
    const c = (await qr.getAttribute('data-chunk'))!;
    parts.add(c);
    total = +c.split('|')[3];
    await page.waitForTimeout(200);
  }
  expect(total).toBeGreaterThan(1);

  const other = await browser.newContext();
  const p2 = await other.newPage();
  await p2.goto('./');
  await expect(p2.getByRole('button', { name: /Dołącz \(pakiet spisu\)|Importuj sesje/ })).toHaveCount(0);
  await p2.getByRole('button', { name: 'Dołącz do spisu (kod)' }).click();
  const [first, ...rest] = [...parts];
  await scan(p2, first, 1);
  await expect(p2.getByTestId('join-progress')).toContainText(`Odczytano 1 z ${total}`);
  for (const c of rest) await scan(p2, c, 1);
  await expect(p2.getByRole('heading', { name: 'Test' })).toBeVisible();
  await expect(p2.getByText('Kartoteka: 150')).toBeVisible();
  await expect(p2.getByText('dołączono pakietem')).toBeVisible();
  // The QR is drawn to the box size, not at 1 px per module.
  // The code cycles, so the svg can be replaced between finding it and measuring it: poll.
  await expect.poll(async () => (await qr.locator('svg').boundingBox())?.width ?? 0).toBeGreaterThan(250);

  // The joined copy can be removed from the phone.
  await p2.getByRole('button', { name: 'Usuń spis z tego telefonu' }).click();
  await p2.getByRole('dialog').getByRole('button', { name: 'Usuń spis' }).click();
  await expect(p2.getByRole('button', { name: /Test/ })).toHaveCount(0);
  await other.close();
});

test('Kod tekstowy: koordynator wysyła kod z liter i cyfr, pracownik go wkleja', async ({ page, browser }) => {
  await newInventory(page, { items: ITEMS });
  await page.getByTestId('gen-code').click();
  const code = await page.getByTestId('join-text').inputValue();
  expect(code).toMatch(/^SPIS1\|/);
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await p2.goto('./');
  await p2.getByRole('button', { name: 'Dołącz do spisu (kod)' }).click();
  await p2.getByTestId('join-paste').fill(code);
  await expect(p2.getByText('Kartoteka: 150')).toBeVisible();
  await other.close();
});
