import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

export const GS = '\x1d', RS = '\x1e', EOT = '\x04';
/** SKN-11 test label (same as src/core/scannerCheck.ts). */
export const TEST_MH10 = `[)>${RS}06${GS}P12345-ABC${GS}1PRC0603FR-0710KL${GS}Q5000${GS}1T2412A${GS}10D2448${RS}${EOT}`;
const CTRL: Record<string, string> = { [GS]: 'Control+BracketRight', [RS]: 'Control+Shift+Digit6', [EOT]: 'Control+d' };

/** Hardware scanner in keyboard mode: fast keystrokes, control characters as Ctrl+]/Ctrl+^/Ctrl+D, Enter suffix. */
export async function scan(page: Page, text: string, delay = 3) {
  for (const part of text.split(/([\x1d\x1e\x04])/)) {
    if (CTRL[part]) await page.keyboard.press(CTRL[part]);
    else if (part) await page.keyboard.type(part, { delay });
  }
  await page.keyboard.press('Enter');
}

export const msg = (page: Page) => page.getByTestId('msg');
export const feedbackSeq = async (page: Page) => Number((await page.evaluate(() => document.body.dataset.feedback ?? ':0')).split(':')[1]);

/** Taps on the app keypad (KAL-1). */
export async function keypad(page: Page, expr: string) {
  for (const k of expr) await page.locator('.keypad').getByRole('button', { name: k, exact: true }).click();
}

export interface DbEntry { id: string; ts: string; kind?: string; qty: string; method: string; itemKey: string; locationCode: string; [k: string]: unknown }

/** All entries straight from IndexedDB, oldest first. */
export const dbEntries = (page: Page) =>
  page.evaluate(() => new Promise<DbEntry[]>((resolve, reject) => {
    const r = indexedDB.open('spis');
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const q = r.result.transaction('entries').objectStore('entries').getAll();
      q.onsuccess = () => {
        r.result.close();
        resolve((q.result as DbEntry[]).sort((a, b) => a.ts.localeCompare(b.ts)));
      };
      q.onerror = () => reject(q.error);
    };
  }));
export const counts = async (page: Page) => (await dbEntries(page)).filter((e) => !e.kind);

/** File leaving the device (DAN-4): no Web Share in desktop Chromium, so the download fallback is used. */
export async function download(page: Page, button: string): Promise<{ name: string; text: string }> {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()]);
  return { name: d.suggestedFilename(), text: readFileSync((await d.path())!, 'utf8') };
}

const csv = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });

export async function newInventory(page: Page, o: { items?: string; aliases?: string; locations?: string; assetPrefix?: string } = {}) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Nowy spis (koordynator)' }).click();
  await page.getByLabel('Nazwa spisu').fill('Test');
  await page.getByRole('button', { name: 'Załóż spis' }).click();
  for (const [id, name, text] of [['file-items', 'kartoteka.csv', o.items], ['file-aliases', 'aliasy.csv', o.aliases], ['file-locations', 'lokalizacje.csv', o.locations]] as const) {
    if (!text) continue;
    await page.getByTestId(id).setInputFiles(csv(name, text));
    await expect(page.getByTestId('import-report')).toContainText('zaimportowano');
  }
  if (o.assetPrefix) {
    await page.getByLabel('Prefiks numerów inwentarzowych').fill(o.assetPrefix);
    await page.getByRole('button', { name: 'Zapisz ustawienia spisu' }).click();
    await page.getByRole('button', { name: 'OK' }).click();
  }
}

const MODE = { a: 'Każdy skan = +1', b: 'Skan, potem ilość', c: 'Licznik +1 / −1 / +10' };

/** New round-1 session; SKN-11 check either skipped or done by scanning the test label with separators. */
export async function startSession(page: Page, o: { mode?: keyof typeof MODE; check?: 'skip' | 'scan' } = {}) {
  await page.getByTestId('person').fill('Tester');
  await page.getByRole('button', { name: MODE[o.mode ?? 'b'] }).click();
  await page.getByRole('button', { name: 'Rozpocznij sesję' }).click();
  await expect(page.getByRole('dialog', { name: 'Test skanera' })).toBeVisible();
  if (o.check === 'scan') {
    await scan(page, TEST_MH10);
    await expect(page.getByTestId('check-result')).toContainText('dochodzą');
    await page.getByRole('button', { name: 'Gotowe — skaner sprawny' }).click();
  } else {
    await page.getByRole('button', { name: /^Pomiń/ }).click();
  }
  await expect(page.getByTestId('location')).toHaveText('Zeskanuj lokalizację');
}

export const save = (page: Page) => page.getByRole('button', { name: 'Zapisz', exact: true }).click();
