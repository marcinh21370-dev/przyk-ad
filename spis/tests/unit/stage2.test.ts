import { describe, expect, it } from 'vitest';
import type { Entry, Session } from '../../src/types';
import { cvFromSamples, massU, toKg, weighCount } from '../../src/core/weigh';
import { reelCount, reelPattern } from '../../src/core/reel';
import { effective, estimateText, qtyText, sumEntries, sumText } from '../../src/core/entries';
import { draw, needsCheck } from '../../src/core/rng';
import { planMerge } from '../../src/core/merge';
import { buildReport } from '../../src/core/report';
import { fmt } from '../../src/core/qty';

const scale = (d: string, unit: 'kg' | 'g' = 'kg', u?: string) => ({ d, unit, u });

describe('AK-5 counting by weight (KAL-3)', () => {
  const net = massU(scale('0.002'));
  it('CV 1 % from the profile, both masses on d = 0.002 kg → 1000 ± 4', () => {
    const r = weighCount({ ns: 50, ms: toKg('0.600', 'kg'), us: massU(scale('0.002')).u, mnet: toKg('12.000', 'kg'), unet: net.u, cv: 0.01, cvK: 5, returned: true });
    expect(r.n).toBe(1000n);
    expect(r.u).toBeCloseTo(1.99, 2);
    expect(estimateText(String(r.n), 'szt', r.u, r.note ? [r.note] : [])).toBe('1000 ± 4 szt. (szacunek)');
  });
  it('sample on d = 0.0001 kg → 1000 ± 3', () => {
    const r = weighCount({ ns: 50, ms: toKg('0.600', 'kg'), us: massU(scale('0.0001')).u, mnet: toKg('12.000', 'kg'), unet: net.u, cv: 0.01, cvK: 5, returned: true });
    expect(r.u).toBeCloseTo(1.45, 2);
    expect(estimateText(String(r.n), 'szt', r.u)).toBe('1000 ± 3 szt. (szacunek)');
  });
  it('no profile: three samples of 50 → CV 7.07 %, pooled sample, u_s × √3 → 1000 ± 13 (U orientacyjna)', () => {
    const cv = cvFromSamples(50, [0.6, 0.606, 0.594]);
    expect(cv).toBeCloseTo(0.0707, 4);
    const r = weighCount({ ns: 150, ms: toKg('1.800', 'kg'), us: Math.sqrt(3) * massU(scale('0.002')).u, mnet: toKg('12.000', 'kg'), unet: net.u, cv, cvK: 3, returned: true });
    expect(r.n).toBe(1000n);
    expect(r.u).toBeCloseTo(6.24, 2);
    expect(estimateText(String(r.n), 'szt', r.u, [r.note!])).toBe('1000 ± 13 szt. (szacunek; U orientacyjna)');
  });
  it('masses in grams, sample left out is added, no CV → note', () => {
    const r = weighCount({ ns: 50, ms: toKg('600', 'g'), us: massU(scale('0.1', 'g')).u, mnet: toKg('11400', 'g'), unet: massU(scale('2', 'g')).u, cv: null, returned: false });
    expect(r.n).toBe(1000n); // 950 weighed + 50 in the sample
    expect(r.note).toBe('niepewność zaniżona: brak rozrzutu mas');
    expect(massU(scale('0.002')).res).toBe(true);
    expect(massU(scale('0.002', 'kg', '0.0005'))).toEqual({ u: 0.0005, res: false });
  });
  it('value before rounding is kept', () => {
    const r = weighCount({ ns: 50, ms: toKg('0.600', 'kg'), us: 0.0008, mnet: toKg('12.001', 'kg'), unet: 0.0008, cv: 0.01, returned: true });
    expect(r.nRaw).toBe('1000.083');
    expect(r.n).toBe(1000n);
  });
});

describe('AK-6 reel from the diameter (KAL-4) and KAL-5 sums', () => {
  const pt = reelPattern([{ id: 'p1', N: 5000, D: 170, hub: 60 }], 1)!;
  const one = reelCount(pt, 120, 60, 1);
  it('one calibration point → a ≈ 0.197628, N ≈ 2134, u ≈ 55.4', () => {
    expect(pt.a).toBeCloseTo(0.197628, 6);
    expect(one.n).toBe(2134);
    expect(one.u).toBeCloseTo(55.4, 1);
    expect(estimateText(String(one.n), 'szt', one.u, [one.note!])).toBe('2134 ± 111 szt. (szacunek; niepewność zaniżona: nieznany rozrzut między rolkami)');
    expect(one.almostEmpty).toBe(false);
    expect(reelCount(pt, 65, 60, 1).almostEmpty).toBe(true);
  });
  it('ten reels with the same pattern → 21 340 ± 648 (not ± 351)', () => {
    let i = 0;
    const es = Array.from({ length: 10 }, (): Entry => ({
      id: `r${++i}`, sessionId: 's', ts: `2026-12-15T10:00:${String(i).padStart(2, '0')}.000Z`, locationCode: `L-${i}`, itemKey: 'RC0603', rawCode: '', owner: 'zakład',
      qty: String(one.n), unit: 'szt', method: 'reel_calc', u: one.u, inputs: { uc: { ind: one.ind, sh: { [pt.key]: one.sh } }, uNote: one.note },
    }));
    const [row] = sumEntries(es);
    expect(row.qty).toBe('21340');
    expect(row.u).toBeCloseTo(323.7, 1);
    expect(sumText(row)).toBe('21 340 ± 648 szt. (szacunek; niepewność zaniżona: nieznany rozrzut między rolkami)');
    expect(qtyText(es[0])).toBe('2134 ± 111 szt. (szacunek; niepewność zaniżona: nieznany rozrzut między rolkami)');
  });
  it('three or more points: spread and pattern uncertainty from the data', () => {
    const p3 = reelPattern([{ id: 'a', N: 5000, D: 170, hub: 60 }, { id: 'b', N: 5100, D: 171, hub: 60 }, { id: 'c', N: 4950, D: 169, hub: 60 }], 1)!;
    expect(p3.rw).not.toBeNull();
    expect(p3.ra).toBeCloseTo(p3.rw! / Math.sqrt(3), 12);
    expect(reelCount(p3, 120, 60, 1).note).toBeUndefined();
  });
  it('Polish number display', () => {
    expect(fmt('2134')).toBe('2134');
    expect(fmt('21340')).toBe('21 340');
    expect(fmt('1234567.5')).toBe('1 234 567,5');
  });
});

describe('SKN-7 seeded draws', () => {
  it('reproducible and about 10 %', () => {
    expect(draw(12345, 7)).toBe(draw(12345, 7));
    const hits = Array.from({ length: 20000 }, (_, k) => needsCheck(987654321, k)).filter(Boolean).length;
    expect(hits / 20000).toBeGreaterThan(0.09);
    expect(hits / 20000).toBeLessThan(0.11);
  });
});

// ---- merge and report ----
const S = (id: string, round: 1 | 2, status: Session['status'] = 'closed', deviceId = 'dev-' + id): Session => ({
  id, inventoryId: 'inv', round, person: id, deviceId, deviceName: id, status, createdAt: '2026-12-15T08:00:00.000Z', seed: 1, mode: 'b',
  currentLocation: null, assignments: {}, localItems: {},
});
let t = 0;
const E = (sessionId: string, o: Partial<Entry>): Entry => ({
  id: `${sessionId}-${++t}`, sessionId, ts: new Date(Date.UTC(2026, 11, 15, 9, 0, t)).toISOString(), locationCode: 'L-1', itemKey: 'A', rawCode: 'A', owner: 'zakład',
  qty: '1', unit: 'szt', method: 'manual', inputs: {}, ...o,
});

describe('DAN-5 merge, AK-12, AK-19', () => {
  const s1 = S('s1', 1, 'open');
  const before = [E('s1', { qty: '5' }), E('s1', { qty: '3' }), E('s1', { kind: 'loc_done', qty: '0' })];
  const recount = E('s1', { qty: '4', supersedes: before.map((e) => e.id) });
  const after = [...before, recount, E('s1', { qty: '2' })];
  const empty = () => ({ sessions: new Map<string, Session>(), entryIds: new Set<string>(), profileIds: new Set<string>(), deviceId: 'me' });

  it('import is idempotent; re-import adds nothing', () => {
    const plan = planMerge(empty(), { sessions: [s1], entries: before, profile: [] });
    expect(plan.entries).toHaveLength(3);
    const again = planMerge({ ...empty(), sessions: new Map([[s1.id, s1]]), entryIds: new Set(before.map((e) => e.id)) }, { sessions: [s1], entries: before, profile: [] });
    expect(again.entries).toHaveLength(0);
    expect(again.known).toBe(3);
  });
  it('AK-19: export before and after the recount → the location comes only from the new count', () => {
    const p1 = planMerge(empty(), { sessions: [s1], entries: before, profile: [] });
    const p2 = planMerge({ ...empty(), sessions: new Map([[s1.id, s1]]), entryIds: new Set(p1.entries.map((e) => e.id)) }, { sessions: [{ ...s1, status: 'closed' }], entries: after, profile: [] });
    const merged = [...p1.entries, ...p2.entries];
    expect(effective(merged).filter((e) => !e.kind).map((e) => e.qty)).toEqual(['4', '2']);
    expect(p2.sessions[0].status).toBe('closed');
  });
  it('a session closed here is never changed', () => {
    const closed = { ...s1, status: 'closed' as const };
    const plan = planMerge({ ...empty(), sessions: new Map([[s1.id, closed]]) }, { sessions: [s1], entries: after, profile: [] });
    expect(plan.entries).toHaveLength(0);
    expect(plan.closedSkipped).toEqual(['s1']);
  });
});

describe('XR-1 difference report', () => {
  const r1 = S('r1', 1), r2 = S('r2', 2);
  it('AK-7: reel 2134 (u 55.4) vs X-ray 2190 → zgodne; 2300 → różnica', () => {
    const base = [E('r1', { locationCode: 'L-1', itemKey: 'RC', qty: '2134', method: 'reel_calc', u: 55.4 })];
    const ok = buildReport([r1, r2], [...base, E('r2', { locationCode: 'L-1', itemKey: 'RC', qty: '2190', method: 'xray_counter' })], new Map(), []);
    expect(ok.diffs[0]).toMatchObject({ verdict: 'zgodne', delta: '56' });
    expect(ok.diffs[0].limit).toBeCloseTo(110.8, 1);
    const bad = buildReport([r1, r2], [...base, E('r2', { locationCode: 'L-1', itemKey: 'RC', qty: '2300', method: 'xray_counter' })], new Map(), []);
    expect(bad.diffs[0].verdict).toBe('różnica');
    expect(bad.recount.map((r) => r.code)).toEqual(['L-1']);
  });
  it('exact methods: any difference; both label_full → niezweryfikowane; missing on one side counts as 0', () => {
    const rep = buildReport([r1, r2], [
      E('r1', { locationCode: 'L-1', itemKey: 'A', qty: '10' }), E('r2', { locationCode: 'L-1', itemKey: 'A', qty: '11' }),
      E('r1', { locationCode: 'L-1', itemKey: 'R', qty: '5000', method: 'label_full' }), E('r2', { locationCode: 'L-1', itemKey: 'R', qty: '5000', method: 'label_full' }),
      E('r1', { locationCode: 'L-1', itemKey: 'B', qty: '3' }),
      E('r1', { locationCode: 'L-9', itemKey: 'A', qty: '7' }), // not recounted: no comparison
    ], new Map(), []);
    const by = Object.fromEntries(rep.diffs.map((d) => [d.itemKey, d]));
    expect(by.A).toMatchObject({ verdict: 'różnica', delta: '1' });
    expect(by.R).toMatchObject({ verdict: 'zgodne', unverified: true });
    expect(by.B).toMatchObject({ verdict: 'różnica', delta: '-3' });
    expect(rep.diffs).toHaveLength(3);
  });
  it('AK-10: aliases resolve to one index, so rounds compare on the item', () => {
    const rep = buildReport([r1, r2], [
      E('r1', { itemKey: 'R-1', rawCode: '[)>…1PRC0603FR-0710KL…', qty: '5000', method: 'label_full' }),
      E('r2', { itemKey: 'R-1', rawCode: 'W-123456', qty: '5000', method: 'xray_counter' }),
    ], new Map(), []);
    expect(rep.diffs).toEqual([expect.objectContaining({ itemKey: 'R-1', verdict: 'zgodne', unverified: false })]);
  });
  it('ID conflicts, two sessions, undetermined u (locked), class A, uncounted, empty, unknown, anomalies, changed', () => {
    const r1b = S('r1b', 1);
    const fix = E('r1', { locationCode: 'L-3', itemKey: 'A', qty: '9' });
    const rep = buildReport([r1, r1b], [
      E('r1', { locationCode: 'L-1', itemKey: 'S', uniqueId: 'SN:1' }), E('r1b', { locationCode: 'L-2', itemKey: 'S', uniqueId: 'SN:1' }),
      E('r1', { locationCode: 'L-3', itemKey: 'M', qty: '40', method: 'machine_counter', u: null }),
      E('r1', { locationCode: 'L-3', itemKey: 'K', qty: '1000', method: 'weight', u: 2 }),
      fix, E('r1', { locationCode: 'L-3', itemKey: 'A', qty: '8', corrects: fix.id, reason: 'x' }),
      E('r1', { locationCode: 'L-4', kind: 'loc_empty', qty: '0', itemKey: '' }),
      E('r1', { locationCode: 'L-5', itemKey: 'X-1', inputs: { unknown: true } }),
      E('r1', { locationCode: 'L-6', itemKey: 'N', qty: '2' }), E('r1', { locationCode: 'L-6', itemKey: 'N', qty: '3' }), E('r1', { locationCode: 'L-7', itemKey: 'N', qty: '100' }),
      E('r1b', { locationCode: 'L-6', itemKey: 'N', qty: '2' }),
    ], new Map([['K', 'A'], ['N', 'B']]), ['L-1', 'L-2', 'L-3', 'L-4', 'L-5', 'L-6', 'L-7', 'L-8']);
    expect(rep.idConflicts).toHaveLength(1);
    expect(rep.twoSessions.map((x) => x.locationCode)).toEqual(['L-6']);
    expect(rep.undetermined.map((e) => e.itemKey)).toEqual(['M']);
    expect(rep.classA).toEqual([{ itemKey: 'K', reasons: ['szacunek', 'bez rundy 2'], locations: ['L-3'] }]);
    expect(rep.uncounted).toEqual(['L-8']);
    expect(rep.empty).toEqual(['L-4']);
    expect(rep.unknown.map((e) => e.itemKey)).toEqual(['X-1']);
    expect(rep.anomalies.map((a) => [a.entry.qty, a.median])).toEqual([['100', '2.5']]);
    expect(rep.changed.map((c) => c.status)).toEqual(['skorygowany']);
    expect(rep.estimates[0]).toMatchObject({ itemKey: 'M', U: null });
    const l3 = rep.recount.find((r) => r.code === 'L-3')!;
    expect(l3.locked).toBe(true);
    expect(rep.recount.map((r) => r.code)).toEqual(['L-1', 'L-2', 'L-3', 'L-4', 'L-5', 'L-6', 'L-7', 'L-8']);
  });
});
