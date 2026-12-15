import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { Condition, Entry, Inventory, Item, Location, Method, ProfileRecord, Session } from '../types';
import { closedLocations, commit, db, findCounted, inForce, locationRecords, lookup, nowIso, sessionRange, uuid } from '../db';
import { classify, labelFromDi, labelOf, type Label, type Scan } from '../core/scan';
import { lookupKey } from '../core/gtin';
import { resolveHits } from '../core/resolve';
import { checkQty, isExpression, mul, parseDecimal, pl, toDecimal, unitLabel } from '../core/qty';
import { effective, qtyText } from '../core/entries';
import { feedback, type Fb } from './feedback';
import { applyKey, ask, cleanExpr, confirm, dialogOpen, go, Keypad, prettyExpr, useApp, useScan, type RawScan } from './common';
import { Camera } from './Camera';
import { ScannerCheck } from './ScannerCheck';

type Step = 'wait' | 'resolve' | 'asset' | 'seal' | 'label' | 'method' | 'qty' | 'counter' | 'add' | 'xray' | 'machine';
type Field = 'qty' | 'u' | 'D' | 'pal' | 'kpp' | 'spk' | 'luz';

interface ItemInfo {
  key: string; name: string; unit: string; owner: string; kind: 'qty' | 'unique';
  inMaster: boolean; unknown?: boolean; assigned?: boolean; isNew?: boolean;
}

interface Pending {
  scan: Scan; raws: string[]; label: Label; di?: Record<string, string>;
  item?: ItemInfo; choose?: string[]; unknownCode?: string; factor: string;
  step: Step; vals: Partial<Record<Field, string>>; field: Field; pack?: boolean;
  counter: number; uUndet?: boolean; reelTypeId?: string; condition?: Condition;
  uniqueId?: string; corrects?: string; reason?: string; localName?: string; localUnit?: string;
  /** Explicit answers (seal, method, counter); typed values count via `init`. */
  dirty: boolean; init?: Partial<Record<Field, string>>;
}

const isDirty = (p: Pending | null) =>
  !!p && (p.dirty || (Object.keys(p.vals) as Field[]).some((k) => (p.vals[k] ?? '') !== (p.init?.[k] ?? '')));

type Loc = Location & { unlisted?: boolean };

interface St {
  session: Session; inv: Inventory; loc: Loc | null; pending: Pending | null;
  msg: { kind: Fb | 'info'; text: string } | null;
  recent: Entry[]; total: number; closed: Map<string, 'loc_done' | 'loc_empty'>;
  locCounts: number; locRecords: number; lastTs: string | null; camera: boolean;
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

export function Counting({ sessionId }: { sessionId: string }) {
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
    s.locCounts = recs.filter((e) => !e.kind).length;
    s.locRecords = recs.length;
    s.lastTs = s.recent[0]?.ts ?? null;
    for (const e of s.recent) if (e.itemKey && !s.names.has(e.itemKey)) s.names.set(e.itemKey, await nameOf(e.itemKey));
  }
  function itemFrom(it: Item): ItemInfo {
    return { key: it.key, name: it.name, unit: it.unit, owner: it.owner || st().loc?.owner || 'zakład', kind: it.kind, inMaster: true };
  }
  async function itemInfo(key: string): Promise<ItemInfo> {
    const it = await db.items.get([st().inv.id, key]);
    if (!it) throw new Error(`Indeks ${key} nie istnieje w kartotece`);
    return itemFrom(it);
  }
  const isAsset = (code: string) => {
    const pre = st().inv.config.assetPrefix.trim().toUpperCase();
    return !!pre && code.startsWith(pre);
  };

  // ---------- load + session start ----------
  useEffect(() => {
    run(async () => {
      const session = await db.sessions.get(sessionId);
      if (!session) return go('#/');
      if (session.status !== 'open') return go(`#/summary/${sessionId}`);
      const inv = (await db.inventories.get(session.inventoryId))!;
      const loc = session.currentLocation ? await findLocation(inv, session.currentLocation) : null;
      S.current = { session, inv, loc, pending: null, msg: null, recent: [], total: 0, closed: new Map(), locCounts: 0, locRecords: 0, lastTs: null, camera: false, names: new Map(), asking: false };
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
    const a = appRef.current.settings;
    const scan = classify(rs.raw, rs.source, { replacement: a.replacement, separatorsOk: a.sepStatus === 'ok' }, rs.format);
    const p = s.pending;
    if (p?.step === 'xray' && p.field === 'qty') {
      const n = await xrayResult(scan, p);
      if (n === false) return;
      if (n) {
        p.vals.qty = n;
        return say('ok', `Wynik licznika RTG: ${n}`);
      }
    }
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
    if (!s.loc) return say('error', 'Najpierw lokalizacja');
    if (scan.parsed.kind === 'di') return onDiField(scan, scan.parsed);
    if (isDirty(p)) return say('error', 'Zapisz albo anuluj bieżący wpis');
    await start(scan, labelOf(scan.parsed));
  }

  async function xrayResult(scan: Scan, p: Pending): Promise<string | null | false> {
    const x = scan.parsed;
    if (x.kind === 'text' && /^\d{1,7}$/.test(x.text)) return String(BigInt(x.text));
    if (x.kind === 'di' && x.di === 'Q') return x.value.replace(/^0+(?=\d)/, '');
    if (x.kind === 'mh10' || x.kind === 'gs1') {
      const l = labelOf(x);
      if (!l.qty) return null;
      if (l.codes.length) {
        const r = resolveHits(await Promise.all(l.codes.map((c) => lookup(st().inv.id, c))));
        const key = r.kind === 'one' ? r.itemKey : lookupKey(l.codes[0]);
        if (key !== p.item?.key) {
          say('error', 'Wydruk licznika dotyczy innej pozycji');
          return false;
        }
      }
      return l.qty.value;
    }
    return null;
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
    const codes = p.label.codes;
    const assigned = codes.map((c) => s.session.assignments[lookupKey(c)]).find(Boolean);
    if (assigned) {
      p.item = { ...(await itemInfo(assigned)), assigned: true };
      return decide(p);
    }
    const res = resolveHits(await Promise.all(codes.map((c) => lookup(s.inv.id, c))));
    if (res.kind === 'one') {
      p.item = await itemInfo(res.itemKey);
      p.factor = res.factor;
      return decide(p);
    }
    if (res.kind === 'many') {
      p.choose = res.options;
      p.step = 'resolve';
      return say('warn', 'Kod pasuje do kilku indeksów — wybierz właściwy');
    }
    const code = lookupKey(codes[0]);
    if (s.inv.itemCount > 0 && !isAsset(code)) {
      p.unknownCode = code;
      p.step = 'resolve';
      return say('warn', `Kod ${code} nie występuje w kartotece`);
    }
    // POZ-3: without a master file the code itself is the key
    const li = s.session.localItems[code];
    p.item = { key: code, name: li?.name ?? '', unit: li?.unit ?? 'szt', owner: s.loc?.owner || 'zakład', kind: isAsset(code) ? 'unique' : 'qty', inMaster: false, isNew: !li };
    return decide(p);
  }

  async function decide(p: Pending) {
    const s = st();
    const it = p.item!;
    p.vals = {};
    p.init = {};
    p.pack = false;
    p.uniqueId = it.kind === 'unique' ? `INV:${lookupKey(p.label.codes[0])}` : p.label.uniqueId;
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
  async function record(e: Entry, okText: string, patch: Partial<Session> = {}, profile: ProfileRecord[] = []) {
    const s = st();
    if (s.session.recount?.locationCode === e.locationCode && e.kind !== 'void') {
      // LCZ-5: the first new record lists everything of this location in force right now.
      e.supersedes = effective(await locationRecords(s.session.id, e.locationCode)).map((x) => x.id);
      patch.recount = null;
    }
    await commit([e], Object.keys(patch).length ? { id: s.session.id, ...patch } : undefined, profile);
    Object.assign(s.session, patch);
    say('ok', okText); // after the transaction committed (DAN-2)
    (window as { __onConfirmed?: (id: string) => void }).__onConfirmed?.(e.id);
    await refresh();
  }

  async function saveCount(p: Pending, o: { qty: string; method: Method; u?: number | null; inputs?: Record<string, unknown>; profile?: (id: string) => ProfileRecord[] }) {
    const s = st(), it = p.item!, L = p.label;
    const e: Entry = {
      id: uuid(), sessionId: s.session.id, ts: nowIso(), locationCode: s.loc!.code, itemKey: it.key, rawCode: p.raws.join(' + '),
      owner: it.owner, qty: o.qty, unit: p.localUnit ?? it.unit, method: o.method,
      inputs: clean({
        source: p.scan.source, aim: p.scan.aim, format: p.scan.format, ai: L.ai, di: p.di ?? L.di, labelQty: L.qty?.value, labelQtySrc: L.qty?.src,
        factor: p.factor !== '1' ? p.factor : undefined, mpn: L.mpn, expiry: L.expiry, unknown: it.unknown || undefined, assigned: it.assigned || undefined, ...o.inputs,
      }),
    };
    if (p.uniqueId) e.uniqueId = p.uniqueId;
    if (L.lot) e.lot = L.lot;
    if (L.dateCode) e.dateCode = L.dateCode;
    if (o.u !== undefined) e.u = o.u;
    if (p.corrects) Object.assign(e, { corrects: p.corrects, reason: p.reason });
    if (p.condition) e.condition = p.condition;
    if (it.unknown && p.localName?.trim()) e.note = p.localName.trim();
    const patch: Partial<Session> = {};
    if (!it.inMaster && !it.unknown && (it.isNew || p.localName !== undefined || p.localUnit)) {
      patch.localItems = { ...s.session.localItems, [it.key]: { name: p.localName ?? it.name, unit: e.unit } };
    }
    s.pending = null;
    await record(e, `Zapisano: ${it.key} ${qtyText(e)}`, patch, o.profile?.(e.id));
  }

  const labelBase = (p: Pending) => {
    const v = p.label.qty!.value;
    return p.label.qty!.src === '37' ? toDecimal(mul(parseDecimal(v), parseDecimal(p.factor)))! : v; // D6
  };

  async function save() {
    const s = st(), p = s.pending;
    if (!p?.item) return say('error', p ? 'Najpierw wybierz pozycję' : 'Nic do zapisania — zeskanuj kod');
    const unit = p.localUnit ?? p.item.unit;
    switch (p.step) {
      case 'asset': return saveCount(p, { qty: '1', method: 'scan_each' });
      case 'label': return saveCount(p, { qty: labelBase(p), method: 'label_full' });
      case 'add': return saveCount(p, { qty: p.factor, method: 'scan_each' });
      case 'counter':
        if (p.counter <= 0) return say('error', 'Licznik = 0 — policz albo anuluj');
        return saveCount(p, { qty: String(p.counter), method: 'manual', inputs: { counter: true } });
      case 'qty': case 'xray': case 'machine': {
        const expr = p.vals.qty ?? '';
        const r = checkQty(expr, unit);
        if (r.error) return say('error', r.error);
        if (r.needsConfirm && !(await confirm('Bardzo duża ilość', `${pl(r.value!)} ${unitLabel(unit)} to więcej niż 1 000 000 — czy to nie zeskanowany kod?`, 'Zapisz mimo to'))) return say('info', 'Nie zapisano');
        const inputs: Record<string, unknown> = isExpression(expr) ? { expr } : {};
        if (p.step === 'qty') return saveCount(p, { qty: r.value!, method: isExpression(expr) ? 'expression' : 'manual', inputs: p.pack ? { ...inputs, pack: clean({ ...p.vals, qty: undefined }) } : inputs });
        if (p.step === 'machine') {
          let u: number | null = null;
          if (!p.uUndet) {
            const ur = checkQty(p.vals.u ?? '', 'x', false);
            if (ur.error) return say('error', `Niepewność u: ${ur.error} — albo zaznacz „nieokreślona”`);
            u = Number(ur.value);
          }
          return saveCount(p, { qty: r.value!, method: 'machine_counter', u, inputs });
        }
        // XR-3: X-ray counter; exact unless δ is set (u = N·δ/√3)
        const delta = s.inv.config.xrayDelta;
        const u = delta ? (Number(r.value) * Number(delta)) / Math.sqrt(3) : undefined;
        let profile: ((id: string) => ProfileRecord[]) | undefined;
        if (p.vals.D) {
          const d = checkQty(p.vals.D, 'mm', false);
          const rt = s.inv.config.reelTypes.find((t) => t.id === p.reelTypeId);
          if (d.error) return say('error', `Średnica D: ${d.error}`);
          if (!rt) return say('error', 'Wybierz typ rolki dla pomiaru D');
          if (Number(d.value) <= Number(rt.hub)) return say('error', `D musi być większa od piasty (${pl(rt.hub)} mm)`);
          profile = (id) => [{ id: uuid(), inventoryId: s.inv.id, itemKey: p.item!.key, mpn: p.label.mpn, kind: 'reel_point', value: { N: r.value!, D: d.value!, reelTypeId: rt.id, hub: rt.hub }, sessionId: s.session.id, round: s.session.round, sourceEntryId: id, ts: nowIso() }];
        }
        return saveCount(p, { qty: r.value!, method: 'xray_counter', u, inputs: { ...inputs, ...(delta && { delta }), ...(p.vals.D && { D: p.vals.D, reelTypeId: p.reelTypeId }) }, profile });
      }
      default:
        return say('error', 'Najpierw odpowiedz na pytanie powyżej');
    }
  }

  // ---------- locations ----------
  async function onLocation(L: Loc) {
    const s = st();
    if (isDirty(s.pending)) return say('error', 'Zapisz albo anuluj bieżący wpis');
    s.pending = null;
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
    const a = await ask({ title: 'Wybierz lokalizację', render: (done) => <Picker list={list.map((l) => ({ key: l.code, label: l.code, sub: [l.name, s.closed.get(l.code) === 'loc_empty' ? 'pusta' : s.closed.get(l.code) ? 'zakończona' : ''].filter(Boolean).join(' · ') }))} done={done} allowFree />, buttons: [{ id: 'cancel', label: 'Anuluj' }] });
    if (a.id !== 'pick' || !a.value) return;
    const L = await findLocation(s.inv, a.value);
    if (!L) return say('error', `„${a.value}” to nie lokalizacja (brak na liście, prefiks: ${s.inv.config.locationPrefix || '—'})`);
    await onLocation(L);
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
      { id: 'check', label: 'Test skanera' }, { id: 'settings', label: 'Ustawienia urządzenia' }, { id: 'home', label: 'Ekran główny' }, { id: 'x', label: 'Zamknij', kind: 'primary' },
    ] });
    const s = st();
    if (a.id === 'entries') go(`#/entries/${s.session.id}`);
    else if (a.id === 'summary') go(`#/summary/${s.session.id}`);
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
  const preview = p && ['qty', 'xray', 'machine'].includes(p.step) && p.vals.qty ? checkQty(p.vals.qty, unit) : null;
  const canSave = !!p?.item && ['asset', 'label', 'add', 'counter', 'qty', 'xray', 'machine'].includes(p.step);
  const field = (f: Field, label: string, testid?: string) => (
    <label className={`field qty-field ${p?.field === f ? 'active' : ''}`} onClick={() => { if (p) { p.field = f; bump(); } }}>
      <span>{label}</span>
      <input inputMode="none" autoComplete="off" data-testid={testid} value={prettyExpr(p?.vals[f] ?? '')} onFocus={() => { if (p && p.field !== f) { p.field = f; bump(); } }}
        onChange={(e) => edit(f)(cleanExpr(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); run(save); } }} />
    </label>
  );

  return (
    <div className="count">
      <div className="top">
      <header className="bar">
        <button className="back" aria-label="Wstecz" onClick={() => go(`#/inv/${s.inv.id}`)}>‹</button>
        <div className="grow">
          <div className="small muted">{s.inv.name} · runda {s.session.round} · {s.session.person}</div>
          <div className="small" data-testid="progress">{s.total} zapisów · {listSize ? `${s.closed.size} z ${listSize} lokalizacji zakończonych` : `zakończone lokalizacje: ${s.closed.size}`}</div>
        </div>
        <button className="plain" onClick={() => run(menu)}>Menu</button>
      </header>

      <section className={`loc ${s.loc ? '' : 'none'}`}>
        <div className="small muted">LOKALIZACJA</div>
        <div className="loc-code" data-testid="location">{s.loc ? s.loc.code : 'Zeskanuj lokalizację'}</div>
        {s.loc && (s.loc.name || s.loc.unlisted) && <div className="small">{s.loc.name}{s.loc.unlisted ? ' (spoza listy)' : ''}</div>}
      </section>
      </div>
      {!p && <div className="row4">
        <button disabled={!s.loc || !s.locCounts || recountHere} onClick={() => run(() => finishLocation('loc_done'))}>Zakończ lokalizację</button>
        <button disabled={!s.loc || (s.locCounts > 0 && !recountHere)} onClick={() => run(() => finishLocation('loc_empty'))}>Pusta</button>
        <button disabled={!s.loc || !s.locRecords || recountHere} onClick={() => run(() => beginRecount(s.loc!.code))}>Przelicz od nowa</button>
        <button onClick={() => run(pickLocation)}>Wybierz lok.</button>
      </div>}
      {s.session.recount && (
        <div className="banner warn">Przeliczanie {s.session.recount.locationCode}: pierwszy zapis zastąpi {s.session.recount.ids.length} poprzednich. <button className="link" onClick={() => run(cancelRecount)}>Anuluj przeliczanie</button></div>
      )}
      {!p && <div className="modes" role="radiogroup" aria-label="Tryb liczenia">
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
                <button className="big primary" onClick={() => { p.step = 'label'; p.dirty = true; say('info', `Ilość z etykiety: ${pl(labelBase(p))} ${unitLabel(unit)} — Zapisz`); bump(); }}>Tak</button>
              </div>
            </div>
          )}
          {p.step === 'label' && <div className="big-qty" data-testid="label-qty">{pl(labelBase(p))} {unitLabel(unit)} <span className="small muted">z etykiety (plomba)</span></div>}
          {p.step === 'method' && (
            <div className="choices">
              <div className="row2">
                <button className="big" onClick={() => { p.step = 'xray'; p.field = 'qty'; bump(); }}>Licznik RTG</button>
                <button className="big" disabled title="Etap 2 (KAL-4)">Średnica (etap 2)</button>
              </div>
              <div className="row2">
                <button onClick={() => { p.step = 'machine'; p.field = 'qty'; bump(); }}>Odczyt z maszyny</button>
                <button onClick={() => { p.step = 'qty'; p.field = 'qty'; bump(); }}>Ręcznie</button>
              </div>
              <div className="small warn-text">Rolka w worku MBB: wyłącznie licznik RTG przez worek. Nie otwieraj worka do pomiaru (J-STD-033).</div>
            </div>
          )}
          {p.step === 'counter' && (
            <div className="counter">
              <div className="big-qty" data-testid="counter">{p.counter} {unitLabel(unit)}</div>
              <div className="row3">
                {[-1, 1, 10].map((d) => <button key={d} className="big" onClick={() => { p.counter = Math.max(0, p.counter + d); p.dirty = true; bump(); }}>{d > 0 ? `+${d}` : '−1'}</button>)}
              </div>
            </div>
          )}
          {p.step === 'add' && <button className="big primary wide" onClick={() => run(save)}>Dodaj +{pl(p.factor)} {unitLabel(unit)}</button>}

          {(p.step === 'qty' || p.step === 'xray' || p.step === 'machine') && (
            <>
              {p.step === 'xray' && <div className="small muted">Licznik RTG: wpisz wynik albo zeskanuj wydruk licznika.{s.inv.config.xrayDelta ? ` Dokładność δ = ${pl(String(Number(s.inv.config.xrayDelta) * 100))}% → szacunek.` : ' Metoda dokładna.'}</div>}
              {field('qty', p.step === 'xray' ? 'Wynik licznika RTG' : p.step === 'machine' ? 'Odczyt z maszyny' : 'Ilość', 'qty')}
              {preview && <div className={`preview ${preview.error ? 'err' : ''}`}>{preview.error ?? `= ${pl(preview.value!)} ${unitLabel(unit)}`}</div>}
              {p.step === 'qty' && (
                <button className="link" onClick={() => { p.pack = !p.pack; if (p.pack) { p.vals.spk ??= p.factor !== '1' ? p.factor : ''; p.field = 'pal'; } else p.field = 'qty'; bump(); }}>{p.pack ? 'Ukryj opakowania' : 'Opakowania (palety × kartony × sztuki + luzem)'}</button>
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
              {p.step === 'xray' && s.inv.config.reelTypes.length > 0 && (
                <div className="row2">
                  {field('D', 'Średnica D [mm] (opcj.)')}
                  <label className="field"><span>Typ rolki</span>
                    <select value={p.reelTypeId ?? ''} onChange={(e) => { p.reelTypeId = e.target.value || undefined; bump(); }}>
                      <option value="">—</option>
                      {s.inv.config.reelTypes.map((t) => <option key={t.id} value={t.id}>{t.name} (piasta {pl(t.hub)} mm)</option>)}
                    </select>
                  </label>
                </div>
              )}
              <Keypad onKey={onKey} />
            </>
          )}
        </section>
      ) : (
        <Recent s={s} />
      )}

      <footer className="actions">
        <button onClick={() => { s.camera = !s.camera; bump(); }}>{s.camera ? 'Kamera ✕' : 'Kamera'}</button>
        <button onClick={() => run(manualCode)}>Kod ręcznie</button>
        {p ? <button onClick={() => { s.pending = null; say('info', 'Anulowano'); bump(); }}>Anuluj</button> : <button onClick={() => run(undoLast)}>Cofnij ostatni</button>}
        <button className="primary save" disabled={!canSave} onClick={() => run(save)}>Zapisz</button>
      </footer>
    </div>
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
      <input autoFocus placeholder="Szukaj…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Szukaj" />
      {allowFree && f && <button className="choice" onClick={() => done('pick', f)}>Użyj kodu „{f}”</button>}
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
