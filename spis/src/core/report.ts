import type { Entry, Session } from '../types';
import { entryStatus, expandedU, isEstimate, sumEntries, type EntryStatus, type SumRow } from './entries';
import { add, cmp, mul, parseDecimal, q, sub, toDecimal, toNum, type Q } from './qty';

export type Verdict = 'zgodne' | 'różnica' | 'nieokreślona';

export interface DiffRow {
  locationCode: string; itemKey: string; owner: string; unit: string;
  r1?: SumRow; r2?: SumRow; delta: string;
  /** 2·√(u₁² + u₂²) for estimates; null for exact methods (any difference counts) or undetermined u. */
  limit: number | null;
  verdict: Verdict;
  /** Agreement that comes from shared data (both label_full or the same pattern/sample record). */
  unverified: boolean;
}

export interface Report {
  idConflicts: { round: number; itemKey: string; uniqueId: string; entries: Entry[] }[];
  twoSessions: { round: number; locationCode: string; sessionIds: string[] }[];
  diffs: DiffRow[];
  estimates: (SumRow & { U: number | null; estQty: string; share: number })[];
  undetermined: Entry[];
  classA: { itemKey: string; reasons: string[]; locations: string[] }[];
  uncounted: string[];
  empty: string[];
  unknown: Entry[];
  anomalies: { entry: Entry; median: string }[];
  changed: { entry: Entry; status: EntryStatus }[];
  recount: { code: string; locked: boolean; reasons: string[] }[];
}

const k4 = (e: { locationCode?: string; itemKey: string; owner: string; unit: string }) => [e.locationCode ?? '', e.itemKey, e.owner, e.unit].join('\u0000');
const profileIds = (es: Entry[]) => new Set(es.flatMap((e) => (e.inputs.profileIds as string[] | undefined) ?? []));

function median(xs: Q[]): Q {
  const s = [...xs].sort(cmp), m = s.length >> 1;
  return s.length % 2 ? s[m] : mul(add(s[m - 1], s[m]), q(1n, 2n));
}

/** XR-1: difference report over the merged sessions of one inventory. `listed`: locations from POZ-4. */
export function buildReport(sessions: Session[], entries: Entry[], abc: Map<string, string>, listed: string[]): Report {
  const round = new Map(sessions.map((s) => [s.id, s.round]));
  const st = entryStatus(entries);
  const live = entries.filter((e) => e.kind !== 'void' && st.get(e.id) === 'obowiązuje' && round.has(e.sessionId));
  const inRound = (r: number) => live.filter((e) => round.get(e.sessionId) === r);
  const counts = (r?: number) => (r ? inRound(r) : live).filter((e) => !e.kind);
  const rep: Report = { idConflicts: [], twoSessions: [], diffs: [], estimates: [], undetermined: [], classA: [], uncounted: [], empty: [], unknown: [], anomalies: [], changed: [], recount: [] };
  const recount = new Map<string, { locked: boolean; reasons: Set<string> }>();
  const flag = (code: string, reason: string, locked = false) => {
    const r = recount.get(code) ?? { locked: false, reasons: new Set<string>() };
    r.reasons.add(reason);
    r.locked ||= locked;
    recount.set(code, r);
  };

  for (const r of [1, 2]) {
    // (a) one unique ID counted twice in a round (same or another location)
    const byId = new Map<string, Entry[]>();
    for (const e of counts(r)) if (e.uniqueId) byId.set(`${e.itemKey}\u0000${e.uniqueId}`, [...(byId.get(`${e.itemKey}\u0000${e.uniqueId}`) ?? []), e]);
    for (const es of byId.values()) {
      if (es.length < 2) continue;
      rep.idConflicts.push({ round: r, itemKey: es[0].itemKey, uniqueId: es[0].uniqueId!, entries: es });
      es.forEach((e) => flag(e.locationCode, 'konflikt unikalnego ID'));
    }
    // (b) one location counted in a round by two sessions
    const bySession = new Map<string, Set<string>>();
    for (const e of inRound(r)) bySession.set(e.locationCode, (bySession.get(e.locationCode) ?? new Set()).add(e.sessionId));
    for (const [code, ids] of bySession) {
      if (ids.size < 2) continue;
      rep.twoSessions.push({ round: r, locationCode: code, sessionIds: [...ids] });
      flag(code, 'dwie sesje w jednej rundzie');
    }
  }

  // (c) round 1 vs round 2 per (location, item, owner) in the locations counted in round 2
  const loc2 = new Set(inRound(2).map((e) => e.locationCode));
  const c1 = counts(1).filter((e) => loc2.has(e.locationCode)), c2 = counts(2);
  const rows1 = new Map(sumEntries(c1, true).map((x) => [k4(x), x])), rows2 = new Map(sumEntries(c2, true).map((x) => [k4(x), x]));
  for (const key of new Set([...rows1.keys(), ...rows2.keys()])) {
    const r1 = rows1.get(key), r2 = rows2.get(key), any = (r1 ?? r2)!;
    const d = sub(parseDecimal(r2?.qty ?? '0'), parseDecimal(r1?.qty ?? '0'));
    let verdict: Verdict, limit: number | null = null;
    if (r1?.u === null || r2?.u === null) verdict = 'nieokreślona';
    else if (!r1?.estimate && !r2?.estimate) verdict = d.n === 0n ? 'zgodne' : 'różnica';
    else {
      limit = 2 * Math.hypot(r1?.u ?? 0, r2?.u ?? 0);
      verdict = Math.abs(toNum(d)) <= limit ? 'zgodne' : 'różnica';
    }
    let unverified = false;
    if (verdict === 'zgodne') {
      const e1 = c1.filter((e) => k4(e) === key), e2 = c2.filter((e) => k4(e) === key);
      const both = e1.length > 0 && e2.length > 0 && [...e1, ...e2].every((e) => e.method === 'label_full');
      const p1 = profileIds(e1);
      unverified = both || [...profileIds(e2)].some((id) => p1.has(id));
    }
    rep.diffs.push({ locationCode: any.locationCode!, itemKey: any.itemKey, owner: any.owner, unit: any.unit, r1, r2, delta: toDecimal(d)!, limit, verdict, unverified });
    if (verdict !== 'zgodne') flag(any.locationCode!, verdict === 'różnica' ? 'różnica runda 1 / runda 2' : 'u nieokreślona');
  }
  rep.diffs.sort((a, b) => a.locationCode.localeCompare(b.locationCode) || a.itemKey.localeCompare(b.itemKey));

  // (e) estimates of round 1 by U, with their share in the quantity
  const estPart = new Map(sumEntries(counts(1).filter(isEstimate)).map((x) => [k4(x), x.qty]));
  rep.estimates = sumEntries(counts(1)).filter((x) => x.estimate).map((x) => {
    const estQty = estPart.get(k4(x)) ?? '0', total = toNum(parseDecimal(x.qty));
    return { ...x, U: x.u == null ? null : expandedU(x.u), estQty, share: total ? toNum(parseDecimal(estQty)) / total : 1 };
  }).sort((a, b) => (b.U ?? Infinity) - (a.U ?? Infinity));

  // (f) undetermined u: always on the recount list
  rep.undetermined = counts().filter((e) => e.u === null);
  rep.undetermined.forEach((e) => flag(e.locationCode, 'u nieokreślona', true));

  // (g) class A items with an estimate or without round 2
  const r2items = new Set(counts(2).map((e) => e.itemKey));
  for (const [key, cls] of abc) {
    if (cls !== 'A') continue;
    const es = counts(1).filter((e) => e.itemKey === key);
    if (!es.length) continue;
    const reasons = [...(es.some(isEstimate) ? ['szacunek'] : []), ...(r2items.has(key) ? [] : ['bez rundy 2'])];
    if (!reasons.length) continue;
    const locations = [...new Set(es.map((e) => e.locationCode))];
    rep.classA.push({ itemKey: key, reasons, locations });
    locations.forEach((l) => flag(l, 'klasa A'));
  }

  // (h) locations of the list not counted in round 1, and those closed as empty
  const seen1 = new Set(inRound(1).map((e) => e.locationCode));
  rep.uncounted = listed.filter((c) => !seen1.has(c));
  rep.uncounted.forEach((c) => flag(c, 'niepoliczona'));
  rep.empty = [...new Set(inRound(1).filter((e) => e.kind === 'loc_empty').map((e) => e.locationCode))];
  rep.empty.forEach((c) => flag(c, 'zakończona jako pusta'));

  // (i) unknown codes, (j) anomalies: more than 10 × the median entry of the item
  rep.unknown = counts().filter((e) => e.inputs.unknown);
  rep.unknown.forEach((e) => flag(e.locationCode, 'kod nieznany'));
  const byItem = new Map<string, Entry[]>();
  for (const e of counts()) byItem.set(e.itemKey, [...(byItem.get(e.itemKey) ?? []), e]);
  for (const es of byItem.values()) {
    const med = median(es.map((e) => parseDecimal(e.qty)));
    for (const e of es) {
      if (cmp(parseDecimal(e.qty), mul(med, q(10n))) <= 0) continue;
      rep.anomalies.push({ entry: e, median: toDecimal(med) ?? String(toNum(med)) });
      flag(e.locationCode, 'anomalia ilości');
    }
  }

  // (k) corrected, superseded and undone entries
  rep.changed = entries.filter((e) => !e.kind && round.has(e.sessionId) && st.get(e.id) !== 'obowiązuje').map((e) => ({ entry: e, status: st.get(e.id)! }));

  rep.recount = [...recount].map(([code, r]) => ({ code, locked: r.locked, reasons: [...r.reasons] })).sort((a, b) => a.code.localeCompare(b.code));
  return rep;
}
