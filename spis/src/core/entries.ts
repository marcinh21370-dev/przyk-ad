import type { Entry } from '../types';
import { add, fmt, parseDecimal, q, toDecimal, unitLabel } from './qty';

export type EntryStatus = 'obowiązuje' | 'skorygowany' | 'zastąpiony' | 'cofnięty';

/** LCZ-4/5: which entries are in force is derived on read from corrects/supersedes/kind. */
export function entryStatus(entries: Entry[]): Map<string, EntryStatus> {
  const corrected = new Set<string>(), superseded = new Set<string>(), voided = new Set<string>();
  for (const e of entries) {
    if (e.corrects && e.kind === 'void') voided.add(e.corrects);
    for (const s of e.supersedes ?? []) superseded.add(s);
  }
  // Undoing a correction restores what it corrected.
  for (const e of entries) if (e.corrects && e.kind !== 'void' && !voided.has(e.id)) corrected.add(e.corrects);
  const m = new Map<string, EntryStatus>();
  for (const e of entries) {
    m.set(e.id, superseded.has(e.id) ? 'zastąpiony' : voided.has(e.id) ? 'cofnięty' : corrected.has(e.id) ? 'skorygowany' : 'obowiązuje');
  }
  return m;
}

/** Entries in force (void markers excluded). */
export function effective(entries: Entry[]): Entry[] {
  const st = entryStatus(entries);
  return entries.filter((e) => e.kind !== 'void' && st.get(e.id) === 'obowiązuje');
}

export const isCount = (e: Entry) => !e.kind;
export const isEstimate = (e: Pick<Entry, 'u'>) => e.u !== undefined;

/** Expanded uncertainty U = 2u rounded up to a whole unit (section 3). */
export const expandedU = (u: number) => Math.ceil(2 * u - 1e-9);

/** Estimate notes (KAL-3/4), e.g. „U orientacyjna”, „niepewność zaniżona: …”. */
const noteOf = (e: { inputs?: Record<string, unknown> }) => e.inputs?.uNote as string | undefined;

/** Text shown for a quantity: an estimate is never shown as an exact number (section 5). */
export function estimateText(qty: string, unit: string, u: number | null | undefined, notes: string[] = []): string {
  const base = fmt(qty), un = unitLabel(unit);
  if (u === undefined) return `${base} ${un}`;
  if (u === null) return `${base} ${un} (szacunek; niepewność nieokreślona)`;
  return `${base} ± ${fmt(String(expandedU(u)))} ${un} (${['szacunek', ...notes].join('; ')})`;
}

export const qtyText = (e: Pick<Entry, 'qty' | 'unit' | 'u'> & { inputs?: Record<string, unknown> }) =>
  estimateText(e.qty, e.unit, e.u, noteOf(e) ? [noteOf(e)!] : []);

/** KAL-5 components of an estimate: independent part and parts shared with other entries of the same pattern/sample. */
export interface UC { ind: number; sh?: Record<string, number> }

export interface SumRow {
  locationCode?: string;
  itemKey: string;
  owner: string;
  unit: string;
  qty: string;
  count: number;
  estimate: boolean;
  /** KAL-5 combined standard uncertainty; null = undetermined. */
  u?: number | null;
  notes?: string[];
}

/**
 * AK-18: one row per (location?, item, owner, unit) — units never mix.
 * KAL-5: independent components add in quadrature, components shared through one pattern or sample add linearly.
 */
export function sumEntries(entries: Entry[], byLocation = false): SumRow[] {
  type Acc = SumRow & { _q: ReturnType<typeof q>; _i2: number; _sh: Map<string, number>; _undet: boolean; _notes: Set<string> };
  const rows = new Map<string, Acc>();
  for (const e of entries) {
    if (e.kind) continue;
    const key = [byLocation ? e.locationCode : '', e.itemKey, e.owner, e.unit].join('\u0000');
    let r = rows.get(key);
    if (!r) {
      r = { locationCode: byLocation ? e.locationCode : undefined, itemKey: e.itemKey, owner: e.owner, unit: e.unit, qty: '0', count: 0, estimate: false, _q: q(0n), _i2: 0, _sh: new Map(), _undet: false, _notes: new Set() };
      rows.set(key, r);
    }
    r._q = add(r._q, parseDecimal(e.qty));
    r.count++;
    if (isEstimate(e)) {
      r.estimate = true;
      if (e.u === null) r._undet = true;
      else {
        const uc = (e.inputs.uc as UC | undefined) ?? { ind: e.u as number };
        r._i2 += uc.ind ** 2;
        for (const [k, v] of Object.entries(uc.sh ?? {})) r._sh.set(k, (r._sh.get(k) ?? 0) + v);
      }
      if (noteOf(e)) r._notes.add(noteOf(e)!);
    }
  }
  return [...rows.values()].map(({ _q, _i2, _sh, _undet, _notes, ...r }) => ({
    ...r,
    qty: toDecimal(_q) ?? '0',
    u: r.estimate ? (_undet ? null : Math.sqrt(_i2 + [..._sh.values()].reduce((a, v) => a + v * v, 0))) : undefined,
    notes: _notes.size ? [..._notes] : undefined,
  }));
}

export const sumText = (r: SumRow) => estimateText(r.qty, r.unit, r.u, r.notes);
