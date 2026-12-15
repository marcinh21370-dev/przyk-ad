import type { Entry } from '../types';
import { add, parseDecimal, q, toDecimal, unitLabel, pl } from './qty';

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

export function qtyText(e: Pick<Entry, 'qty' | 'unit' | 'u'>): string {
  const base = `${pl(e.qty)}`;
  const unit = unitLabel(e.unit);
  if (e.u === undefined) return `${base} ${unit}`;
  if (e.u === null) return `${base} ${unit} (szacunek; niepewność nieokreślona)`;
  return `${base} ± ${expandedU(e.u)} ${unit} (szacunek)`;
}

export interface SumRow {
  locationCode?: string;
  itemKey: string;
  owner: string;
  unit: string;
  qty: string;
  count: number;
  estimate: boolean;
  /** Combined standard uncertainty (independent components, stage 1); null = undetermined. */
  u?: number | null;
}

/** AK-18: one row per (location?, item, owner, unit) — units never mix. */
export function sumEntries(entries: Entry[], byLocation = false): SumRow[] {
  const rows = new Map<string, SumRow & { _q: ReturnType<typeof q>; _u2: number; _undet: boolean }>();
  for (const e of entries) {
    if (e.kind) continue;
    const key = [byLocation ? e.locationCode : '', e.itemKey, e.owner, e.unit].join('\u0000');
    let r = rows.get(key);
    if (!r) {
      r = { locationCode: byLocation ? e.locationCode : undefined, itemKey: e.itemKey, owner: e.owner, unit: e.unit, qty: '0', count: 0, estimate: false, _q: q(0n), _u2: 0, _undet: false };
      rows.set(key, r);
    }
    r._q = add(r._q, parseDecimal(e.qty));
    r.count++;
    if (isEstimate(e)) {
      r.estimate = true;
      if (e.u === null) r._undet = true;
      else r._u2 += (e.u as number) ** 2;
    }
  }
  return [...rows.values()].map(({ _q, _u2, _undet, ...r }) => ({
    ...r,
    qty: toDecimal(_q) ?? '0',
    u: r.estimate ? (_undet ? null : Math.sqrt(_u2)) : undefined,
  }));
}
