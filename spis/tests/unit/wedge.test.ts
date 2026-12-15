import { describe, expect, it } from 'vitest';
import { Wedge, keyChar, type KeyEv, type WedgeScan } from '../../src/core/wedge';

function ev(key: string, t: number, mods: Partial<KeyEv> = {}) {
  const e = { key, timeStamp: t, ctrlKey: false, altKey: false, metaKey: false, target: null, prevented: false, preventDefault() { e.prevented = true; }, stopPropagation() {}, ...mods };
  return e;
}

function run(w: Wedge, text: string, gap: number, t0 = 1000) {
  let t = t0;
  const evs = [];
  for (const ch of text) {
    const e = ev(ch === '\n' ? 'Enter' : ch, t);
    w.key(e);
    evs.push(e);
    t += gap;
  }
  return evs;
}

describe('AK-8 hardware scanner timing (SKN-3)', () => {
  it('5 ms bursts + Enter → one scan, field restored', () => {
    const scans: WedgeScan[] = [];
    let restored = 0;
    const w = new Wedge({ prefix: '', maxGap: 50, minLen: 4 }, (s) => scans.push(s), () => ({ restore: () => restored++ }));
    const evs = run(w, '5901234123457\n', 5);
    expect(scans).toEqual([{ raw: '5901234123457', gaps: Array(12).fill(5) }]);
    expect(restored).toBe(1);
    expect(evs.at(-1)!.prevented).toBe(true); // Enter does not submit the form
  });
  it('150 ms typing → normal input', () => {
    const scans: WedgeScan[] = [];
    const w = new Wedge({ prefix: '', maxGap: 50, minLen: 4 }, (s) => scans.push(s));
    const evs = run(w, '12345\n', 150);
    expect(scans).toEqual([]);
    expect(evs.some((e) => e.prevented)).toBe(false);
  });
  it('fewer than minLen fast chars is not a scan', () => {
    const scans: WedgeScan[] = [];
    const w = new Wedge({ prefix: '', maxGap: 50, minLen: 4 }, (s) => scans.push(s));
    run(w, '12\n', 5);
    expect(scans).toEqual([]);
  });
  it('prefix mode swallows everything up to the suffix', () => {
    const scans: WedgeScan[] = [];
    const w = new Wedge({ prefix: '~', maxGap: 50, minLen: 4 }, (s) => scans.push(s));
    const evs = run(w, '~AB\n', 20);
    expect(scans.map((s) => s.raw)).toEqual(['AB']);
    expect(evs.every((e) => e.prevented)).toBe(true);
  });
  it('control characters arrive as Ctrl+] / Ctrl+^ / Ctrl+D', () => {
    expect(keyChar({ key: ']', ctrlKey: true, altKey: false, metaKey: false })).toBe('\x1d');
    expect(keyChar({ key: '^', ctrlKey: true, altKey: false, metaKey: false })).toBe('\x1e');
    expect(keyChar({ key: 'd', ctrlKey: true, altKey: false, metaKey: false })).toBe('\x04');
    expect(keyChar({ key: 'ą', ctrlKey: true, altKey: true, metaKey: false })).toBe('ą');
    expect(keyChar({ key: 'Shift', ctrlKey: false, altKey: false, metaKey: false })).toBeNull();
    const scans: WedgeScan[] = [];
    const w = new Wedge({ prefix: '', maxGap: 50, minLen: 4 }, (s) => scans.push(s));
    let t = 0;
    for (const k of ['1', '0', 'A', 'B']) w.key(ev(k, (t += 3)));
    const gs = ev(']', (t += 3), { ctrlKey: true });
    w.key(gs);
    for (const k of ['1', '7']) w.key(ev(k, (t += 3)));
    w.key(ev('Enter', (t += 3)));
    expect(scans[0].raw).toBe('10AB\x1d17');
    expect(gs.prevented).toBe(true);
  });
});
