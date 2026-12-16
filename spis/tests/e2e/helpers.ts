import { deflateSync, crc32 } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

export const GS = '\x1d', RS = '\x1e', EOT = '\x04';
/** SKN-11 test label (same as src/core/scannerCheck.ts). */
export const TEST_MH10 = `[)>${RS}06${GS}P12345-ABC${GS}1PRC0603FR-0710KL${GS}Q5000${GS}1T2412A${GS}10D2448${RS}${EOT}`;
const CTRL: Record<string, string> = { [GS]: 'Control+BracketRight', [RS]: 'Control+Shift+Digit6', [EOT]: 'Control+d' };

/** Hardware scanner in keyboard mode: fast real keystrokes, control characters as Ctrl+]/Ctrl+^/Ctrl+D, Enter suffix. */
export async function scan(page: Page, text: string, delay = 3) {
  // Let the screen finish rendering first, as a person would: a scanner aimed during a screen change is not what we test.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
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

export interface DbEntry { id: string; ts: string; kind?: string; qty: string; method: string; itemKey: string; locationCode: string; inputs: Record<string, unknown>; u?: number | null; [k: string]: unknown }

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

export interface InvOpts {
  items?: string; aliases?: string; locations?: string; assetPrefix?: string;
  scales?: { name: string; unit: 'kg' | 'g'; d: string; u?: string }[];
  reelTypes?: { name: string; hub: string }[];
}

export async function newInventory(page: Page, o: InvOpts = {}) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Nowy spis (koordynator)' }).click();
  await page.getByLabel('Nazwa spisu').fill('Test');
  await page.getByRole('button', { name: 'Załóż spis' }).click();
  for (const [id, name, text] of [['file-items', 'kartoteka.csv', o.items], ['file-aliases', 'aliasy.csv', o.aliases], ['file-locations', 'lokalizacje.csv', o.locations]] as const) {
    if (!text) continue;
    await page.getByTestId(id).setInputFiles(csv(name, text));
    await expect(page.getByTestId('import-report')).toContainText('zaimportowano');
  }
  if (o.assetPrefix || o.scales || o.reelTypes) {
    if (o.assetPrefix) await page.getByLabel('Prefiks numerów inwentarzowych').fill(o.assetPrefix);
    for (const [i, w] of (o.scales ?? []).entries()) {
      await page.getByRole('button', { name: 'Dodaj wagę' }).click();
      await page.getByLabel('Nazwa wagi').nth(i).fill(w.name);
      await page.getByLabel('Jednostka wagi').nth(i).selectOption(w.unit);
      await page.getByLabel('Działka d').nth(i).fill(w.d);
      if (w.u) await page.getByLabel('Niepewność u').nth(i).fill(w.u);
    }
    for (const [i, t] of (o.reelTypes ?? []).entries()) {
      await page.getByRole('button', { name: 'Dodaj typ rolki' }).click();
      await page.getByLabel('Nazwa typu').nth(i).fill(t.name);
      await page.getByLabel('Piasta mm').nth(i).fill(t.hub);
    }
    await page.getByRole('button', { name: 'Zapisz ustawienia spisu' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  }
}

/** Menu → Podsumowanie of the current counting session. */
export async function toSummary(page: Page) {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: /Podsumowanie/ }).click();
}

export async function closeSession(page: Page) {
  await page.getByRole('button', { name: 'Zamknij sesję' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zamknij sesję' }).click();
  await expect(page.getByText('Sesja zamknięta — tylko odczyt.')).toBeVisible();
}

/** Same session id as the counting URL. */
export const sessionId = (page: Page) => page.url().split('/').filter(Boolean).at(-1)!.replace(/^#?/, '');

const MODE = { a: 'Każdy skan = +1', b: 'Skan, potem ilość', c: 'Licznik +1 / −1 / +10' };

/** New round-1 session; SKN-11 check either skipped or done by scanning the test label with separators. */
export async function startSession(page: Page, o: { mode?: keyof typeof MODE; check?: 'skip' | 'scan'; person?: string; round?: 1 | 2 } = {}) {
  await page.getByTestId('person').fill(o.person ?? 'Tester');
  if (o.round) await page.getByRole('button', { name: o.round === 1 ? '1 — liczenie' : '2 — kontrola na ślepo' }).click();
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

/** EAN-13 bars, as in offline-camera.spec.ts. */
function ean13Bits(code: string) {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const R = L.map((p) => [...p].map((c) => (c === '0' ? '1' : '0')).join(''));
  const G = R.map((p) => [...p].reverse().join(''));
  const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const d = [...code].map(Number);
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (PAR[d[0]][i - 1] === 'L' ? L : G)[d[i]];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[d[i]];
  return bits + '101';
}

/** "Photo of a carton label": grey PNG with the label's EAN-13. */
export function labelPng(code: string) {
  const W = 600, H = 300, M = 4, bits = ean13Bits(code), x0 = (W - bits.length * M) / 2;
  const rows: Buffer[] = [];
  for (let y = 0; y < H; y++) {
    const row = Buffer.alloc(1 + W, 240);
    row[0] = 0;
    if (y > 60 && y < 240) for (let x = 0; x < bits.length * M; x++) if (bits[Math.floor(x / M)] === '1') row[1 + x0 + x] = 20;
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4), crc = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

