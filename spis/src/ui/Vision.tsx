import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { Entry, Inventory, Method, Session } from '../types';
import { commit, db, inForce, locationRecords, nowIso, uuid } from '../db';
import type { Detected } from '../camera';
import { classify, labelOf, type Label } from '../core/scan';
import { effective } from '../core/entries';
import { fmt, unitLabel } from '../core/qty';
import { needsCheck } from '../core/rng';
import { labelQtyBase, resolveItem, uniqueIdOf, type Resolved } from '../data/items';
import { Camera } from './Camera';
import { findLocation } from './Counting';
import { go, Screen, useApp, useScan } from './common';
import { feedback } from './feedback';

type Status = 'counted' | 'conflict' | 'new' | 'none';
interface Info { status: Status; raw: string; format: string; uid?: string; value?: string; label?: Label; res?: Resolved }
interface Mark { box: NonNullable<Detected['boundingBox']>; seen: number; info?: Info }
interface Ctx { session: Session; inv: Inventory; locOwner?: string }

const STALE_MS = 700;
const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

/** XR-2 status from this session only (round 2 never sees round 1): counted here / conflict (elsewhere or twice) / not yet. */
async function uidStatus(sid: string, uid: string, loc: string | null): Promise<Status> {
  const live: Entry[] = [];
  for (const e of await db.entries.where('[sessionId+uniqueId]').equals([sid, uid]).toArray()) if (!e.kind && (await inForce(e))) live.push(e);
  if (!live.length) return 'new';
  return live.length > 1 || (!!loc && live.some((e) => e.locationCode !== loc)) ? 'conflict' : 'counted';
}

const toSave = (i: Info) => {
  if (i.res?.kind !== 'one') return '';
  const it = i.res.item;
  return it.kind === 'unique' ? `1 ${unitLabel(it.unit)}` : i.label?.qty ? `${fmt(labelQtyBase(i.label, i.res.factor))} ${unitLabel(it.unit)} z etykiety` : `${fmt(i.res.factor)} ${unitLabel(it.unit)}`;
};

/** XR-2: unique-ID statuses over the camera picture; serial mode collects new IDs matching a prefix, one tap saves them. */
export function Vision({ sessionId }: { sessionId: string }) {
  const app = useApp();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const [cam, setCam] = useState(true);
  const [serial, setSerial] = useState(false);
  const [prefix, setPrefix] = useState('');
  const [msg, setMsg] = useState('');
  const marks = useRef(new Map<string, Mark>());
  const size = useRef({ w: 1, h: 1 });
  const cache = useRef(new Map<string, Promise<Info>>());
  const list = useRef(new Map<string, Info>());
  const live = useRef({ ctx, serial, prefix });
  live.current = { ctx, serial, prefix };

  useEffect(() => {
    void (async () => {
      const session = await db.sessions.get(sessionId);
      if (!session || session.status !== 'open' || session.deviceId !== app.settings.deviceId) return go(`#/summary/${sessionId}`);
      const inv = (await db.inventories.get(session.inventoryId))!;
      const loc = session.currentLocation ? await findLocation(inv, session.currentLocation) : null;
      setPrefix(inv.config.assetPrefix);
      setCtx({ session, inv, locOwner: loc?.owner });
    })();
  }, [sessionId, app.settings.deviceId]);

  /** Statuses depend on the location and on what is saved: recompute after either changes. */
  const invalidate = () => {
    cache.current.clear();
    for (const m of marks.current.values()) m.info = undefined;
  };

  const collect = (i: Info) => {
    const { serial: on, prefix: pre } = live.current;
    if (on && pre.trim() && i.status === 'new' && i.res?.kind === 'one' && i.value!.toUpperCase().startsWith(pre.trim().toUpperCase())) list.current.set(i.uid!, i);
  };

  async function compute(raw: string, format: string): Promise<Info> {
    const { session, inv, locOwner } = live.current.ctx!;
    const scan = classify(raw, 'camera', { replacement: app.settings.replacement, separatorsOk: true }, format);
    const none: Info = { status: 'none', raw: scan.raw, format };
    if (scan.parsed.kind === 'error') return none;
    if ((scan.parsed.kind === 'text' || scan.parsed.kind === 'di') && (await findLocation(inv, scan.data))) return none;
    const label = labelOf(scan.parsed);
    if (!label.codes.length) return none;
    const res = await resolveItem(inv, session, label.codes, locOwner);
    const uid = res.kind === 'one' ? uniqueIdOf(res.item, label) : label.uniqueId;
    if (!uid) return none;
    return { status: await uidStatus(session.id, uid, session.currentLocation), raw: scan.raw, format, uid, value: uid.slice(uid.indexOf(':') + 1), label, res };
  }

  const onFrame = useCallback((codes: Detected[], w: number, h: number) => {
    if (!live.current.ctx) return;
    size.current = { w, h };
    const now = Date.now();
    for (const c of codes) {
      if (!c.boundingBox) continue;
      const m = marks.current.get(c.rawValue) ?? { box: c.boundingBox, seen: now };
      m.box = c.boundingBox;
      m.seen = now;
      marks.current.set(c.rawValue, m);
      let p = cache.current.get(c.rawValue);
      if (!p) cache.current.set(c.rawValue, (p = compute(c.rawValue, c.format)));
      void p.then((i) => {
        m.info = i;
        collect(i);
      });
    }
    for (const [k, m] of marks.current) if (now - m.seen > STALE_MS) marks.current.delete(k);
    bump();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const closeCam = useCallback(() => setCam(false), []);

  // The scanner sets the location here; item codes are read by the camera.
  useScan((rs) => void (async () => {
    const c = live.current.ctx;
    if (!c) return;
    const scan = classify(rs.raw, rs.source, { replacement: app.settings.replacement, separatorsOk: app.settings.sepStatus === 'ok' }, rs.format);
    const L = scan.parsed.kind === 'text' || scan.parsed.kind === 'di' ? await findLocation(c.inv, scan.data) : null;
    if (!L) {
      feedback('warn');
      return setMsg('Tu skaner ustawia tylko lokalizację; kody pozycji czyta kamera.');
    }
    await db.sessions.update(c.session.id, { currentLocation: L.code, locationSince: nowIso() });
    c.session.currentLocation = L.code;
    c.locOwner = L.owner;
    invalidate();
    list.current.clear();
    feedback('ok');
    setMsg(`Lokalizacja ${L.code}`);
  })());

  async function approve() {
    const { session } = live.current.ctx!, loc = session.currentLocation;
    if (!loc) return setMsg('Najpierw lokalizacja: zeskanuj jej etykietę skanerem.');
    const entries: Entry[] = [], checks: string[] = [], localItems = { ...session.localItems };
    let k = session.labelChoices ?? 0;
    for (const i of list.current.values()) {
      if (i.res?.kind !== 'one' || (await uidStatus(session.id, i.uid!, loc)) !== 'new') continue;
      const it = i.res.item, L = i.label!;
      let qty = it.kind === 'unique' ? '1' : i.res.factor, method: Method = 'scan_each';
      if (it.kind !== 'unique' && L.qty) {
        // D21: approving the list confirms intact factory seals; SKN-7 still applies in round 2.
        if (session.round === 2 && needsCheck(session.seed, k++)) {
          checks.push(i.value!);
          continue;
        }
        qty = labelQtyBase(L, i.res.factor);
        method = 'label_full';
      }
      if (!it.inMaster && it.isNew) localItems[it.key] = { name: '', unit: it.unit };
      entries.push({
        id: uuid(), sessionId: session.id, ts: nowIso(), locationCode: loc, itemKey: it.key, rawCode: i.raw, owner: it.owner, qty, unit: it.unit, method, uniqueId: i.uid,
        ...(L.lot && { lot: L.lot }), ...(L.dateCode && { dateCode: L.dateCode }),
        inputs: clean({ source: 'camera', format: i.format, serial: true, ai: L.ai, di: L.di, labelQty: L.qty?.value, labelQtySrc: L.qty?.src, mpn: L.mpn, factor: i.res.factor !== '1' ? i.res.factor : undefined }),
      });
    }
    const patch: Partial<Session> = { localItems };
    if (k !== (session.labelChoices ?? 0)) patch.labelChoices = k;
    if (session.recount?.locationCode === loc && entries.length) {
      entries[0].supersedes = effective(await locationRecords(session.id, loc)).map((x) => x.id); // LCZ-5
      patch.recount = null;
    }
    await commit(entries, { id: session.id, ...patch });
    Object.assign(session, patch);
    feedback(checks.length ? 'warn' : 'ok');
    setMsg(`Zapisano ${entries.length}.${checks.length ? ` Kontrola losowa (SKN-7): ${checks.join(', ')} — policz na ekranie liczenia licznikiem RTG albo wagą.` : ''}`);
    list.current.clear();
    invalidate();
    bump();
  }

  if (!ctx) return <Screen title="Statusy w kamerze" back={`#/count/${sessionId}`}>Ładowanie…</Screen>;
  const { w, h } = size.current;
  const items = [...list.current.values()];
  const overlay = (
    <div className="marks">
      {[...marks.current].map(([raw, m]) => (
        <div key={raw} className={`mark ${m.info?.status ?? 'pending'}`} data-testid="mark" data-status={m.info?.status ?? 'pending'} data-code={m.info?.value ?? raw}
          style={{ left: `${(m.box.x / w) * 100}%`, top: `${(m.box.y / h) * 100}%`, width: `${(m.box.width / w) * 100}%`, height: `${(m.box.height / h) * 100}%` }} />
      ))}
    </div>
  );
  return (
    <Screen title="Statusy w kamerze" back={`#/count/${sessionId}`}>
      <div className="small">Lokalizacja: <b data-testid="location">{ctx.session.currentLocation ?? '— zeskanuj jej etykietę skanerem'}</b> · runda {ctx.session.round} · statusy tylko z tej sesji</div>
      {cam ? <Camera onFrame={onFrame} overlay={overlay} onClose={closeCam} /> : <button className="wide" onClick={() => setCam(true)}>Włącz kamerę</button>}
      <div className="legend small">
        <span style={{ background: '#2fbf6b' }} />policzony w tej sesji<span style={{ background: '#ff3b30' }} />konflikt (inna lokalizacja albo dwa razy)<span style={{ background: '#9aa4b2' }} />jeszcze niepoliczony · bez koloru: kod bez unikalnego ID
      </div>
      <div className="small muted">Działa tylko przy etykietach widocznych z przodu (kartony, szafy narzędziowe), nie przy rolkach stojących krawędzią ani w workach.</div>
      <label className="check-inline"><input type="checkbox" checked={serial} onChange={(e) => { setSerial(e.target.checked); list.current.clear(); }} data-testid="serial" /> Tryb seryjny</label>
      {serial && (
        <>
          <label className="field"><span>Wzorzec: początek unikalnego ID (np. prefiks numeru inwentarzowego albo ID rolki)</span>
            <input value={prefix} onChange={(e) => { setPrefix(e.target.value); list.current.clear(); }} data-testid="serial-prefix" />
          </label>
          <ul className="rows" data-testid="serial-list">
            {items.map((i) => <li key={i.uid}><b className="mono">{i.value}</b> · {i.res?.kind === 'one' ? i.res.item.key : ''} · {toSave(i)}</li>)}
          </ul>
          <button className="primary wide" disabled={!items.length || !ctx.session.currentLocation} onClick={() => void approve()}>
            Zatwierdź {items.length}{items.some((i) => i.label?.qty && i.res?.kind === 'one' && i.res.item.kind !== 'unique') ? ' (fabryczne plomby nienaruszone)' : ''}
          </button>
        </>
      )}
      {msg && <div className="msg" role="status" data-testid="msg">{msg}</div>}
    </Screen>
  );
}
