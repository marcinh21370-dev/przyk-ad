import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { newInventory, startSession } from './helpers';

// A static host whose sw.js can change between visits (a new app version being deployed).
const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let version = '';
let swFetches = 0;
const server = createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  try {
    let body: Buffer | string = await readFile(join(DIST, normalize(path)));
    if (path === '/sw.js') {
      swFetches++;
      body = `${body}\n${version}`;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
const PORT = 4179;
test.use({ baseURL: `http://localhost:${PORT}/` });
test.beforeAll(() => new Promise<void>((r) => server.listen(PORT, r)));
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

const reg = `navigator.serviceWorker.getRegistration().then((r) => ({ waiting: !!r?.waiting, installing: !!r?.installing, active: !!r?.active }))`;

test('DAN-8: nowa wersja nie instaluje się przy otwartej sesji; po zamknięciu sesji wchodzi dopiero po potwierdzeniu', async ({ page }) => {
  await page.goto(`http://localhost:${PORT}/`);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload(); // controlled by version 1

  await newInventory(page);
  await startSession(page); // the session is open
  const url = page.url();

  version = '// v2';
  const fetched = swFetches;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => undefined));
  await expect.poll(() => swFetches).toBeGreaterThan(fetched);
  await expect.poll(() => page.evaluate(reg)).toEqual({ waiting: false, installing: false, active: true }); // install refused

  // Close the session (LCZ-7) → the app looks for the update again → it waits for confirmation.
  await page.goto(url.replace('#/count/', '#/summary/'));
  await page.getByRole('button', { name: 'Zamknij sesję' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zamknij sesję' }).click();
  await expect(page.getByText('Sesja zamknięta — tylko odczyt.')).toBeVisible();
  await expect.poll(() => page.evaluate(reg)).toMatchObject({ waiting: true });
  await page.goto(`http://localhost:${PORT}/#/`);
  const banner = page.getByRole('button', { name: 'Zainstaluj i uruchom ponownie' });
  await expect(banner).toBeVisible();
  await banner.click();
  await page.waitForLoadState('load');
  await expect.poll(() => page.evaluate(reg)).toEqual({ waiting: false, installing: false, active: true });
  await expect(page.getByRole('button', { name: 'Zainstaluj i uruchom ponownie' })).toHaveCount(0);
});
