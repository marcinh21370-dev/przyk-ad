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

test('kod tekstowy wklejony do połowy nie psuje dołączania', () => {
  const [one] = toChunks('{"a":"Śruba M6 — 1234567890"}');
  const add = collector();
  expect(add(one.slice(0, one.length - 4))).toBeNull();
  expect(add(one)!.text).toBe('{"a":"Śruba M6 — 1234567890"}');
});
