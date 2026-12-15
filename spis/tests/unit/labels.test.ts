import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classify, describeParsed } from '../../src/core/scan';

// AK-16: every read parses or lands on the list of unrecognized reads.
const lines = readFileSync(new URL('../fixtures/labels.txt', import.meta.url), 'utf8')
  .split(/\r?\n/)
  .filter((l) => l.trim() && !l.startsWith('#'));

describe('AK-16 label reads', () => {
  const unrecognized: string[] = [];
  for (const line of lines) {
    const [raw, expected] = line.split(' ⇒ ');
    it(raw, () => {
      const s = classify(raw, 'wedge', { separatorsOk: true });
      const summary = describeParsed(s.parsed);
      if (s.parsed.kind === 'error') unrecognized.push(`${raw} — ${s.parsed.message}`);
      if (expected !== undefined) expect(summary).toBe(expected.trim());
    });
  }
  it('lists unrecognized reads', () => {
    console.info(`Nierozpoznane (${unrecognized.length}):\n${unrecognized.join('\n')}`);
    // The two deliberately broken synthetic reads; reads exported from the pilot (SKN-11) may add more.
    expect(unrecognized.length).toBeGreaterThanOrEqual(2);
  });
});
