import { expect, test } from '@playwright/test';
import { type Page, expect as ex } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { counts, keypad, labelPng, msg, newInventory, save, scan, startSession, toSummary } from './helpers';

/** The folder is used while counting only through racks: assign the label to Regał 1. */
async function toRack1(page: Page, label: string) {
  await page.goto('./#/db');
  await page.getByTestId('rack-row').filter({ hasText: 'Regał 1' }).click();
  await page.getByRole('checkbox', { name: new RegExp(label) }).click();
  await ex(page.getByTestId('rack-codes')).toContainText(label);
}
const atRack1 = async (page: Page) => {
  await page.getByText(/Regały z bazy/).click();
  await page.getByRole('button', { name: 'Regał 1', exact: true }).click();
};

test('Folder etykiet: zdjęcie etykiety z tekstem uzupełnia pola (OCR offline)', async ({ page }) => {
  await page.goto('./');
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'), x = c.getContext('2d')!;
    c.width = 900; c.height = 360;
    x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 360); x.fillStyle = '#000'; x.font = '36px sans-serif';
    ['KOMPLET; OP-1003-D,E biały', 'MasaR: 24.36g', 'MasaW: 31.68g', 'Tara: 247.6 g', 'Sztuk: 200'].forEach((l, i) => x.fillText(l, 30, 60 + i * 64));
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.getByRole('button', { name: 'Baza danych' }).click();
  await page.getByRole('button', { name: /Folder etykiet/ }).click();
  await page.getByRole('button', { name: 'Dodaj etykietę' }).click();
  await page.getByTestId('pat-photo').setInputFiles({ name: 'etykieta.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByText('Sprawdź odczytane dane')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('pat-name')).toHaveValue('KOMPLET OP-1003-D,E biały');
  await expect(page.getByTestId('pat-pcs')).toHaveValue('200');
  await expect(page.getByTestId('pat-unitMassG')).toHaveValue('24.36');
  await expect(page.getByTestId('pat-runnerMassG')).toHaveValue('31.68');
  await expect(page.getByTestId('pat-taraG')).toHaveValue('247.6');
});

/** A label picture drawn in the page (lines of text, black on white) as PNG bytes. */
const textPng = async (page: Page, lines: string[]) => Buffer.from(await page.evaluate((ls) => {
  const c = document.createElement('canvas'), x = c.getContext('2d')!;
  c.width = 900; c.height = 80 + ls.length * 64;
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000'; x.font = '36px sans-serif';
  ls.forEach((l, i) => x.fillText(l, 30, 60 + i * 64));
  return c.toDataURL('image/png').split(',')[1];
}, lines), 'base64');

test('Etykieta bez kodu kreskowego (OP-933-D): rozpoznana po nazwie, kodzie detalu i ze zdjęcia; po skanie zdjęcie detalu', async ({ page }) => {
  await page.goto('./#/patterns');
  await page.getByRole('button', { name: 'Dodaj etykietę' }).click();
  await page.getByTestId('pat-photo').setInputFiles({ name: 'e.png', mimeType: 'image/png', buffer: await textPng(page, ['Nazwa detalu:', 'OP-933-D', 'Granulat : ABS BIAŁY', 'Ilość : 400 sztuk']) });
  await expect(page.getByText('Bez kodu kreskowego: kodem jest nazwa detalu (np. OP-933-D).')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('pat-name')).toHaveValue('OP-933-D biały'); // colour added from „Granulat : ABS BIAŁY”
  await expect(page.getByTestId('pat-code')).toHaveValue('OP-933-D');
  await expect(page.getByTestId('pat-pcs')).toHaveValue('400');
  await page.getByTestId('pat-image').setInputFiles({ name: 'obudowa.png', mimeType: 'image/png', buffer: labelPng('5901234123457') });
  await expect(page.getByTestId('pat-image-view')).toBeVisible();
  await page.getByRole('button', { name: '+ Dodaj detal' }).click();
  await page.getByTestId('part-code').last().fill('P_008.01.00933.07.01');
  await page.getByRole('button', { name: 'Zapisz etykietę' }).click();
  await expect(page.getByText('400 szt.')).toBeVisible();
  await toRack1(page, 'OP-933-D');

  await newInventory(page);
  await startSession(page, { mode: 'b' });
  await atRack1(page);
  const found = async () => {
    await expect(page.getByTestId('pattern')).toContainText('OP-933-D', { timeout: 90_000 });
    await expect(page.getByTestId('pattern-image')).toBeVisible();
    await page.getByRole('button', { name: 'Anuluj' }).click();
  };
  await page.getByRole('button', { name: 'Kod ręcznie' }).click(); // 1. by name
  await page.getByRole('dialog').getByRole('textbox').fill('op-933-d');
  await page.getByRole('dialog').getByRole('button', { name: 'Dalej' }).click();
  await found();
  await scan(page, 'P_008.01.00933.07.01'); // 2. by a part code (QR / scanner)
  await found();
  await page.getByTestId('label-ocr').setInputFiles({ name: 'z.png', mimeType: 'image/png', buffer: await textPng(page, ['Nazwa detalu:', 'OP-933-D', 'Ilość : 400 sztuk']) }); // 3. photo of the label text
  await found();
});

test('Wzorzec kartonu: zdjęcie etykiety (kod odczytany ze zdjęcia) → skan → etykieta i wzorzec → waga z wzorca minus tara, tara edytowalna', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Baza danych' }).click();
  await page.getByRole('button', { name: /Folder etykiet/ }).click();
  await page.getByRole('button', { name: 'Dodaj etykietę' }).click();
  await page.getByTestId('pat-photo').setInputFiles({ name: 'etykieta.png', mimeType: 'image/png', buffer: labelPng('2000000137254') });
  await expect(page.getByTestId('pat-code')).toHaveValue('2000000137254', { timeout: 20_000 });
  await page.getByRole('button', { name: 'OK' }).click({ timeout: 60_000 }); // OCR summary (this picture has no text)
  await page.getByTestId('pat-name').fill('KOMPLET OP-1003-D,E biały');
  await page.getByTestId('pat-pcs').fill('200');
  await page.getByTestId('pat-unitMassG').fill('24,36');
  await page.getByTestId('pat-runnerMassG').fill('31,68');
  await page.getByTestId('pat-taraG').fill('247,6');
  for (const [code, name] of [['P_008.01.01295.07.01', 'OP-1003-D; Etap: [WTR]; wer: [biały PC+ABS]; Spód'], ['P_008.01.01296.07.01', 'OP-1003-E; Etap: [WTR]; wer: [biały PC+ABS]; Góra']]) {
    await page.getByRole('button', { name: '+ Dodaj detal' }).click();
    await page.getByTestId('part-code').last().fill(code);
    await page.getByTestId('part-name').last().fill(name);
  }
  await page.getByRole('button', { name: 'Zapisz etykietę' }).click();
  await expect(page.getByText('200 szt. · MasaR 24,36 g · tara 247,6 g')).toBeVisible();
  const parts = page.getByTestId('parts');
  await expect(parts).toContainText('Skład kompletu: 2 detale');
  await expect(parts.getByText('P_008.01.01296.07.01')).toBeHidden(); // folded until opened
  await parts.getByText('Skład kompletu').click();
  await expect(parts).toContainText('P_008.01.01296.07.01 OP-1003-E; Etap: [WTR]; wer: [biały PC+ABS]; Góra');
  await toRack1(page, 'KOMPLET OP-1003-D,E biały');

  await newInventory(page, { scales: [{ name: 'Waga gramowa', unit: 'g', d: '0,1' }] });
  await startSession(page, { mode: 'b' });
  await atRack1(page);
  await scan(page, '2000000137254');
  const card = page.getByTestId('pattern');
  await expect(card).toContainText('KOMPLET OP-1003-D,E biały');
  await expect(card).toContainText('Pełny karton: 200 szt.');
  await expect(card.locator('img')).toBeVisible();
  await expect(card.getByTestId('parts')).toContainText('Skład kompletu: 2 detale');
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
  await page.getByRole('button', { name: 'Dodaj etykietę' }).click();
  await page.getByTestId('pat-code').fill('2000000137254');
  await page.getByTestId('pat-name').fill('KOMPLET OP-1003-D,E');
  await page.getByTestId('pat-pcs').fill('200');
  await page.getByTestId('pat-unitMassG').fill('24,36'); // one MasaR for the whole set, as on the label
  await expect(page.getByTestId('pat-massR2G')).toHaveCount(0);
  for (const code of ['P_008.01.01295.07.01', 'P_008.01.01296.07.01']) {
    await page.getByRole('button', { name: '+ Dodaj detal' }).click();
    await page.getByTestId('part-code').last().fill(code);
  }
  await page.getByRole('button', { name: 'Zapisz etykietę' }).click(); // no tara on the pattern
  await expect(page.getByText('200 szt. · MasaR 24,36 g')).toBeVisible();
  // A second label stays only in the folder: photo + name, no data, not on any rack.
  await page.getByRole('button', { name: 'Dodaj etykietę' }).click();
  await page.getByTestId('pat-code').fill('5901234123457');
  await page.getByTestId('pat-name').fill('Luźna etykieta');
  await page.getByRole('button', { name: 'Zapisz etykietę' }).click();
  await expect(page.getByText('Luźna etykieta')).toBeVisible();
  await toRack1(page, 'KOMPLET OP-1003-D,E');

  await newInventory(page, { scales: [{ name: 'Waga gramowa', unit: 'g', d: '0,1' }] });
  await startSession(page, { mode: 'b' });
  await atRack1(page);
  await scan(page, '5901234123457');
  await expect(page.getByTestId('qty')).toBeVisible();
  await expect(page.getByTestId('pattern')).toHaveCount(0); // in the folder but not on a rack: not used
  await page.getByRole('button', { name: 'Anuluj' }).click();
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
  // (2683,6 − 247,6) ÷ 24,36 = 100 sets.
  await expect(page.getByTestId('pattern-result')).toContainText('= 100 ± 1 szt.');
  await expect(page.getByTestId('pattern-sets')).toHaveText('100 kompletów = 200 szt. detali (2 w komplecie)');
  // This box's label: MasaR 25,1 g — within ±8,3 % of 24,36 g: highlighted, counted with 25,1.
  await page.getByTestId('masaR').click();
  await keypad(page, '25,1');
  await expect(page.getByTestId('masar-check')).toContainText('mieści się w tolerancji');
  await expect(page.getByTestId('pattern-result')).toContainText('= 97 ± 1 szt.');
  // 27 g is over the tolerance: saving asks first.
  await page.locator('.keypad').getByRole('button', { name: 'Wyczyść' }).click();
  await keypad(page, '27');
  await expect(page.getByTestId('masar-check')).toContainText('Znaczna różnica MasaR');
  await expect(page.getByTestId('pattern-sets')).toHaveText('90 kompletów = 180 szt. detali (2 w komplecie)');
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Akceptuję' }).click();
  const [e] = await counts(page);
  expect(e).toMatchObject({ qty: '90', inputs: { carton: '02000000137254', pattern: { unitMassG: '24.36', massG: '24.36', massBoxG: '27', massCheck: 'zaakceptowana różnica 10.8%', taraName: 'Karton 60×40', tara: '247.6' } } });

  // A second, full carton of the same label: the spreadsheet says 2 cartons.
  await scan(page, '2000000137254');
  await page.getByRole('button', { name: 'Pełny karton: 200' }).click();
  await save(page);
  await toSummary(page);
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'XLSX (ludzie)' }).click()]);
  const files = unzipSync(readFileSync((await d.path())!));
  const sums = strFromU8(files['xl/worksheets/sheet2.xml']);
  expect(sums).toContain('Kartonów');
  expect(sums).toMatch(/>290<\/v>.*?>2<\/v>.*?<v>2<\/v>/s); // 290 sets, 2 entries, 2 cartons
});
