import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { dbEntries, newInventory, scan, startSession } from './helpers';

test('AK-11: 100 wpisów, zabicie procesu przeglądarki w losowym momencie → każdy potwierdzony wpis jest w bazie', async ({}, info) => {
  const dir = mkdtempSync(join(tmpdir(), 'spis-ak11-'));
  const baseURL = info.project.use.baseURL;
  let ctx = await chromium.launchPersistentContext(dir, { baseURL });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  const confirmed: string[] = [];
  const killAt = 10 + Math.floor(Math.random() * 80);
  const kill = () => execFileSync('pkill', ['-KILL', '-f', '--', `--user-data-dir=${dir}`]);
  // Called by the app right after a write transaction committed (the moment the user gets the signal).
  // The kill lands a random 0–30 ms after confirmation number `killAt`, while further scans are still being typed and written.
  await page.exposeBinding('__onConfirmed', (_src, id: string) => {
    if (confirmed.push(id) === killAt) setTimeout(kill, Math.random() * 30);
  });
  await newInventory(page);
  await startSession(page, { mode: 'a' });
  await scan(page, 'L-A01-01');

  const closed = new Promise((r) => ctx.once('close', r));
  const typing = (async () => {
    for (let i = 0; i < 100; i++) await scan(page, '5901234123457', 1);
  })().catch(() => undefined); // the browser may die mid-typing
  await expect.poll(() => confirmed.length, { timeout: 60_000 }).toBeGreaterThanOrEqual(killAt);
  await closed;
  await typing;
  const before = confirmed.length;

  ctx = await chromium.launchPersistentContext(dir, { baseURL });
  const again = ctx.pages()[0] ?? (await ctx.newPage());
  await again.goto('./');
  const ids = new Set((await dbEntries(again)).filter((e) => !e.kind).map((e) => e.id));
  const missing = confirmed.filter((id) => !ids.has(id));
  console.info(`AK-11: proces zabity po ${before} potwierdzeniach (losowo: ${killAt}); w bazie ${ids.size} wpisów; brakujących potwierdzonych: ${missing.length}`);
  expect(missing).toEqual([]);
  expect(ids.size).toBeGreaterThanOrEqual(before);
  await ctx.close();
  rmSync(dir, { recursive: true, force: true });
});
