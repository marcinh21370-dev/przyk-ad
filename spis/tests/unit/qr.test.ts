import { expect, test } from 'vitest';
import { collector, toChunks } from '../../src/data/qr';

test('kod QR: pakiet dzielony na części, składany w dowolnej kolejności', () => {
  const text = JSON.stringify({ items: Array.from({ length: 400 }, (_, i) => ({ key: `X-${i}`, name: `Śruba ${Math.random()}` })) });
  const parts = toChunks(text);
  expect(parts.length).toBeGreaterThan(1);
  const add = collector();
  expect(add('5901234123457')).toBeNull();
  let r;
  for (const p of [...parts].reverse().concat(parts[0])) r = add(p);
  expect(r!.text).toBe(text);
});
