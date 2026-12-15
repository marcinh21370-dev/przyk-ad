import { useEffect, useMemo, useState } from 'react';
import type { Entry, Session } from '../types';
import { METHOD_LABEL } from '../types';
import { blindSession, commit, db, nowIso, uuid } from '../db';
import { entryStatus, qtyText, type EntryStatus } from '../core/entries';
import { checkQty, isExpression, pl, unitLabel } from '../core/qty';
import { localTime } from '../data/io';
import { ask, confirm, go, info, Screen, useApp, VirtualList } from './common';
import { feedback } from './feedback';

const KIND: Record<NonNullable<Entry['kind']>, string> = { void: 'cofnięcie', loc_done: 'lokalizacja zakończona', loc_empty: 'lokalizacja pusta' };

function CorrectForm({ e, done }: { e: Entry; done: (id: string, v?: string) => void }) {
  const [qty, setQty] = useState(pl(e.qty));
  const [reason, setReason] = useState('');
  const r = checkQty(qty, e.unit);
  return (
    <div>
      <label className="field"><span>Nowa ilość [{unitLabel(e.unit)}]</span><input autoFocus inputMode="decimal" value={qty} onChange={(x) => setQty(x.target.value)} data-testid="corr-qty" /></label>
      <div className={`preview ${r.error ? 'err' : ''}`}>{r.error ?? `= ${pl(r.value!)} ${unitLabel(e.unit)}`}</div>
      <label className="field"><span>Powód korekty (wymagany)</span><input value={reason} onChange={(x) => setReason(x.target.value)} data-testid="corr-reason" /></label>
      <button className="primary wide" disabled={!!r.error || !reason.trim()} onClick={() => done('ok', JSON.stringify({ qty, value: r.value, reason: reason.trim() }))}>Zapisz korektę</button>
    </div>
  );
}

/** LCZ-4: full history of this session's entries; corrections and undo are new entries. */
export function Entries({ sessionId }: { sessionId: string }) {
  const app = useApp();
  const [session, setSession] = useState<Session | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [names, setNames] = useState(new Map<string, string>());
  const [filter, setFilter] = useState('');

  const load = async () => {
    const s = await db.sessions.get(sessionId);
    if (!s) return go('#/');
    const blind = await blindSession(s.inventoryId);
    if (blind && blind.id !== sessionId) return go('#/'); // LCZ-3: round 2 is blind
    setSession(s);
    const list = await db.entries.where('sessionId').equals(sessionId).toArray();
    setEntries(list.sort((a, b) => b.ts.localeCompare(a.ts)));
    const m = new Map<string, string>();
    await db.items.where('inventoryId').equals(s.inventoryId).each((it) => m.set(it.key, it.name));
    for (const [k, v] of Object.entries(s.localItems)) if (v.name) m.set(k, v.name);
    setNames(m);
  };
  useEffect(() => void load(), [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = useMemo(() => entryStatus(entries), [entries]);
  const shown = useMemo(() => {
    const f = filter.trim().toUpperCase();
    return f ? entries.filter((e) => [e.locationCode, e.itemKey, e.lot, e.uniqueId, e.rawCode, names.get(e.itemKey)].some((x) => x?.toUpperCase().includes(f))) : entries;
  }, [entries, filter, names]);
  if (!session) return <Screen title="Wpisy" back="#/">Ładowanie…</Screen>;
  const open = session.status === 'open' && session.deviceId === app.settings.deviceId;

  const write = async (e: Entry, msg: string) => {
    await commit([e]);
    feedback('ok');
    await load();
    await info(msg);
  };

  const details = async (e: Entry) => {
    const st = status.get(e.id)!;
    const canChange = open && st === 'obowiązuje' && e.kind !== 'void';
    const rows: [string, string | undefined][] = [
      ['Czas', localTime(e.ts)], ['Lokalizacja', e.locationCode], ['Indeks', e.itemKey && `${e.itemKey} ${names.get(e.itemKey) ?? ''}`],
      ['Ilość', e.kind ? undefined : qtyText(e)], ['Metoda', e.kind ? undefined : METHOD_LABEL[e.method]], ['Rodzaj', e.kind && KIND[e.kind]],
      ['Właściciel', e.owner], ['Odczyt', e.rawCode], ['Unikalne ID', e.uniqueId], ['Partia', e.lot], ['Kod daty', e.dateCode], ['Stan', e.condition],
      ['Status', st], ['Koryguje', e.corrects], ['Powód', e.reason], ['Zastępuje', e.supersedes?.length ? `${e.supersedes.length} wpis(ów)` : undefined],
      ['Dane wejściowe', Object.keys(e.inputs).length ? JSON.stringify(e.inputs) : undefined], ['ID', e.id],
    ];
    const photo = e.photoId ? await db.photos.get(e.photoId) : undefined;
    const a = await ask({
      title: 'Wpis',
      text: <>{photo && <img className="evidence" src={photo.dataUrl} alt="Zdjęcie ze znacznikami (dowód)" />}<dl className="details">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="break">{v}</dd></div>)}</dl></>,
      buttons: [{ id: 'close', label: 'Zamknij', kind: 'primary' }, ...(canChange && !e.kind ? [{ id: 'correct', label: 'Korekta' }] : []), ...(canChange ? [{ id: 'void', label: 'Cofnij wpis', kind: 'danger' as const }] : [])],
    });
    if (a.id === 'correct') {
      const c = await ask({ title: `Korekta: ${e.itemKey} ${qtyText(e)}`, render: (done) => <CorrectForm e={e} done={done} />, buttons: [{ id: 'cancel', label: 'Anuluj' }] });
      if (c.id !== 'ok' || !c.value) return;
      const v = JSON.parse(c.value) as { qty: string; value: string; reason: string };
      if (Number(v.value) > 1_000_000 && !(await confirm('Bardzo duża ilość', `${pl(v.value)} — na pewno?`, 'Zapisz'))) return;
      const { id: _i, ts: _t, supersedes: _s, u: _u, kind: _k, inputs: _in, photoId: _p, ...base } = e;
      await write({ ...base, id: uuid(), ts: nowIso(), qty: v.value, method: isExpression(v.qty) ? 'expression' : 'manual', inputs: isExpression(v.qty) ? { expr: v.qty } : {}, corrects: e.id, reason: v.reason }, 'Zapisano korektę');
    } else if (a.id === 'void') {
      const r = await ask({ title: 'Cofnąć wpis?', text: `${e.locationCode} · ${e.kind ? KIND[e.kind] : `${e.itemKey} ${qtyText(e)}`}. Powstanie wpis korygujący.`, input: { label: 'Powód (wymagany)' }, buttons: [{ id: 'no', label: 'Anuluj' }, { id: 'ok', label: 'Cofnij wpis', kind: 'danger' }] });
      if (r.id !== 'ok') return;
      if (!r.value?.trim()) return info('Podaj powód');
      await write({ id: uuid(), sessionId, ts: nowIso(), locationCode: e.locationCode, itemKey: e.itemKey, rawCode: '', owner: e.owner, qty: '0', unit: e.unit, method: 'manual', inputs: {}, kind: 'void', corrects: e.id, reason: r.value.trim() }, 'Wpis cofnięty');
    }
  };

  const badge = (st: EntryStatus) => (st === 'obowiązuje' ? null : <span className={`tag ${st === 'cofnięty' ? 'err' : 'warn'}`}>{st}</span>);
  return (
    <Screen title={`Wpisy (${entries.length})`} back={open ? `#/count/${sessionId}` : `#/summary/${sessionId}`}>
      <input className="search" placeholder="Szukaj: lokalizacja, indeks, partia, ID…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Szukaj" />
      <VirtualList items={shown} height={64} rowKey={(e) => e.id} render={(e) => (
        <button className="entry" onClick={() => void details(e)} data-testid="entry-row">
          <span className="mono small">{new Date(e.ts).toLocaleTimeString('pl-PL')}</span>
          <span className="grow">
            <b>{e.locationCode}</b> {e.kind ? KIND[e.kind] : <>{e.itemKey} <span className="muted">{names.get(e.itemKey)}</span></>}
            <br />
            <span className="small">{e.kind ? (e.reason ?? '') : qtyText(e)} {e.corrects && e.kind !== 'void' && <span className="tag">korekta</span>}</span>
          </span>
          {badge(status.get(e.id)!)}
        </button>
      )} />
    </Screen>
  );
}
