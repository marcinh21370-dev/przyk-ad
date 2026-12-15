import { describe, expect, it } from 'vitest';
import type { Entry } from '../../src/types';
import { effective, entryStatus, sumEntries, qtyText, expandedU } from '../../src/core/entries';

let n = 0;
const e = (over: Partial<Entry>): Entry => ({
  id: `e${++n}`, sessionId: 's', ts: new Date(2026, 11, 15, 10, 0, n).toISOString(), locationCode: 'L-1', itemKey: 'A', rawCode: 'A',
  owner: 'zakład', qty: '1', unit: 'szt', method: 'manual', inputs: {}, ...over,
});

describe('LCZ-4/5 effective entries', () => {
  it('correction replaces, void undoes, undoing a correction restores', () => {
    const a = e({ qty: '10' });
    const b = e({ qty: '12', corrects: a.id, reason: 'pomyłka' });
    expect(effective([a, b]).map((x) => x.qty)).toEqual(['12']);
    const v = e({ kind: 'void', corrects: b.id, qty: '0' });
    expect(effective([a, b, v]).map((x) => x.qty)).toEqual(['10']);
    expect(entryStatus([a, b, v]).get(b.id)).toBe('cofnięty');
  });
  it('recount supersedes old entries and marks', () => {
    const a = e({ qty: '5' }), m = e({ kind: 'loc_done', qty: '0' });
    const c = e({ qty: '7', supersedes: [a.id, m.id] });
    expect(effective([a, m, c]).map((x) => x.qty)).toEqual(['7']);
    expect(entryStatus([a, m, c]).get(a.id)).toBe('zastąpiony');
  });
});

describe('AK-18 sums', () => {
  it('one item at two owners → two rows; szt and kg never mix', () => {
    const rows = sumEntries([
      e({ qty: '3' }), e({ qty: '4' }), e({ qty: '5', owner: 'Klient X' }),
      e({ qty: '1.5', unit: 'kg' }), e({ kind: 'loc_done', qty: '0' }),
    ]);
    const key = (r: { owner: string; unit: string; qty: string }) => `${r.owner}/${r.unit}=${r.qty}`;
    expect(rows.map(key).sort()).toEqual(['Klient X/szt=5', 'zakład/kg=1.5', 'zakład/szt=7']);
  });
  it('per location', () => {
    const rows = sumEntries([e({ qty: '3' }), e({ qty: '4', locationCode: 'L-2' })], true);
    expect(rows.length).toBe(2);
  });
  it('estimates add in quadrature (stage 1: independent), undetermined u propagates', () => {
    const rows = sumEntries([e({ qty: '100', u: 3, method: 'xray_counter' }), e({ qty: '100', u: 4, method: 'xray_counter' })]);
    expect(rows[0]).toMatchObject({ qty: '200', estimate: true, u: 5 });
    const und = sumEntries([e({ qty: '10', u: null, method: 'machine_counter' }), e({ qty: '1' })]);
    expect(und[0]).toMatchObject({ qty: '11', u: null, estimate: true });
  });
});

describe('display of estimates (section 3)', () => {
  it('U = 2u rounded up, never shown as exact', () => {
    expect(expandedU(55.4)).toBe(111);
    expect(expandedU(1.5)).toBe(3);
    expect(qtyText({ qty: '2134', unit: 'szt', u: 55.4 })).toBe('2134 ± 111 szt. (szacunek)');
    expect(qtyText({ qty: '295', unit: 'szt' })).toBe('295 szt.');
    expect(qtyText({ qty: '7.5', unit: 'kg' })).toBe('7,5 kg');
    expect(qtyText({ qty: '40', unit: 'szt', u: null })).toMatch(/nieokreślona/);
  });
});
