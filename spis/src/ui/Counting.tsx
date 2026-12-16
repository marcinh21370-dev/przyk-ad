import Dexie from 'dexie';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { CartonPattern, Rack, Tare, Condition, Entry, Inventory, Item, Location, Method, Photo, ProfileRecord, Session } from '../types';
import { lookupKey } from '../core/gtin';
import { closedLocations, commit, db, rackOf, findCounted, inForce, locationRecords, lookup, nowIso, sessionRange, uuid } from '../db';
import { classify, labelFromDi, labelOf, type Label, type Scan } from '../core/scan';
import { itemInfo as loadItem, labelQtyBase, resolveItem, uniqueIdOf, type ItemInfo } from '../data/items';
import { add, checkQty, div, fmt, isCountable, isExpression, parseDecimal, pl, q, sub, toDecimal, unitLabel, type Q } from '../core/qty';
import { effective, estimateText, qtyText, sumEntries, sumText } from '../core/entries';
import { cvFromSamples, masaRCheck, massU, toKg, weighCount, type WeighResult } from '../core/weigh';
import { reelCount, reelPattern } from '../core/reel';
import { needsCheck } from '../core/rng';
import { exportJson, localTime, markBackup, share } from '../data/io';
import { feedback, type Fb } from './feedback';
import { applyKey, ask, cleanExpr, confirm, dialogOpen, go, Keypad, prettyExpr, useApp, useScan, type RawScan } from './common';
import { Camera } from './Camera';
import { patternFor, patternInText } from '../core/labelText';
import { ocrText, upright } from '../ocr';
import { addTare } from './Database';
import { detailsPerSet, PartsList, patternMassG } from './Patterns';
import { ScannerCheck } from './ScannerCheck';
import { PhotoCount, type PhotoResult } from './PhotoCount';

type Step = 'wait' | 'resolve' | 'asset' | 'seal' | 'label' | 'method' | 'qty' | 'counter' | 'add' | 'machine' | 'weight' | 'pweight' | 'diameter' | 'photo';
/** qty, u, D, pal/kpp/spk/luz (KAL-2), ns, m1…mk, mnet (KAL-3). */
type Field = string;

/** KAL-3 form: a sample from the profile (`reuse`) or a new one of `samples` weighings. */
interface WeighState { reuse: string | null; samples: number; sampleScale: string; netScale: string; returned: boolean; known: ProfileRecord[]; cv?: ProfileRecord }

interface Pending {
  scan: Scan; raws: string[]; label: Label; di?: Record<string, string>;
  item?: ItemInfo; choose?: string[]; unknownCode?: string; factor: string;
  step: Step; vals: Partial<Record<Field, string>>; field: Field; pack?: boolean;
  counter: number; uUndet?: boolean; reelTypeId?: string; condition?: Condition;
  uniqueId?: string; corrects?: string; reason?: string; localName?: string; localUnit?: string;
  /** Explicit answers (seal, method, counter); typed values count via `init`. */
  dirty: boolean; init?: Partial<Record<Field, string>>;
  /** SKN-7: number of the seeded draw that asked for confirmation by another method (round 2). */
  skn7?: number;
  w?: WeighState;
  /** KAL-4 calibration points usable by this session (LCZ-3). */
  reelPts?: ProfileRecord[];
  /** Carton pattern for the scanned code (label photo, pieces per carton, piece mass, tara); `pwScale` for its weighing. */
  pattern?: CartonPattern; pwScale?: string;
  /** Where the weighed tara comes from: '' the pattern, a tare id from the list, 'manual' typed. */
  taraSrc?: string;
}

const isDirty = (p: Pending | null) =>
  !!p && (p.dirty || (Object.keys(p.vals) as Field[]).some((k) => (p.vals[k] ?? '') !== (p.init?.[k] ?? '')));

type Loc = Location & { unlisted?: boolean };

interface St {
  session: Session; inv: Inventory; loc: Loc | null; pending: Pending | null;
  msg: { kind: Fb | 'info'; text: string } | null;
  recent: Entry[]; total: number; closed: Map<string, 'loc_done' | 'loc_empty'>;
  locCounts: number; locRecords: number; lastTs: string | null; camera: boolean;
  /** Counts in force in the current location, shown so the location can be checked at a glance. */
  locEntries: Entry[];
  /** Racks from the database that have labels (read only here). */
  racks: Rack[];
  tares: Tare[];
  names: Map<string, string>; asking: boolean;
}

const UNITS = ['szt', 'kg', 'g', 'm', 'l', 'kpl', 'opak'];
const CONDITIONS: [Condition, string][] = [['sprawny', 'Sprawny'], ['uszkodzony', 'Uszkodzony'], ['do_likwidacji', 'Do likwidacji']];
const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));
const packExpr = (v: Partial<Record<Field, string>>) => {
  const prod = [v.pal, v.kpp, v.spk].filter((x) => x && x !== '0');
  const parts = [prod.join('*'), v.luz && v.luz !== '0' ? v.luz : ''].filter(Boolean);
  return parts.join('+');
};

export async function findLocation(inv: Inventory, text: string): Promise<Loc | null> {
  const code = text.trim().toUpperCase();
  if (!code) return null;
  const L = await db.locations.get([inv.id, code]);
  if (L) return L;
  const pre = inv.config.locationPrefix.trim().toUpperCase();
  if (pre && code.startsWith(pre) && code.length > pre.length) return { inventoryId: inv.id, code, name: '', type: '', owner: '', unlisted: inv.locationCount > 0 };
  return null;
}

/** A rack from the database used as the location. */
const rackLocation = (inv: Inventory, r: Rack): Loc => ({ inventoryId: inv.id, code: r.name.toUpperCase(), name: 'regał z bazy danych', type: 'regał', owner: '' });

/** A location typed by hand (a rack marked with words, no label): accepted as it is, marked as off the list. */
const typedLocation = (inv: Inventory, text: string): Loc => ({ inventoryId: inv.id, code: text.trim().toUpperCase(), name: '', type: '', owner: '', unlisted: true });

/** `view`: photo = XR-4 (every item to a photo count). */
export function Counting({ sessionId, view }: { sessionId: string; view?: string }) {
  const app = useApp();
  const appRef = useRef(app);
  appRef.current = app;
  const S = useRef<St | null>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const say = (kind: Fb | 'info', text: string) => {
    if (S.current) S.current.msg = { kind, text };
    if (kind !== 'info') feedback(kind);
  };
  /** Every scan and action runs in order: no interleaving of async lookups and writes. */
  const run = useCallback((fn: () => unknown) => {
    queue.current = queue.current
      .then(fn)
      .catch((e: unknown) => say('error', e instanceof Error ? e.message : String(e)))
      .finally(bump);
  }, []);
  const st = () => S.current!;

  // ---------- data ----------
  async function nameOf(key: string) {
    const s = st();
    return (await db.items.get([s.inv.id, key]))?.name ?? s.session.localItems[key]?.name ?? '';
  }
  async function refresh() {
    const s = st(), sid = s.session.id;
    s.total = await db.entries.where('sessionId').equals(sid).count();
    s.recent = await sessionRange(sid).reverse().limit(6).toArray();
    s.closed = await closedLocations(sid);
    const recs = s.loc ? effective(await locationRecords(sid, s.loc.code)) : [];
    s.locEntries = recs.filter((e) => !e.kind);
    s.locCounts = s.locEntries.length;
    for (const e of s.locEntries) if (!s.names.has(e.itemKey)) s.names.set(e.itemKey, await nameOf(e.itemKey));
    s.locRecords = recs.length;
    s.lastTs = s.recent[0]?.ts ?? null;
    for (const e of s.recent) if (e.itemKey && !s.names.has(e.itemKey)) s.names.set(e.itemKey, await nameOf(e.itemKey));
  }
  const itemInfo = (key: string) => loadItem(st().inv, key, st().loc?.owner);
  /**
   * Profile records this session may use: round 1 — the inventory's round-1 history; round 2 — only its own
   * (LCZ-3, AK-20). Records whose source entry was undone or replaced are left out.
   */
  async function usableProfile(itemKey: string, kinds: ProfileRecord['kind'][], mpn?: string) {
    const s = st();
    const recs = await db.profile.where('inventoryId').equals(s.inv.id).filter((r) =>
      kinds.includes(r.kind) && (s.session.round === 2 ? r.sessionId === s.session.id : r.round === 1)
      && (r.kind === 'reel_point' && mpn && r.mpn ? r.mpn === mpn : r.itemKey === itemKey)).toArray();
    const ok: ProfileRecord[] = [];
    for (const r of recs) {
      const src = r.sourceEntryId ? await db.entries.get(r.sourceEntryId) : undefined;
      if (!src || (await inForce(src))) ok.push(r);
    }
    return ok.sort((a, b) => a.ts.localeCompare(b.ts));
  }

  // ---------- load + session start ----------
  useEffect(() => {
    run(async () => {
      const session = await db.sessions.get(sessionId);
      if (!session) return go('#/');
      // Closed, or imported from another device (DAN-5): read only.
      if (session.status !== 'open' || session.deviceId !== appRef.current.settings.deviceId) return go(`#/summary/${sessionId}`);
      const inv = (await db.inventories.get(session.inventoryId))!;
      const racks = (await db.racks.toArray()).filter((r) => r.codes.length).sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));
      const rackLoc = racks.find((r) => r.name.toUpperCase() === session.currentLocation);
      const loc = session.currentLocation ? (await findLocation(inv, session.currentLocation)) ?? (rackLoc ? rackLocation(inv, rackLoc) : typedLocation(inv, session.currentLocation)) : null;
      S.current = { session, inv, loc, pending: null, msg: null, recent: [], total: 0, closed: new Map(), locCounts: 0, locRecords: 0, locEntries: [], racks, tares: (await db.tares.toArray()).sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true })), lastTs: null, camera: false, names: new Map(), asking: false };
      await refresh();
      bump();
      if (!session.scannerCheck) await scannerCheck(); // SKN-11 at session start
    });
  }, [sessionId, run]);

  async function scannerCheck() {
    const s = st();
    const a = await ask({ title: 'Test skanera', render: (done) => <ScannerCheck done={done} />, buttons: [{ id: 'skip', label: 'Pomiń (tylko kamera / później)' }] });
    const scannerCheck = { ts: nowIso(), result: a.id === 'ok' ? a.value ?? 'ok' : 'pominięty' };
    await db.sessions.update(s.session.id, { scannerCheck });
    s.session.scannerCheck = scannerCheck;
    say('info', a.id === 'ok' ? 'Skaner sprawdzony. Zeskanuj lokalizację.' : 'Zeskanuj lokalizację.');
  }

  // ---------- scanning ----------
  useScan((rs) => run(() => onScan(rs)));

  async function onScan(rs: RawScan) {
    const s = S.current;
    if (!s || s.session.status !== 'open') return;
    // Label folder: a part code (P_…) or a label name (OP-933-D) stands for the label's own code, unless the master file knows it.
    if (!(await lookup(s.inv.id, rs.raw)).length) {
      const pt = patternFor(rs.raw, await db.patterns.toArray());
      if (pt && pt.code !== lookupKey(rs.raw)) rs = { ...rs, raw: pt.code };
    }
    const a = appRef.current.settings;
    const scan = classify(rs.raw, rs.source, { replacement: a.replacement, separatorsOk: a.sepStatus === 'ok' }, rs.format);
    const p = s.pending;
    if (scan.parsed.kind === 'text' || scan.parsed.kind === 'di') {
      const L = await findLocation(s.inv, scan.data);
      if (L) return onLocation(L);
    }
    if (scan.parsed.kind === 'error') {
      // D2: a code in the master file is valid even if it looks like a GTIN with a wrong check digit
      if (scan.parsed.reason === 'check' && (await lookup(s.inv.id, scan.data)).length) scan.parsed = { kind: 'text', text: scan.data };
      else return say('error', scan.parsed.message);
    }
    // D7: the full code in the master file wins over a DI interpretation
    if (scan.parsed.kind === 'di' && (await lookup(s.inv.id, scan.data)).length) scan.parsed = { kind: 'text', text: scan.data };
    // Racks database: an item assigned to another rack is not counted here; the message names its rack.
    const rack = await rackOf(labelOf(scan.parsed).codes);
    if (!s.loc) return say('error', rack ? `Najpierw lokalizacja — to jest z regału „${rack.name}”` : 'Najpierw lokalizacja');
    if (rack && rack.name.toUpperCase() !== s.loc.code) return say('error', `To jest z regału „${rack.name}”. Ustaw ${rack.name} i zeskanuj ponownie.`);
    if (scan.parsed.kind === 'di') return onDiField(scan, scan.parsed);
    if (isDirty(p)) return say('error', 'Zapisz albo anuluj bieżący wpis');
    await start(scan, labelOf(scan.parsed));
  }


  /** SKN-6: separate 1D codes (1P…, Q…, 1T…) build one entry. */
  async function onDiField(scan: Scan, f: { di: string; value: string }) {
    const s = st();
    const p = s.pending;
    const conflict = p?.di && f.di in p.di && p.di[f.di] !== f.value;
    if (!p?.di || conflict) {
      if (isDirty(p)) return say('error', 'Zapisz albo anuluj bieżący wpis');
      return start(scan, labelFromDi({ [f.di]: f.value }), { [f.di]: f.value });
    }
    p.di = { ...p.di, [f.di]: f.value };
    p.raws.push(scan.raw);
    const label = labelFromDi(p.di);
    const codesChanged = label.codes.join('|') !== p.label.codes.join('|');
    p.label = label;
    const before = s.msg;
    if (codesChanged || !p.item) await resolveAndDecide(p);
    else if (!isDirty(p)) await decide(p); // e.g. Q arrived: ask about the seal; 1T arrived: SKN-8 can apply
    if (s.pending === p && s.msg === before) say('info', `Dodano pole ${f.di} z kolejnego kodu`);
  }

  async function start(scan: Scan, label: Label, di?: Record<string, string>) {
    const p: Pending = { scan, raws: [scan.raw], label, di, factor: '1', step: 'wait', vals: {}, field: 'qty', counter: 0, dirty: false };
    // The label folder counts only through the racks: a label not assigned to any rack is not used here.
    if (label.codes.length && (await rackOf([label.codes[0]]))) p.pattern = await db.patterns.where('code').equals(lookupKey(label.codes[0])).first();
    st().pending = p;
    await resolveAndDecide(p);
  }

  async function resolveAndDecide(p: Pending) {
    const s = st();
    p.item = p.choose = p.unknownCode = undefined;
    if (!p.label.codes.length) {
      p.step = 'wait';
      return say('info', p.label.qty ? 'Zeskanuj kod części (1P lub P) z tej samej etykiety' : 'Brak kodu pozycji na etykiecie');
    }
    const res = await resolveItem(s.inv, s.session, p.label.codes, s.loc?.owner);
    if (res.kind === 'many') {
      p.choose = res.options;
      p.step = 'resolve';
      return say('warn', 'Kod pasuje do kilku indeksów — wybierz właściwy');
    }
    if (res.kind === 'unknown') {
      p.unknownCode = res.code;
      p.step = 'resolve';
      return say('warn', `Kod ${res.code} nie występuje w kartotece`);
    }
    p.item = res.item;
    p.factor = res.factor;
    if (p.item.isNew && p.pattern) p.localName = p.pattern.name;
    return decide(p);
  }

  async function decide(p: Pending) {
    const s = st();
    const it = p.item!;
    p.vals = {};
    p.init = {};
    p.pack = false;
    p.uniqueId = uniqueIdOf(it, p.label);
    if (p.uniqueId && !p.corrects) {
      const dup = await findCounted(s.session.id, it.key, p.uniqueId);
      if (dup) {
        feedback('warn');
        const a = await ask({
          title: 'Już policzone w tej sesji',
          text: <>Unikalne ID <b>{p.uniqueId}</b> jest już policzone: {dup.locationCode}, {qtyText(dup)}, {new Date(dup.ts).toLocaleTimeString('pl-PL')}. Ilość nie zostanie dodana drugi raz.</>,
          buttons: [{ id: 'again', label: 'Ponowny pomiar (korekta)' }, { id: 'skip', label: 'Pomiń', kind: 'primary' }],
        });
        if (a.id !== 'again') {
          s.pending = null;
          return say('warn', `Duplikat ${p.uniqueId} — nie dodano`);
        }
        p.corrects = dup.id;
        p.reason = 'ponowny pomiar';
      }
    }
    if (it.kind === 'unique') {
      p.step = 'asset';
      return say('info', 'Środek trwały: stan (opcjonalnie) i Zapisz');
    }
    if (view === 'photo' && isCountable(it.unit)) {
      p.step = 'photo';
      return say('info', 'Zrób zdjęcie i policz znaczniki');
    }
    if (s.session.mode === 'a') {
      // LCZ-2 (a): every scan adds the alias factor; a label quantity is kept in inputs only.
      if (p.scan.source === 'camera') {
        p.step = 'add';
        return say('info', 'Dotknij „Dodaj”');
      }
      return saveCount(p, { qty: p.factor, method: 'scan_each' });
    }
    if (p.label.qty) {
      if (!p.uniqueId && p.label.lot && !p.corrects) {
        const since = new Date(Date.now() - 60_000).toISOString();
        const same = (await sessionRange(s.session.id, since).toArray()).find(
          (e) => !e.kind && e.locationCode === s.loc!.code && e.itemKey === it.key && e.lot === p.label.lot && e.inputs.labelQty === p.label.qty!.value,
        );
        if (same && (await inForce(same))) {
          feedback('warn');
          const a = await ask({
            title: 'Ta sama rolka, druga etykieta?',
            text: `${it.key}, partia ${p.label.lot}, etykieta ${p.label.qty.value} — taka sama zapisana ${Math.round((Date.now() - +new Date(same.ts)) / 1000)} s temu w tej lokalizacji.`,
            buttons: [{ id: 'other', label: 'Nie — inna rolka' }, { id: 'same', label: 'Tak — pomiń', kind: 'primary' }],
          });
          if (a.id === 'same') {
            s.pending = null;
            return say('info', 'Pominięto drugą etykietę tej samej rolki');
          }
        }
      }
      p.step = 'seal';
      return say('info', 'Fabryczna plomba nienaruszona?');
    }
    if (s.session.mode === 'c') {
      p.step = 'counter';
      return say('info', 'Licz przyciskami i Zapisz');
    }
    p.step = 'qty';
    p.field = 'qty';
    p.vals = { qty: p.factor !== '1' ? p.factor : '' };
    p.init = { ...p.vals };
    say('info', p.factor !== '1' ? `Opakowanie: przelicznik ${pl(p.factor)} ${unitLabel(it.unit)}` : 'Wpisz ilość');
  }

  // ---------- writes ----------
  async function record(e: Entry, okText: string, patch: Partial<Session> = {}, profile: ProfileRecord[] = [], photos: Photo[] = []) {
    const s = st();
    if (s.session.recount?.locationCode === e.locationCode && e.kind !== 'void') {
      // LCZ-5: the first new record lists everything of this location in force right now.
      e.supersedes = effective(await locationRecords(s.session.id, e.locationCode)).map((x) => x.id);
      patch.recount = null;
    }
    await commit([e], Object.keys(patch).length ? { id: s.session.id, ...patch } : undefined, profile, photos);
    Object.assign(s.session, patch);
    say('ok', okText); // after the transaction committed (DAN-2)
    (window as { __onConfirmed?: (id: string) => void }).__onConfirmed?.(e.id);
    await refresh();
  }

  async function saveCount(p: Pending, o: { qty: string; method: Method; u?: number | null; inputs?: Record<string, unknown>; profile?: (id: string) => ProfileRecord[]; photo?: Omit<Photo, 'entryId' | 'sessionId'> }) {
    const s = st(), it = p.item!, L = p.label;
    const e: Entry = {
      id: uuid(), sessionId: s.session.id, ts: nowIso(), locationCode: s.loc!.code, itemKey: it.key, rawCode: p.raws.join(' + '),
      owner: it.owner, qty: o.qty, unit: p.localUnit ?? it.unit, method: o.method,
      inputs: clean({
        source: p.scan.source, aim: p.scan.aim, format: p.scan.format, ai: L.ai, di: p.di ?? L.di, labelQty: L.qty?.value, labelQtySrc: L.qty?.src,
        factor: p.factor !== '1' ? p.factor : undefined, carton: p.pattern?.code /* one scan of a folder label = one carton */, mpn: L.mpn, expiry: L.expiry, unknown: it.unknown || undefined, assigned: it.assigned || undefined, ...o.inputs,
      }),
    };
    if (p.uniqueId) e.uniqueId = p.uniqueId;
    if (L.lot) e.lot = L.lot;
    if (L.dateCode) e.dateCode = L.dateCode;
    if (o.u !== undefined) e.u = o.u;
    if (p.corrects) Object.assign(e, { corrects: p.corrects, reason: p.reason });
    if (p.condition) e.condition = p.condition;
    if (it.unknown && p.localName?.trim()) e.note = p.localName.trim();
    if (o.photo) e.photoId = o.photo.id;
    const patch: Partial<Session> = {};
    if (!it.inMaster && !it.unknown && (it.isNew || p.localName !== undefined || p.localUnit)) {
      patch.localItems = { ...s.session.localItems, [it.key]: { name: p.localName ?? it.name, unit: e.unit } };
    }
    s.pending = null;
    await record(e, `Zapisano: ${it.key} ${qtyText(e)}`, patch, o.profile?.(e.id), o.photo ? [{ ...o.photo, entryId: e.id, sessionId: s.session.id }] : []);
  }

  /** XR-3/KAL-4: D measured on a reel of known count (sealed label or X-ray) is saved as a calibration point. */
  function pointFrom(p: Pending, N: string): { error?: string; inputs?: Record<string, unknown>; profile?: (id: string) => ProfileRecord[] } {
    if (!p.vals.D) return {};
    const s = st();
    const d = checkQty(p.vals.D, 'mm', false);
    const rt = s.inv.config.reelTypes.find((t) => t.id === p.reelTypeId);
    if (d.error) return { error: `Średnica D: ${d.error}` };
    if (!rt) return { error: 'Wybierz typ rolki dla pomiaru D' };
    if (Number(d.value) <= Number(rt.hub)) return { error: `D musi być większa od piasty (${pl(rt.hub)} mm)` };
    return {
      inputs: { D: d.value, reelTypeId: rt.id },
      profile: (id) => [{ id: uuid(), inventoryId: s.inv.id, itemKey: p.item!.key, mpn: p.label.mpn, kind: 'reel_point', value: { N, D: d.value!, reelTypeId: rt.id, hub: rt.hub }, sessionId: s.session.id, round: s.session.round, sourceEntryId: id, ts: nowIso() }],
    };
  }

  interface Weighed {
    error?: string; r?: WeighResult; ns?: number; ms?: Q; us?: number; k?: number; nsEach?: number; masses?: string[]; mnet?: string;
    sampleRes?: boolean; netRes?: boolean; cv?: number | null; cvK?: number; cvSrc?: string; known?: string; newCv?: Record<string, number>;
  }
  /** KAL-3 from the form: sample from the profile or new weighings (pooled), CV from the profile, else from ≥ 3 samples. */
  function weighOf(p: Pending): Weighed {
    const s = st(), w = p.w!, scale = (id: string) => s.inv.config.scales.find((x) => x.id === id);
    const mass = (v: string | undefined, unit: 'kg' | 'g', what: string): Q | string => {
      const c = checkQty(v ?? '', 'kg', false);
      if (c.error) return `${what}: ${c.error}`;
      const m = toKg(c.value!, unit);
      return m.n > 0n ? m : `${what}: musi być większa od 0`;
    };
    const known = w.reuse ? w.known.find((r) => r.id === w.reuse) : undefined;
    const o: Weighed = { known: known?.id };
    if (known) {
      Object.assign(o, { ns: Number(known.value.ns), ms: parseDecimal(String(known.value.ms)), us: Number(known.value.us), k: Number(known.value.k), sampleRes: !!Number(known.value.uRes) });
    } else {
      const sc = scale(w.sampleScale);
      if (!sc) return { error: 'Wybierz wagę próbki' };
      const c = checkQty(p.vals.ns ?? '', 'szt');
      if (c.error || c.value === '0') return { error: `Sztuk w próbce: ${c.error ?? 'musi być więcej niż 0'}` };
      const ms: Q[] = [];
      for (let i = 1; i <= w.samples; i++) {
        const m = mass(p.vals[`m${i}`], sc.unit, `Masa próbki ${i}`);
        if (typeof m === 'string') return { error: m };
        ms.push(m);
      }
      const mu = massU(sc);
      Object.assign(o, { nsEach: Number(c.value), k: ms.length, ns: Number(c.value) * ms.length, ms: ms.reduce(add, q(0n)), us: Math.sqrt(ms.length) * mu.u, sampleRes: mu.res, masses: ms.map((m) => toDecimal(m)!) });
    }
    const net = scale(w.netScale);
    if (!net) return { error: 'Wybierz wagę całości' };
    const mnet = mass(p.vals.mnet, net.unit, 'Masa całości');
    if (typeof mnet === 'string') return { error: mnet };
    if (w.cv) Object.assign(o, { cv: Number(w.cv.value.cv), cvK: Number(w.cv.value.k), cvSrc: 'z profilu' });
    else if (!known && o.k! >= 3) {
      const cv = cvFromSamples(o.nsEach!, o.masses!.map(Number));
      Object.assign(o, { cv, cvK: o.k, cvSrc: 'z próbek', newCv: { cv, k: o.k!, ns: o.nsEach! } });
    } else Object.assign(o, { cv: null, cvSrc: 'brak' });
    const un = massU(net);
    o.netRes = un.res;
    o.mnet = toDecimal(mnet)!;
    o.r = weighCount({ ns: o.ns!, ms: o.ms!, us: o.us!, mnet, unet: un.u, cv: o.cv ?? null, cvK: o.cvK, returned: w.returned });
    return o;
  }

  /** KAL-4 from the form: calibration points of the same 1P/MPN and reel type usable by this session. */
  function reelOf(p: Pending) {
    const s = st(), rt = s.inv.config.reelTypes.find((t) => t.id === p.reelTypeId);
    const uD = Number((s.inv.config.uD || '1').replace(',', '.'));
    if (!rt) return { error: 'Wybierz typ rolki', uD };
    const pts = (p.reelPts ?? []).filter((r) => r.value.reelTypeId === rt.id).map((r) => ({ id: r.id, N: Number(r.value.N), D: Number(r.value.D), hub: Number(r.value.hub) }));
    const pat = reelPattern(pts, uD);
    if (!pat) return { error: `Brak punktu kalibracji dla ${p.label.mpn ?? p.item!.key} i typu ${rt.name}. Zmierz D rolki z fabryczną plombą (Tak → D).`, uD };
    const d = checkQty(p.vals.D ?? '', 'mm', false);
    if (d.error) return { error: `Średnica D: ${d.error}`, pat, uD };
    if (Number(d.value) <= Number(rt.hub)) return { error: `D musi być większa od piasty (${pl(rt.hub)} mm)`, pat, uD };
    return { pat, rt, uD, D: d.value!, ids: pts.map((x) => x.id), r: reelCount(pat, Number(d.value), Number(rt.hub), uD) };
  }

  /** A tara in grams, in the unit of the chosen scale. */
  const taraIn = (grams: string, unit: 'kg' | 'g') => (grams ? pl(unit === 'kg' ? toDecimal(div(parseDecimal(grams), q(1000n)))! : grams) : '');
  /** Grams of the tara source picked for this weighing ('manual' has none). */
  const taraGrams = (p: Pending) => (p.taraSrc ? st().tares.find((t) => t.id === p.taraSrc)?.grams ?? '' : p.pattern!.taraG);

  /** Part-full carton: (gross − tara) ÷ mass of one piece from the pattern; the tara can be changed by hand. */
  function patternOf(p: Pending) {
    const s = st(), pt = p.pattern!, sc = s.inv.config.scales.find((x) => x.id === p.pwScale);
    if (!sc) return { error: 'Wybierz wagę' };
    const b = checkQty(p.vals.brutto ?? '', 'kg', false), t = checkQty(p.vals.tara ?? '', 'kg', false);
    if (b.error) return { error: `Masa kartonu z zawartością: ${b.error}` };
    if (t.error) return { error: `Tara: ${t.error}` };
    const net = sub(toKg(b.value!, sc.unit), toKg(t.value!, sc.unit));
    if (net.n <= 0n) return { error: 'Masa kartonu musi być większa od tary' };
    // This box's label may print a different MasaR than the pattern: count with the box's, and flag the difference.
    let m = patternMassG(pt), chk: ReturnType<typeof masaRCheck> | undefined;
    if (p.vals.masaR?.trim()) {
      const mr = checkQty(p.vals.masaR, 'g', false);
      if (mr.error) return { error: `MasaR kartonu: ${mr.error}` };
      chk = masaRCheck(m, mr.value!);
      m = mr.value!;
    }
    const mu = massU(sc);
    return { sc, b: b.value!, t: t.value!, res: mu.res, m, chk, r: weighCount({ ns: 1, ms: toKg(m, 'g'), us: 0, mnet: net, unet: mu.u, cv: null, returned: true }) };
  }

  function startPatternWeight(p: Pending) {
    const sc = st().inv.config.scales[0];
    if (!sc) return say('error', 'Brak wag w ustawieniach spisu (koordynator: Ustawienia spisu → Wagi)');
    p.step = 'pweight';
    p.pwScale = sc.id;
    p.taraSrc = p.pattern!.taraG ? '' : 'manual';
    p.vals = { tara: taraIn(p.pattern!.taraG, sc.unit) };
    p.dirty = true;
    p.field = 'brutto';
    say('info', 'Postaw karton na wadze i wpisz masę');
  }

  async function startWeight(p: Pending) {
    const s = st(), scales = s.inv.config.scales;
    if (!scales.length) return say('error', 'Brak wag w ustawieniach spisu (koordynator: Ustawienia spisu → Wagi)');
    const recs = await usableProfile(p.item!.key, ['unit_mass', 'cv']);
    const known = recs.filter((r) => r.kind === 'unit_mass');
    const reuse = known.at(-1)?.id ?? null;
    p.w = { reuse, samples: 1, sampleScale: scales[0].id, netScale: scales[0].id, returned: true, known, cv: recs.filter((r) => r.kind === 'cv').at(-1) };
    p.step = 'weight';
    p.dirty = true;
    p.field = reuse ? 'mnet' : 'ns';
    say('info', reuse ? 'Zważ całość (próbka z profilu tej pozycji)' : 'Próbka: liczba sztuk i masa, potem całość');
  }

  async function startDiameter(p: Pending) {
    const s = st(), types = s.inv.config.reelTypes;
    if (!types.length) return say('error', 'Brak typów rolek w ustawieniach spisu');
    p.reelPts = await usableProfile(p.item!.key, ['reel_point'], p.label.mpn);
    p.reelTypeId ??= types.length === 1 ? types[0].id : undefined;
    p.step = 'diameter';
    p.dirty = true;
    p.field = 'D';
    say('info', 'Zmierz średnicę nawoju D');
  }

  /** P3 „Tak”. SKN-7: in round 2 about 10 % of these choices need another method (seeded draw, reproducible). */
  async function sealYes(p: Pending) {
    const s = st();
    p.dirty = true;
    if (s.session.round === 2) {
      const k = s.session.labelChoices ?? 0;
      await db.sessions.update(s.session.id, { labelChoices: k + 1 });
      s.session.labelChoices = k + 1;
      if (needsCheck(s.session.seed, k)) {
        p.skn7 = k;
        p.step = 'method';
        feedback('warn');
        return say('warn', 'Kontrola losowa (SKN-7): potwierdź ilość wagą');
      }
    }
    p.step = 'label';
    p.field = 'D';
    say('info', `Ilość z etykiety: ${fmt(labelBase(p))} ${unitLabel(p.localUnit ?? p.item!.unit)} — Zapisz`);
  }

  /** XR-4: the count is the number of markers the person approved; the thumbnail stays as evidence. */
  async function photoCount(p: Pending, file?: File) {
    if (!file) return;
    const a = await ask({ title: `Liczenie ze zdjęcia: ${p.item!.key}`, render: (done) => <PhotoCount file={file} done={done} />, buttons: [{ id: 'cancel', label: 'Anuluj' }] });
    if (a.id !== 'ok' || !a.value) return say('info', 'Zdjęcie odrzucone — nic nie zapisano');
    const r = JSON.parse(a.value) as PhotoResult;
    const { dataUrl, w, h, bytes, markers, stats } = r;
    await saveCount(p, { qty: String(r.n), method: 'photo', inputs: { photo: stats, markers }, photo: { id: uuid(), ts: nowIso(), dataUrl, w, h, bytes } });
  }

  /** DAN-6: full copy (JSON) leaves the device. */
  async function backup() {
    const s = st();
    const { text, sha256, filename } = await exportJson(s.session.id);
    await share(text, filename, 'application/json');
    await markBackup(s.session.id, sha256);
    s.session.lastBackup = (await db.sessions.get(s.session.id))!.lastBackup;
    say('ok', `Kopia: ${filename}`);
  }

  async function showList2() {
    const s = st(), list = s.inv.round2Locations ?? [];
    const names = new Map((await db.locations.where('inventoryId').equals(s.inv.id).toArray()).map((l) => [l.code, l.name]));
    await ask({
      title: `Do przeliczenia: ${list.length} lokalizacji`,
      text: <ul className="list2">{list.map((c) => <li key={c}><b>{c}</b> {names.get(c)} {s.closed.get(c) === 'loc_empty' ? '— pusta' : s.closed.get(c) ? '— zakończona' : ''}</li>)}</ul>,
    });
  }

  const labelBase = (p: Pending) => labelQtyBase(p.label, p.factor);

  async function save() {
    const s = st(), p = s.pending;
    if (!p?.item) return say('error', p ? 'Najpierw wybierz pozycję' : 'Nic do zapisania — zeskanuj kod');
    const unit = p.localUnit ?? p.item.unit;
    switch (p.step) {
      case 'asset': return saveCount(p, { qty: '1', method: 'scan_each' });
      case 'label': {
        const pt = pointFrom(p, labelBase(p));
        if (pt.error) return say('error', pt.error);
        return saveCount(p, { qty: labelBase(p), method: 'label_full', inputs: pt.inputs, profile: pt.profile });
      }
      case 'weight': {
        const x = weighOf(p);
        if (x.error || !x.r) return say('error', x.error ?? 'Uzupełnij ważenie');
        const sampleId = x.known ?? uuid(), cvId = x.newCv ? uuid() : p.w!.cv?.id;
        const base = { inventoryId: s.inv.id, itemKey: p.item.key, mpn: p.label.mpn, sessionId: s.session.id, round: s.session.round, ts: nowIso() };
        await saveCount(p, {
          qty: String(x.r.n), method: 'weight', u: x.r.u,
          inputs: {
            weight: clean({ ns: x.ns, ms: toDecimal(x.ms!), us: x.us, k: x.k, nsEach: x.nsEach, masses: x.masses, sampleScale: x.known ? undefined : p.w!.sampleScale, mnet: x.mnet, netScale: p.w!.netScale, returned: p.w!.returned, cv: x.cv, cvK: x.cvK, cvSrc: x.cvSrc, nRaw: x.r.nRaw }),
            uc: { ind: x.r.ind, sh: { [`sample:${sampleId}`]: x.r.sh } }, uNote: x.r.note, uRes: x.sampleRes || x.netRes || undefined,
            profileIds: [sampleId, cvId].filter(Boolean), skn7: p.skn7,
          },
          profile: (id) => [
            ...(x.known ? [] : [{ ...base, id: sampleId, kind: 'unit_mass' as const, value: { ns: x.ns!, ms: toDecimal(x.ms!)!, us: x.us!, k: x.k!, uRes: x.sampleRes ? 1 : 0, scaleId: p.w!.sampleScale }, sourceEntryId: id }]),
            ...(x.newCv ? [{ ...base, id: cvId!, kind: 'cv' as const, value: x.newCv, sourceEntryId: id }] : []),
          ],
        });
        return skn7Compare(p, String(x.r.n));
      }
      case 'pweight': {
        const x = patternOf(p);
        if (x.error || !x.r) return say('error', x.error ?? 'Zważ karton');
        const pt = p.pattern!;
        if (x.chk?.level === 'over' && !(await confirm('Znaczna różnica MasaR', `MasaR tego kartonu ${pl(x.m!)} g, we wzorcu ${pl(patternMassG(pt))} g (różnica ${pl(String(x.chk.pct))} %, tolerancja ±8,3 %). Ilość może się nie zgadzać ze wzorcem${pt.pcs ? ` (pełny karton: ${pt.pcs} szt.)` : ''}. Zaakceptować?`, 'Akceptuję'))) return;
        return saveCount(p, {
          qty: String(x.r.n), method: 'weight', u: x.r.u,
          inputs: {
            pattern: { id: pt.id, code: pt.code, name: pt.name, pcs: pt.pcs, unitMassG: pt.unitMassG, massR2G: pt.massR2G, massG: patternMassG(pt), massBoxG: x.chk ? x.m : undefined, massCheck: x.chk && x.chk.level !== 'same' ? `${x.chk.level === 'over' ? 'zaakceptowana różnica' : 'w tolerancji'} ${x.chk.pct}%` : undefined, taraG: pt.taraG, taraName: p.taraSrc === 'manual' ? 'wpisana ręcznie' : p.taraSrc ? s.tares.find((t) => t.id === p.taraSrc)?.name : 'z wzorca', brutto: x.b, tara: x.t, unit: x.sc!.unit, scaleId: x.sc!.id, taraEdited: (p.taraSrc !== 'manual' && x.t !== taraIn(taraGrams(p), x.sc!.unit).replace(',', '.')) || undefined, nRaw: x.r.nRaw },
            uc: { ind: x.r.ind }, uNote: x.r.note, uRes: x.res || undefined,
          },
        });
      }
      case 'diameter': {
        const x = reelOf(p);
        if (x.error || !x.r) return say('error', x.error ?? 'Zmierz D');
        return saveCount(p, {
          qty: String(x.r.n), method: 'reel_calc', u: x.r.u,
          inputs: {
            reel: { D: x.D, reelTypeId: x.rt!.id, hub: x.rt!.hub, a: x.pat!.a, points: x.pat!.m, ra: x.pat!.ra, rw: x.pat!.rw, uD: x.uD, nRaw: x.r.N.toFixed(2) },
            uc: { ind: x.r.ind, sh: { [x.pat!.key]: x.r.sh } }, uNote: x.r.note, profileIds: x.ids,
          },
        });
      }
      case 'add': return saveCount(p, { qty: p.factor, method: 'scan_each' });
      case 'counter':
        if (p.counter <= 0) return say('error', 'Licznik = 0 — policz albo anuluj');
        return saveCount(p, { qty: String(p.counter), method: 'manual', inputs: { counter: true } });
      case 'qty': case 'machine': {
        const expr = p.vals.qty ?? '';
        const r = checkQty(expr, unit);
        if (r.error) return say('error', r.error);
        if (r.needsConfirm && !(await confirm('Bardzo duża ilość', `${pl(r.value!)} ${unitLabel(unit)} to więcej niż 1 000 000 — czy to nie zeskanowany kod?`, 'Zapisz mimo to'))) return say('info', 'Nie zapisano');
        const inputs: Record<string, unknown> = isExpression(expr) ? { expr } : {};
        if (p.step === 'qty') return saveCount(p, { qty: r.value!, method: isExpression(expr) ? 'expression' : 'manual', inputs: p.pack ? { ...inputs, pack: clean({ ...p.vals, qty: undefined }) } : inputs });
        let u: number | null = null;
        if (!p.uUndet) {
          const ur = checkQty(p.vals.u ?? '', 'x', false);
          if (ur.error) return say('error', `Niepewność u: ${ur.error} — albo zaznacz „nieokreślona”`);
          u = Number(ur.value);
        }
        return saveCount(p, { qty: r.value!, method: 'machine_counter', u, inputs });
      }
      default:
        return say('error', 'Najpierw odpowiedz na pytanie powyżej');
    }
  }

  /** SKN-7: the confirming measurement is what counts; a mismatch with the label is pointed out. */
  function skn7Compare(p: Pending, measured: string) {
    if (p.skn7 === undefined || !p.label.qty || measured === labelBase(p)) return;
    say('warn', `Kontrola losowa: zmierzono ${fmt(measured)}, etykieta ${fmt(labelBase(p))}. Zapisano wynik pomiaru.`);
  }

  // ---------- locations ----------
  async function onLocation(L: Loc) {
    const s = st();
    if (isDirty(s.pending)) return say('error', 'Zapisz albo anuluj bieżący wpis');
    s.pending = null;
    const list = s.session.round === 2 ? s.inv.round2Locations ?? [] : [];
    if (list.length && !list.includes(L.code)) {
      feedback('warn');
      if (!(await confirm(`${L.code} spoza listy rundy 2`, 'Tej lokalizacji nie ma na liście do przeliczenia. Liczyć ją mimo to?', 'Licz mimo to'))) return say('info', 'Lokalizacja bez zmian');
    }
    const status = s.closed.get(L.code);
    // ZAŁOŻENIE: ponowny skan zakończonej lokalizacji pyta: Dolicz / Przelicz od nowa / Anuluj (spec mówi tylko o przeliczeniu).
    if (status) {
      feedback('warn');
      const a = await ask({
        title: `${L.code}: ${status === 'loc_empty' ? 'oznaczona jako pusta' : 'już zakończona'}`,
        text: status === 'loc_empty' ? 'Aby coś tu policzyć, przelicz lokalizację od nowa.' : 'Dolicz do zapisanych wpisów albo przelicz lokalizację od nowa.',
        buttons: [{ id: 'cancel', label: 'Anuluj' }, ...(status === 'loc_done' ? [{ id: 'add', label: 'Dolicz' }] : []), { id: 'recount', label: 'Przelicz od nowa', kind: 'primary' as const }],
      });
      if (a.id === 'cancel') return say('info', 'Lokalizacja bez zmian');
      if (a.id === 'recount') await beginRecount(L.code, false);
    }
    s.loc = L;
    const now = nowIso();
    await db.sessions.update(s.session.id, { currentLocation: L.code, locationSince: now });
    Object.assign(s.session, { currentLocation: L.code, locationSince: now });
    await refresh();
    say('ok', `Lokalizacja ${L.code}${L.unlisted ? ' (spoza listy)' : ''}`);
  }

  async function beginRecount(code: string, askFirst = true) {
    const s = st();
    const recs = effective(await locationRecords(s.session.id, code));
    if (!recs.length) return say('info', 'Brak wpisów do zastąpienia');
    if (askFirst && !(await confirm(`Przeliczyć ${code} od nowa?`, `${recs.length} zapis(ów) tej lokalizacji z tej sesji zostanie zastąpionych nowym liczeniem — przy pierwszym nowym zapisie. Do tego czasu nic się nie zmienia.`, 'Przelicz od nowa'))) return;
    const recount = { locationCode: code, ids: recs.map((e) => e.id) };
    await db.sessions.update(s.session.id, { recount });
    s.session.recount = recount;
    say('info', `Przeliczanie ${code}: pierwszy zapis zastąpi ${recs.length} poprzednich`);
  }

  async function cancelRecount() {
    const s = st();
    await db.sessions.update(s.session.id, { recount: null });
    s.session.recount = null;
    say('info', 'Przeliczanie anulowane — obowiązują poprzednie wpisy');
  }

  async function finishLocation(kind: 'loc_done' | 'loc_empty') {
    const s = st(), L = s.loc;
    if (!L) return say('error', 'Brak bieżącej lokalizacji');
    if (isDirty(s.pending)) return say('error', 'Zapisz albo anuluj bieżący wpis');
    const n = s.session.recount?.locationCode === L.code ? 0 : effective(await locationRecords(s.session.id, L.code)).filter((e) => !e.kind).length;
    if (kind === 'loc_done' && !n) return say('error', 'Brak wpisów — jeśli lokalizacja jest pusta, użyj „Pusta”');
    if (kind === 'loc_empty' && n) return say('error', `Lokalizacja ma ${n} wpis(ów) — nie może być pusta`);
    const e: Entry = { id: uuid(), sessionId: s.session.id, ts: nowIso(), locationCode: L.code, itemKey: '', rawCode: '', owner: L.owner, qty: '0', unit: '', method: 'manual', inputs: {}, kind };
    s.pending = null;
    s.loc = null;
    await record(e, kind === 'loc_empty' ? `${L.code}: pusta (0)` : `${L.code}: zakończona`, { currentLocation: null, locationSince: undefined });
  }

  async function pickLocation() {
    const s = st();
    const list = await db.locations.where('inventoryId').equals(s.inv.id).toArray();
    // Locations already counted in this session (also typed ones) come first, so going back to check one is one tap.
    const used = (await db.entries.where('[sessionId+locationCode]').between([s.session.id, Dexie.minKey], [s.session.id, Dexie.maxKey]).uniqueKeys()).map((k) => (k as unknown as string[])[1]);
    const names = new Map(list.map((l) => [l.code, l.name]));
    const status = (c: string) => (s.closed.get(c) === 'loc_empty' ? 'pusta' : s.closed.get(c) ? 'zakończona' : used.includes(c) ? 'w toku' : '');
    const codes = [...new Set([...used, ...s.racks.map((r) => r.name.toUpperCase()), ...list.map((l) => l.code)])];
    const a = await ask({ title: 'Wybierz albo wpisz lokalizację', render: (done) => <Picker list={codes.map((c) => ({ key: c, label: c, sub: [names.get(c), status(c)].filter(Boolean).join(' · ') }))} done={done} allowFree />, buttons: [{ id: 'cancel', label: 'Anuluj' }] });
    if (a.id !== 'pick' || !a.value) return;
    await onLocation((await findLocation(s.inv, a.value)) ?? typedLocation(s.inv, a.value));
  }

  // ---------- other actions ----------
  async function undoLast() {
    const s = st();
    if (isDirty(s.pending)) return say('error', 'Zapisz albo anuluj bieżący wpis');
    let target: Entry | undefined;
    for (const e of await sessionRange(s.session.id).reverse().limit(300).toArray()) {
      if (!e.kind && (await inForce(e))) {
        target = e;
        break;
      }
    }
    if (!target) return say('info', 'Brak wpisu do cofnięcia');
    if (!(await confirm('Cofnąć ostatni wpis?', `${target.locationCode} · ${target.itemKey} · ${qtyText(target)}. Powstanie wpis korygujący (LCZ-4).`, 'Cofnij'))) return;
    s.pending = null;
    const v: Entry = { id: uuid(), sessionId: s.session.id, ts: nowIso(), locationCode: target.locationCode, itemKey: target.itemKey, rawCode: '', owner: target.owner, qty: '0', unit: target.unit, method: 'manual', inputs: {}, kind: 'void', corrects: target.id, reason: 'Cofnij ostatni' };
    await record(v, `Cofnięto: ${target.itemKey} ${qtyText(target)}`);
  }

  /** A label without a barcode: its name (e.g. OP-933-D) is read from a photo and matched against the labels on the racks. */
  async function labelPhoto(f: File) {
    say('info', 'Odczyt tekstu etykiety… (pierwszy raz pobiera się czytnik, ok. 7 MB)');
    const onRacks = new Set((await db.racks.toArray()).flatMap((r) => r.codes));
    const text = await ocrText(upright(await createImageBitmap(f, { imageOrientation: 'from-image' })));
    const pt = patternInText(text, (await db.patterns.toArray()).filter((x) => onRacks.has(x.code)));
    if (!pt) return say('error', 'Na zdjęciu nie rozpoznano etykiety z regału. Zeskanuj kod albo wpisz nazwę („Kod ręcznie”).');
    await onScan({ raw: pt.code, source: 'manual' });
  }

  async function manualCode() {
    const a = await ask({ title: 'Wpisz kod', text: 'Ta sama walidacja co przy skanie. Znaki sterujące wpisz jako ⟨GS⟩ ⟨RS⟩ ⟨EOT⟩.', input: { label: 'Kod', placeholder: 'np. 5901234123457 lub L-A01' }, buttons: [{ id: 'cancel', label: 'Anuluj' }, { id: 'ok', label: 'Dalej', kind: 'primary' }] });
    if (a.id === 'ok' && a.value?.trim()) await onScan({ raw: a.value.trim(), source: 'manual' });
  }

  async function resolveChoice(key: string) {
    const s = st(), p = s.pending!;
    p.item = await itemInfo(key);
    const hits = (await Promise.all(p.label.codes.map((c) => lookup(s.inv.id, c)))).flat();
    p.factor = hits.find((h) => h.itemKey === key)?.factor ?? '1';
    p.choose = undefined;
    await decide(p);
  }

  async function assignUnknown() {
    const s = st(), p = s.pending!;
    const items = await db.items.where('inventoryId').equals(s.inv.id).toArray();
    const a = await ask({ title: `Przypisz ${p.unknownCode} do indeksu`, render: (done) => <Picker list={items.map((i) => ({ key: i.key, label: i.key, sub: [i.name, i.owner].filter(Boolean).join(' · ') }))} done={done} />, buttons: [{ id: 'cancel', label: 'Anuluj' }] });
    if (a.id !== 'pick' || !a.value) return;
    const assignments = { ...s.session.assignments, [p.unknownCode!]: a.value };
    await db.sessions.update(s.session.id, { assignments });
    s.session.assignments = assignments;
    p.item = { ...(await itemInfo(a.value)), assigned: true };
    p.unknownCode = undefined;
    await decide(p);
  }

  async function markUnknown() {
    const s = st(), p = s.pending!;
    p.item = { key: p.unknownCode!, name: '', unit: 'szt', owner: s.loc?.owner || 'zakład', kind: 'qty', inMaster: false, unknown: true };
    p.unknownCode = undefined;
    await decide(p);
  }

  async function menu() {
    const a = await ask({ title: 'Menu', buttons: [
      { id: 'entries', label: 'Wszystkie wpisy / korekty' }, { id: 'summary', label: 'Podsumowanie, eksport, zamknięcie sesji' },
      { id: 'vision', label: 'Statusy w kamerze i tryb seryjny (XR-2)' }, { id: 'photo', label: 'Liczenie ze zdjęcia (XR-4)' },
      { id: 'check', label: 'Test skanera' }, { id: 'settings', label: 'Ustawienia urządzenia' }, { id: 'home', label: 'Ekran główny' }, { id: 'x', label: 'Zamknij', kind: 'primary' },
    ] });
    const s = st();
    if (a.id === 'entries') go(`#/entries/${s.session.id}`);
    else if (a.id === 'summary') go(`#/summary/${s.session.id}`);
    else if (a.id === 'vision') go(`#/vision/${s.session.id}`);
    else if (a.id === 'photo') go(`#/count/${s.session.id}/${a.id}`);
    else if (a.id === 'check') await scannerCheck();
    else if (a.id === 'settings') go('#/settings');
    else if (a.id === 'home') go('#/');
  }

  async function setMode(m: Session['mode']) {
    const s = st();
    await db.sessions.update(s.session.id, { mode: m });
    s.session.mode = m;
    say('info', { a: 'Tryb: każdy skan = +1', b: 'Tryb: skan, potem ilość', c: 'Tryb: licznik +1 / −1 / +10' }[m]);
  }

  // P5: after 10 min without an entry ask whether we are still in the same place.
  useEffect(() => {
    const t = setInterval(() => {
      bump(); // DAN-6 reminder depends on the clock
      const s = S.current;
      if (!s?.loc || s.asking || dialogOpen()) return;
      const since = Math.max(+new Date(s.lastTs ?? 0), +new Date(s.session.locationSince ?? 0));
      if (Date.now() - since < 10 * 60_000) return;
      s.asking = true;
      run(async () => {
        const s2 = st();
        try {
          if (!s2.loc) return;
          feedback('warn');
          const a = await ask({ title: `Nadal ${s2.loc.code}?`, text: 'Od 10 minut nie było wpisu w tej lokalizacji.', buttons: [{ id: 'no', label: 'Nie — zeskanuję inną' }, { id: 'yes', label: `Tak, nadal ${s2.loc.code}`, kind: 'primary' }] });
          const now = nowIso();
          if (a.id === 'yes') {
            await db.sessions.update(s2.session.id, { locationSince: now });
            s2.session.locationSince = now;
          } else {
            await db.sessions.update(s2.session.id, { currentLocation: null, locationSince: undefined });
            Object.assign(s2.session, { currentLocation: null, locationSince: undefined });
            s2.loc = null;
            await refresh();
            say('info', 'Zeskanuj lokalizację');
          }
        } finally {
          s2.asking = false;
        }
      });
    }, 15_000);
    return () => clearInterval(t);
  }, [run]);

  // SKN-10: keep the screen on while counting.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const get = () => navigator.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => undefined);
    void get();
    const vis = () => document.visibilityState === 'visible' && void get();
    document.addEventListener('visibilitychange', vis);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  const onDetect = useCallback((raw: string, format: string) => run(() => onScan({ raw, source: 'camera', format })), [run]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeCam = useCallback(() => {
    if (S.current) S.current.camera = false;
    bump();
  }, []);

  // ---------- render ----------
  const s = S.current;
  if (!s) return <div className="screen"><main className="content">Ładowanie…</main></div>;
  const p = s.pending;
  const recountHere = !!s.loc && s.session.recount?.locationCode === s.loc.code;
  const listSize = s.inv.locationCount;
  const edit = (f: Field) => (v: string) => {
    if (!p) return;
    p.vals[f] = v;
    if (p.pack && f !== 'qty') p.vals.qty = packExpr(p.vals);
    bump();
  };
  const onKey = (k: string) => p && edit(p.field)(applyKey(p.vals[p.field] ?? '', k));
  const unit = p?.item ? p.localUnit ?? p.item.unit : 'szt';
  const preview = p && ['qty', 'machine'].includes(p.step) && p.vals.qty ? checkQty(p.vals.qty, unit) : null;
  const canSave = !!p?.item && ['asset', 'label', 'add', 'counter', 'qty', 'machine', 'weight', 'pweight', 'diameter'].includes(p.step);
  const list2 = s.session.round === 2 ? s.inv.round2Locations ?? [] : [];
  const lb = s.session.lastBackup;
  // DAN-6: a copy off the device every 30 min or 200 records
  const remind = s.total > (lb?.total ?? 0) && (Date.now() - +new Date(lb?.ts ?? s.session.createdAt) >= 30 * 60_000 || s.total - (lb?.total ?? 0) >= 200);
  const scales = s.inv.config.scales;
  const scaleOpts = scales.map((x) => <option key={x.id} value={x.id}>{x.name} (d = {pl(x.d)} {x.unit}{x.u ? `, u = ${pl(x.u)}` : ''})</option>);
  const scaleUnit = (id?: string) => scales.find((x) => x.id === id)?.unit ?? 'kg';
  const field = (f: Field, label: string, testid?: string) => (
    <label className={`field qty-field ${p?.field === f ? 'active' : ''}`} onClick={() => { if (p) { p.field = f; bump(); } }}>
      <span>{label}</span>
      <input inputMode="none" autoComplete="off" data-testid={testid} value={prettyExpr(p?.vals[f] ?? '')} onFocus={() => { if (p && p.field !== f) { p.field = f; bump(); } }}
        onChange={(e) => edit(f)(cleanExpr(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); run(save); } }} />
    </label>
  );

  function reelFields(p: Pending, label: string) {
    return (
      <div className="row2">
        {field('D', label, 'D')}
        <label className="field"><span>Typ rolki</span>
          <select value={p.reelTypeId ?? ''} data-testid="reel-type" onChange={(e) => { p.reelTypeId = e.target.value || undefined; bump(); }}>
            <option value="">—</option>
            {s!.inv.config.reelTypes.map((t) => <option key={t.id} value={t.id}>{t.name} (piasta {pl(t.hub)} mm)</option>)}
          </select>
        </label>
      </div>
    );
  }

  function patternForm() {
    const pt = p!.pattern!, x = patternOf(p!), unitOf = s!.inv.config.scales.find((w) => w.id === p!.pwScale)?.unit ?? 'kg';
    return (
      <>
        <div className="row2">
          {field('brutto', `Karton z zawartością [${unitOf}]`, 'brutto')}
          <label className="field"><span>Waga</span>
            <select value={p!.pwScale} onChange={(e) => { const w = s!.inv.config.scales.find((v) => v.id === e.target.value)!; p!.pwScale = w.id; if (p!.taraSrc !== 'manual') p!.vals.tara = taraIn(taraGrams(p!), w.unit); bump(); }}>{scaleOpts}</select>
          </label>
        </div>
        <div className="row2">
          <label className="field"><span>Tara (opakowanie)</span>
            <select value={p!.taraSrc} data-testid="tara-pick" onChange={(e) => { p!.taraSrc = e.target.value; if (e.target.value !== 'manual') p!.vals.tara = taraIn(taraGrams(p!), unitOf); p!.field = e.target.value === 'manual' ? 'tara' : 'brutto'; bump(); }}>
              {pt.taraG && <option value="">z wzorca — {pl(pt.taraG)} g</option>}
              {s!.tares.map((t) => <option key={t.id} value={t.id}>{t.name} — {pl(t.grams)} g</option>)}
              <option value="manual">wpisz ręcznie</option>
            </select>
          </label>
          <button onClick={() => void addTare().then(async (t) => { if (!t) return; s!.tares = [...s!.tares, t]; p!.taraSrc = t.id; p!.vals.tara = taraIn(t.grams, unitOf); bump(); })}>+ Dodaj tarę</button>
        </div>
        {field('tara', `Tara [${unitOf}]`, 'tara')}
        {field('masaR', `MasaR z etykiety tego kartonu [g] — puste: z wzorca ${pl(patternMassG(pt))} g`, 'masaR')}
        {x.chk && x.chk.level !== 'same' && (
          <div className={`banner ${x.chk.level === 'over' ? 'err' : 'warn'}`} data-testid="masar-check">
            {x.chk.level === 'over' ? 'Znaczna różnica MasaR' : 'MasaR różni się od wzorca, ale mieści się w tolerancji'}: {pl(x.m!)} g zamiast {pl(patternMassG(pt))} g ({pl(String(x.chk.pct))} %, tolerancja ±8,3 %). Ilość może się nie zgadzać ze wzorcem{pt.pcs ? ` (${pt.pcs} szt. w pełnym kartonie)` : ''}.{x.chk.level === 'over' ? ' Zapis wymaga potwierdzenia.' : ''}
          </div>
        )}
        <div className={`preview ${x.error ? 'err' : ''}`} data-testid="pattern-result">{x.error ?? `= ${estimateText(String(x.r!.n), unit, x.r!.u, x.r!.note ? [x.r!.note] : [])}`}</div>
        {!x.error && detailsPerSet(pt) > 1 && <div className="small" data-testid="pattern-sets">{x.r!.n} kompletów = {x.r!.n * BigInt(detailsPerSet(pt))} szt. detali ({detailsPerSet(pt)} w komplecie)</div>}
        <div className="small muted">({'masa kartonu'} − tara) ÷ {x.chk ? `${pl(x.m!)} g MasaR tego kartonu` : `${pt.massR2G ? `(${pl(pt.unitMassG)} + ${pl(pt.massR2G)}) = ${pl(patternMassG(pt))}` : pl(pt.unitMassG)} g MasaR`}{!x.error && ` · przed zaokrągleniem ${x.r!.nRaw.replace('.', ',')}`}</div>
        <Keypad onKey={onKey} />
      </>
    );
  }

  // Plain functions, not components: a component defined in render would remount (and lose focus) on every keystroke.
  function weightForm() {
    const w = p!.w!, x = weighOf(p!);
    const set = (o: Partial<WeighState>) => { Object.assign(w, o); bump(); };
    return (
      <>
        {w.known.length > 0 && (
          <label className="field"><span>Próbka</span>
            <select value={w.reuse ?? ''} data-testid="sample" onChange={(e) => { set({ reuse: e.target.value || null }); p!.field = e.target.value ? 'mnet' : 'ns'; }}>
              {w.known.map((r) => <option key={r.id} value={r.id}>Z profilu: {String(r.value.ns)} szt. = {fmt(String(r.value.ms))} kg ({localTime(r.ts)})</option>)}
              <option value="">Nowa próbka</option>
            </select>
          </label>
        )}
        {!w.reuse && (
          <>
            <div className="row2">
              {field('ns', 'Sztuk w próbce n_s', 'ns')}
              <label className="field"><span>Waga próbki</span><select value={w.sampleScale} data-testid="sample-scale" onChange={(e) => set({ sampleScale: e.target.value })}>{scaleOpts}</select></label>
            </div>
            <div className="row3">{Array.from({ length: w.samples }, (_, i) => <span key={i}>{field(`m${i + 1}`, `Masa próbki ${i + 1} [${scaleUnit(w.sampleScale)}]`, `m${i + 1}`)}</span>)}</div>
            <button className="link" onClick={() => { set({ samples: w.samples + 1 }); p!.field = `m${w.samples}`; }}>+ kolejna próbka po {p!.vals.ns || 'n_s'} szt. (rozrzut mas, CV)</button>
          </>
        )}
        <div className="row2">
          {field('mnet', `Masa netto całości [${scaleUnit(w.netScale)}]`, 'mnet')}
          <label className="field"><span>Waga całości</span><select value={w.netScale} data-testid="net-scale" onChange={(e) => set({ netScale: e.target.value })}>{scaleOpts}</select></label>
        </div>
        <label className="check-inline"><input type="checkbox" checked={w.returned} onChange={(e) => set({ returned: e.target.checked })} /> Próbka odsypana z powrotem (jest w masie całości)</label>
        <div className={`preview ${x.error ? 'err' : ''}`} data-testid="weigh-result">{x.error ?? `= ${estimateText(String(x.r!.n), unit, x.r!.u, x.r!.note ? [x.r!.note] : [])}`}</div>
        {!x.error && <div className="small muted">CV {x.cvSrc}{x.cv != null ? `: ${(x.cv * 100).toFixed(2).replace('.', ',')}% (${x.cvK} próbek)` : ''} · przed zaokrągleniem {x.r!.nRaw.replace('.', ',')}{x.sampleRes || x.netRes ? ' · u masy z rozdzielczości wagi' : ''}</div>}
        <Keypad onKey={onKey} />
      </>
    );
  }

  function diameterForm() {
    const x = reelOf(p!);
    return (
      <>
        {reelFields(p!, 'Średnica nawoju D [mm]')}
        <div className={`preview ${x.error ? 'err' : ''}`} data-testid="reel-result">{x.error ?? `= ${estimateText(String(x.r!.n), unit, x.r!.u, x.r!.note ? [x.r!.note] : [])}`}</div>
        {x.pat && <div className="small muted">a = {x.pat.a.toFixed(6).replace('.', ',')} szt./mm² z {x.pat.m} punktu(ów) kalibracji · u_D = {pl(String(x.uD))} mm</div>}
        {x.r?.almostEmpty && <div className="banner warn">prawie pusta: policz ręcznie albo wagą</div>}
        <Keypad onKey={onKey} />
      </>
    );
  }

  return (
    <div className="count">
      <div className="top">
      <header className="bar">
        <button className="back" aria-label="Wstecz" onClick={() => go(`#/inv/${s.inv.id}`)}>‹</button>
        <div className="grow">
          <div className="small muted">{s.inv.name} · runda {s.session.round} · {s.session.person}</div>
          <div className="small" data-testid="progress">{s.total} zapisów · {list2.length ? `${list2.filter((c) => s.closed.has(c)).length} z ${list2.length} lokalizacji do przeliczenia` : listSize ? `${s.closed.size} z ${listSize} lokalizacji zakończonych` : `zakończone lokalizacje: ${s.closed.size}`}</div>
        </div>
        <button className="plain" onClick={() => run(menu)}>Menu</button>
      </header>

      <section className={`loc ${s.loc ? '' : 'none'}`}>
        <div className="small muted">LOKALIZACJA</div>
        <div className="loc-code" data-testid="location">{s.loc ? s.loc.code : 'Zeskanuj lokalizację'}</div>
        {!s.loc && <button className="link" onClick={() => run(pickLocation)}>lub wpisz / wybierz z listy</button>}
        {s.racks.length > 0 && (
          <details className="racks">
            <summary>Regały z bazy ({s.racks.length})</summary>
            <div className="row3">
              {s.racks.map((r) => <button key={r.id} className={s.loc?.code === r.name.toUpperCase() ? 'on' : ''} onClick={() => run(() => onLocation(rackLocation(s.inv, r)))}>{r.name}</button>)}
            </div>
          </details>
        )}
        {s.loc && (s.loc.name || s.loc.unlisted) && <div className="small">{s.loc.name}{s.loc.unlisted ? ' (spoza listy)' : ''}</div>}
        {list2.length > 0 && <button className="link" onClick={() => run(showList2)}>Lista do przeliczenia (runda 2)</button>}
      </section>
      </div>
      {view === 'photo' && <div className="banner">Liczenie ze zdjęcia (XR-4): po skanie pozycji zrób zdjęcie i zatwierdź znaczniki. <button className="link" onClick={() => go(`#/count/${s.session.id}`)}>Zwykłe liczenie</button></div>}
      {remind && <div className="banner warn" data-testid="backup">Zrób kopię poza telefonem (ostatnia: {lb ? localTime(lb.ts) : 'brak'}). <button className="link" onClick={() => run(backup)}>Eksportuj JSON</button></div>}
      {!p && <div className="row4">
        <button disabled={!s.loc || !s.locCounts || recountHere} onClick={() => run(() => finishLocation('loc_done'))}>Zakończ lokalizację</button>
        <button disabled={!s.loc || (s.locCounts > 0 && !recountHere)} onClick={() => run(() => finishLocation('loc_empty'))}>Pusta</button>
        <button disabled={!s.loc || !s.locRecords || recountHere} onClick={() => run(() => beginRecount(s.loc!.code))}>Przelicz od nowa</button>
        <button onClick={() => run(pickLocation)}>Wybierz lok.</button>
      </div>}
      {s.session.recount && (
        <div className="banner warn">Przeliczanie {s.session.recount.locationCode}: pierwszy zapis zastąpi {s.session.recount.ids.length} poprzednich. <button className="link" onClick={() => run(cancelRecount)}>Anuluj przeliczanie</button></div>
      )}
      {!p && !view && <div className="modes" role="radiogroup" aria-label="Tryb liczenia">
        {([['a', 'Skan = +1'], ['b', 'Skan → ilość'], ['c', 'Licznik']] as const).map(([m, l]) => (
          <button key={m} role="radio" aria-checked={s.session.mode === m} className={s.session.mode === m ? 'on' : ''} onClick={() => run(() => setMode(m))}>{l}</button>
        ))}
      </div>}
      {s.msg && <div className={`msg ${s.msg.kind}`} role="status" data-testid="msg">{s.msg.text}</div>}
      {s.camera && <Camera onDetect={onDetect} onClose={closeCam} />}

      {p ? (
        <section className="card pending" data-testid="pending">
          <div className="item-head">
            <div className="item-key mono">{p.item?.key ?? p.unknownCode ?? p.label.codes[0] ?? '—'}</div>
            <div>{p.item?.name}{p.item?.unknown && <b className="tag warn">nieznany</b>}{p.item?.assigned && <span className="tag">przypisany</span>}{p.item && !p.item.inMaster && !p.item.unknown && <span className="tag">bez kartoteki</span>}</div>
            <div className="small muted">
              {[p.label.lot && `partia ${p.label.lot}`, p.label.dateCode && `DC ${p.label.dateCode}`, p.label.qty && `etykieta ${p.label.qty.value}${p.label.qty.src === '37' ? ' opak.' : ''}`, p.uniqueId && `ID ${p.uniqueId}`, p.item && `${unitLabel(unit)} · ${p.item.owner}`, p.corrects && 'KOREKTA: ponowny pomiar'].filter(Boolean).join(' · ')}
            </div>
          </div>

          {p.pattern && (
            <div className="pattern-card" data-testid="pattern">
              {p.pattern.image && <img className="part" src={p.pattern.image} alt="Detal" data-testid="pattern-image" />}
              {p.pattern.photo && <img src={p.pattern.photo} alt="Etykieta kartonu" />}
              <div>
                <b>{p.pattern.name}</b>
                <div className="small">{p.pattern.pcs > 0 && <>Pełny karton: <b>{p.pattern.pcs} szt.</b> · </>}{p.pattern.unitMassG && `MasaR: ${p.pattern.massR2G ? `${pl(p.pattern.unitMassG)} + ${pl(p.pattern.massR2G)} = ${pl(patternMassG(p.pattern))}` : pl(p.pattern.unitMassG)} g`}{p.pattern.runnerMassG ? ` (z wlewkiem ${pl(p.pattern.runnerMassG)} g)` : ''} {p.pattern.taraG ? ` · tara: ${pl(p.pattern.taraG)} g` : ''}</div>
                {p.pattern.note && <div className="small muted">{p.pattern.note}</div>}
                <PartsList parts={p.pattern.parts} />
              </div>
            </div>
          )}
          {p.item && !p.item.inMaster && (p.item.isNew || p.item.unknown) && p.step !== 'add' && (
            <div className="row2">
              <label className="field"><span>{p.item.unknown ? 'Opis (do uwag)' : 'Nazwa (opcjonalnie)'}</span><input value={p.localName ?? ''} onChange={(e) => { p.localName = e.target.value; bump(); }} /></label>
              <label className="field"><span>Jednostka</span><select value={unit} onChange={(e) => { p.localUnit = e.target.value; bump(); }}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
            </div>
          )}

          {p.step === 'wait' && <p className="muted">Zeskanuj kolejny kod etykiety.</p>}
          {p.step === 'resolve' && p.choose && (
            <div className="choices">
              <div className="small muted">Kod pasuje do kilku indeksów (np. zakład i klient) — wybierz:</div>
              {p.choose.map((k) => <ChoiceButton key={k} invId={s.inv.id} itemKey={k} locOwner={s.loc?.owner} onPick={() => run(() => resolveChoice(k))} />)}
            </div>
          )}
          {p.step === 'resolve' && p.unknownCode && (
            <div className="row2">
              <button onClick={() => run(assignUnknown)}>Przypisz do indeksu…</button>
              <button onClick={() => run(markUnknown)}>Oznacz jako nieznany</button>
            </div>
          )}
          {p.step === 'asset' && (
            <div className="row3" role="radiogroup" aria-label="Stan">
              {CONDITIONS.map(([c, l]) => <button key={c} role="radio" aria-checked={p.condition === c} className={p.condition === c ? 'on' : ''} onClick={() => { p.condition = p.condition === c ? undefined : c; bump(); }}>{l}</button>)}
            </div>
          )}
          {p.step === 'seal' && (
            <div className="question">
              <div className="q">Fabryczna plomba nienaruszona?</div>
              <div className="row2">
                <button className="big" onClick={() => { p.step = 'method'; p.dirty = true; say('info', 'Wybierz sposób liczenia'); bump(); }}>Nie</button>
                <button className="big primary" onClick={() => run(() => sealYes(p))}>Tak</button>
              </div>
            </div>
          )}
          {p.step === 'label' && (
            <>
              <div className="big-qty" data-testid="label-qty">{fmt(labelBase(p))} {unitLabel(unit)} <span className="small muted">z etykiety (plomba)</span></div>
              {s.inv.config.reelTypes.length > 0 && <>{reelFields(p, 'D [mm] — opcjonalnie, punkt kalibracji średnicy')}<Keypad onKey={onKey} /></>}
            </>
          )}
          {p.step === 'method' && (
            <div className="choices">
              {p.skn7 !== undefined && <div className="banner warn" data-testid="skn7">Kontrola losowa (SKN-7): ilość z etykiety ({fmt(labelBase(p))}) potwierdź wagą.</div>}
              <div className="row2">
                <button className="big" disabled={p.skn7 !== undefined} onClick={() => run(() => startDiameter(p))}>Średnica</button>
                <button className="big" disabled={!isCountable(unit)} onClick={() => run(() => startWeight(p))}>Waga</button>
              </div>
              <div className="row2">
                <button disabled={p.skn7 !== undefined} onClick={() => { p.step = 'machine'; p.field = 'qty'; bump(); }}>Odczyt z maszyny</button>
                <button disabled={p.skn7 !== undefined} onClick={() => { p.step = 'qty'; p.field = 'qty'; bump(); }}>Ręcznie</button>
              </div>
              <div className="small warn-text">Rolki w worku MBB nie otwieraj do liczenia (J-STD-033): przy nienaruszonej plombie liczy się ilość z etykiety.</div>
            </div>
          )}
          {p.step === 'weight' && p.w && weightForm()}
          {p.step === 'pweight' && patternForm()}
          {p.step === 'photo' && (
            <div className="row2">
              <label className="button big primary">Zrób zdjęcie<input type="file" accept="image/*" capture="environment" hidden data-testid="photo-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; run(() => photoCount(p, f)); }} /></label>
              <label className="button big">Z galerii<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; run(() => photoCount(p, f)); }} /></label>
            </div>
          )}
          {p.step === 'diameter' && diameterForm()}
          {p.step === 'counter' && (
            <div className="counter">
              <div className="big-qty" data-testid="counter">{p.counter} {unitLabel(unit)}</div>
              <div className="row3">
                {[-1, 1, 10].map((d) => <button key={d} className="big" onClick={() => { p.counter = Math.max(0, p.counter + d); p.dirty = true; bump(); }}>{d > 0 ? `+${d}` : '−1'}</button>)}
              </div>
            </div>
          )}
          {p.step === 'add' && <button className="big primary wide" onClick={() => run(save)}>Dodaj +{pl(p.factor)} {unitLabel(unit)}</button>}

          {(p.step === 'qty' || p.step === 'machine') && (
            <>
              {field('qty', p.step === 'machine' ? 'Odczyt z maszyny' : 'Ilość', 'qty')}
              {preview && <div className={`preview ${preview.error ? 'err' : ''}`}>{preview.error ?? `= ${pl(preview.value!)} ${unitLabel(unit)}`}</div>}
              {p.step === 'qty' && p.pattern && (
                <div className="row2">
                  {p.pattern.pcs > 0 && <button onClick={() => { p.vals.qty = String(p.pattern!.pcs); bump(); }}>Pełny karton: {p.pattern.pcs}</button>}
                  {p.pattern.unitMassG && <button className="primary" onClick={() => { startPatternWeight(p); bump(); }}>Waga z wzorca</button>}
                </div>
              )}
              {p.step === 'qty' && (
                <div className="row2">
                  {isCountable(unit) && <button onClick={() => run(() => startWeight(p))}>Waga</button>}
                  {isCountable(unit) && <label className="button">Zdjęcie<input type="file" accept="image/*" capture="environment" hidden data-testid="photo-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; run(() => photoCount(p, f)); }} /></label>}
                  <button className="link" onClick={() => { p.pack = !p.pack; if (p.pack) { p.vals.spk ??= p.factor !== '1' ? p.factor : ''; p.field = 'pal'; } else p.field = 'qty'; bump(); }}>{p.pack ? 'Ukryj opakowania' : 'Opakowania (palety × kartony × szt. + luzem)'}</button>
                </div>
              )}
              {p.step === 'qty' && p.pack && (
                <div className="row4 pack">{field('pal', 'Palety')}{field('kpp', 'Kart./pal.')}{field('spk', 'Szt./kart.')}{field('luz', 'Luzem')}</div>
              )}
              {p.step === 'machine' && (
                <div className="row2">
                  {!p.uUndet && field('u', 'u (niepewność std.)')}
                  <label className="check-inline"><input type="checkbox" checked={!!p.uUndet} onChange={(e) => { p.uUndet = e.target.checked; p.field = 'qty'; bump(); }} /> u nieokreślona</label>
                </div>
              )}
              <Keypad onKey={onKey} />
            </>
          )}
        </section>
      ) : (
        s.loc ? <LocationContents s={s} /> : <Recent s={s} />
      )}

      <footer className="actions">
        <button onClick={() => { s.camera = !s.camera; bump(); }}>{s.camera ? 'Kamera ✕' : 'Kamera'}</button>
        <button onClick={() => run(manualCode)}>Kod ręcznie</button>
        <label className="button">Zdjęcie etykiety<input type="file" accept="image/*" capture="environment" hidden data-testid="label-ocr" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(() => labelPhoto(f)); }} /></label>
        {p ? <button onClick={() => { s.pending = null; say('info', 'Anulowano'); bump(); }}>Anuluj</button> : <button onClick={() => run(undoLast)}>Cofnij ostatni</button>}
        <button className="primary save" disabled={!canSave} onClick={() => run(save)}>Zapisz</button>
      </footer>
    </div>
  );
}

/** What is counted in the current location (in force, summed per item) — to check a location before leaving it or when coming back. */
function LocationContents({ s }: { s: St }) {
  const rows = sumEntries(s.locEntries);
  return (
    <section className="card" data-testid="loc-contents">
      <div className="small muted">Policzone w {s.loc!.code}: {rows.length ? `${rows.length} poz., ${s.locEntries.length} wpis(ów)` : 'nic'}</div>
      <ul className="recent">
        {rows.map((r) => <li key={`${r.itemKey}|${r.owner}|${r.unit}`}><b>{r.itemKey}</b> <span className="muted">{s.names.get(r.itemKey)}</span> — {sumText(r)}{r.count > 1 ? <span className="small muted"> ({r.count} wpisy)</span> : null}{r.owner !== 'zakład' ? <span className="small muted"> · {r.owner}</span> : null}</li>)}
      </ul>
      {!rows.length && <div className="muted small">Zeskanuj kod towaru.</div>}
    </section>
  );
}

function Recent({ s }: { s: St }) {
  if (!s.recent.length) return <section className="card muted">Brak wpisów. {s.loc ? 'Zeskanuj kod towaru.' : 'Zeskanuj etykietę lokalizacji.'}</section>;
  return (
    <section className="card">
      <div className="small muted">Ostatnie zapisy</div>
      <ul className="recent" data-testid="recent">
        {s.recent.map((e) => (
          <li key={e.id}>
            <span className="mono small">{new Date(e.ts).toLocaleTimeString('pl-PL')}</span>{' '}
            <b>{e.locationCode}</b>{' '}
            {e.kind === 'loc_done' ? 'zakończona' : e.kind === 'loc_empty' ? 'pusta' : e.kind === 'void' ? `cofnięcie: ${e.itemKey}` : <>{e.itemKey} <span className="muted">{s.names.get(e.itemKey)}</span> — {qtyText(e)}{e.corrects && ' (korekta)'}</>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChoiceButton({ invId, itemKey, locOwner, onPick }: { invId: string; itemKey: string; locOwner?: string; onPick: () => void }) {
  const [it, setIt] = useState<Item | undefined>();
  useEffect(() => void db.items.get([invId, itemKey]).then(setIt), [invId, itemKey]);
  const match = !!locOwner && it?.owner === locOwner;
  return (
    <button className={`choice ${match ? 'suggest' : ''}`} onClick={onPick}>
      <b className="mono">{itemKey}</b> {it?.name} <span className="muted">· {it?.owner || 'zakład'}</span>{match && <span className="tag">właściciel lokalizacji</span>}
    </button>
  );
}

/** Searchable list used for locations and index assignment. */
export function Picker({ list, done, allowFree }: { list: { key: string; label: string; sub?: string }[]; done: (id: string, v?: string) => void; allowFree?: boolean }) {
  const [q, setQ] = useState('');
  const f = q.trim().toUpperCase();
  const hits = (f ? list.filter((x) => x.label.toUpperCase().includes(f) || x.sub?.toUpperCase().includes(f)) : list).slice(0, 40);
  return (
    <div className="picker">
      <input autoFocus placeholder={allowFree ? 'Wpisz albo szukaj…' : 'Szukaj…'} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Szukaj"
        onKeyDown={(e) => { if (e.key === 'Enter' && allowFree && f) done('pick', f); }} />
      {allowFree && f && <button className="choice" onClick={() => done('pick', f)}>Użyj „{f}”</button>}
      <div className="picker-list">
        {hits.map((x) => (
          <button key={x.key} className="choice" onClick={() => done('pick', x.key)}>
            <b className="mono">{x.label}</b> <span className="muted">{x.sub}</span>
          </button>
        ))}
        {!hits.length && <div className="muted small">Brak wyników</div>}
      </div>
    </div>
  );
}
