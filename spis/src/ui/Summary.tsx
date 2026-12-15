import { useEffect, useMemo, useState } from 'react';
import type { Entry, Inventory, Session } from '../types';
import { blindSession, db, nowIso } from '../db';
import { effective, sumEntries, sumText } from '../core/entries';
import { exportCsv, exportJson, exportXlsx, localTime, markBackup, share } from '../data/io';
import { confirm, go, info, Screen, useApp, VirtualList } from './common';
import { checkForUpdate } from './update';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** LCZ-7 + DAN-4: session summary, exports, closing. */
export function Summary({ sessionId }: { sessionId: string }) {
  const app = useApp();
  const [s, setS] = useState<Session | null>(null);
  const [inv, setInv] = useState<Inventory | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [names, setNames] = useState(new Map<string, string>());
  const [last, setLast] = useState('');
  const [hidden, setHidden] = useState(false);

  const load = async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) return go('#/');
    const blind = await blindSession(session.inventoryId);
    if (blind && blind.id !== sessionId) return setHidden(true); // LCZ-3
    setS(session);
    setInv((await db.inventories.get(session.inventoryId)) ?? null);
    setEntries(await db.entries.where('sessionId').equals(sessionId).toArray());
    const m = new Map<string, string>();
    await db.items.where('inventoryId').equals(session.inventoryId).each((it) => m.set(it.key, it.name));
    for (const [k, v] of Object.entries(session.localItems)) if (v.name) m.set(k, v.name);
    setNames(m);
  };
  useEffect(() => void load(), [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const eff = useMemo(() => effective(entries), [entries]);
  const sums = useMemo(() => sumEntries(eff).sort((a, b) => a.itemKey.localeCompare(b.itemKey) || a.owner.localeCompare(b.owner)), [eff]);
  if (hidden) return <Screen title="Podsumowanie" back="#/"><div className="banner warn">Ukryte: na tym urządzeniu trwa sesja rundy 2 (na ślepo, LCZ-3).</div></Screen>;
  if (!s || !inv) return <Screen title="Podsumowanie" back="#/">Ładowanie…</Screen>;
  const counts = eff.filter((e) => !e.kind);
  const done = new Set(eff.filter((e) => e.kind === 'loc_done' || e.kind === 'loc_empty').map((e) => e.locationCode));
  const empty = eff.filter((e) => e.kind === 'loc_empty').length;
  const unknown = counts.filter((e) => e.inputs.unknown).length;
  const estimates = counts.filter((e) => e.u !== undefined).length;
  // Sessions imported from other devices are read only here, whatever their status (DAN-5).
  const own = s.deviceId === app.settings.deviceId;
  const open = s.status === 'open' && own;

  const run = async (kind: 'xlsx' | 'csv' | 'json') => {
    try {
      if (kind === 'xlsx') {
        const { bytes, filename } = await exportXlsx(sessionId);
        await share(new Uint8Array(bytes), filename, XLSX_TYPE);
        setLast(`${filename}`);
      } else if (kind === 'csv') {
        const { text, filename } = await exportCsv(sessionId);
        await share(text, filename, 'text/csv');
        setLast(filename);
      } else {
        const { text, sha256, filename } = await exportJson(sessionId);
        await share(text, filename, 'application/json');
        await markBackup(sessionId, sha256);
        setLast(`${filename} · SHA-256 ${sha256}`);
        await load();
      }
    } catch (e) {
      await info('Eksport nie powiódł się', (e as Error).message);
    }
  };

  const close = async () => {
    const open2 = [...new Set(counts.map((e) => e.locationCode))].filter((c) => !done.has(c));
    const ok = await confirm('Zamknąć sesję?', <>
      Po zamknięciu sesja jest tylko do odczytu i eksportu (LCZ-7).<br />
      {counts.length} wpisów w mocy · {done.size} lokalizacji zakończonych{open2.length ? <> · <b>{open2.length} lokalizacji bez „Zakończ”: {open2.slice(0, 5).join(', ')}{open2.length > 5 ? '…' : ''}</b></> : null}
      <br />Najpierw wyeksportuj JSON (kopia poza telefonem).
    </>, 'Zamknij sesję', true);
    if (!ok) return;
    await db.sessions.update(sessionId, { status: 'closed', closedAt: nowIso(), currentLocation: null, recount: null });
    checkForUpdate(); // DAN-8: a refused update can install now
    await load();
  };

  return (
    <Screen title="Podsumowanie sesji" back={open ? `#/count/${sessionId}` : `#/inv/${inv.id}`}>
      <div className="card">
        <b>{inv.name}</b> · runda {s.round} · {s.person} · {s.deviceName}
        <div className="small muted">Rozpoczęta {localTime(s.createdAt)} · {s.status === 'open' ? 'OTWARTA' : `zamknięta ${localTime(s.closedAt!)}`}{own ? '' : ` · zaimportowana z urządzenia ${s.deviceName}`}</div>
        <div className="stats" data-testid="stats">
          <div><b>{counts.length}</b><span>wpisów w mocy</span></div>
          <div><b>{entries.length}</b><span>zapisów razem</span></div>
          <div><b>{done.size}{inv.locationCount ? ` / ${inv.locationCount}` : ''}</b><span>lokalizacji zakończonych</span></div>
          <div><b>{empty}</b><span>pustych</span></div>
          <div><b>{estimates}</b><span>szacunków</span></div>
          <div><b>{unknown}</b><span>kodów nieznanych</span></div>
        </div>
      </div>

      <h2>Eksport</h2>
      <div className="row3">
        <button onClick={() => void run('xlsx')}>XLSX (ludzie)</button>
        <button onClick={() => void run('csv')}>CSV (systemy)</button>
        <button onClick={() => void run('json')}>JSON (pełna kopia)</button>
      </div>
      {last && <div className="small mono break" data-testid="last-export">{last}</div>}

      <div className="row2">
        <button onClick={() => go(`#/entries/${sessionId}`)}>Wszystkie wpisy</button>
        <button onClick={() => go(`#/print/${sessionId}`)}>Arkusz do druku</button>
        {open ? <button className="danger" onClick={() => void close()}>Zamknij sesję</button> : <span className="muted small">{own ? 'Sesja zamknięta — tylko odczyt.' : 'Sesja z innego urządzenia — tylko odczyt.'}</span>}
      </div>

      <h2>Sumy ({sums.length})</h2>
      <p className="small muted">Klucz sumy: pozycja, właściciel, jednostka. Szacunki z ± U (U = 2u) nigdy nie są liczbą dokładną.</p>
      <VirtualList items={sums} height={64} rowKey={(r) => `${r.itemKey}|${r.owner}|${r.unit}`} render={(r) => (
        <div className="sum" data-testid="sum-row">
          <div className="line"><b className="mono">{r.itemKey}</b> <span className="muted">{names.get(r.itemKey)} · {r.owner} · {r.count} wpis(ów)</span></div>
          <div className="qty">{sumText(r)}</div>
        </div>
      )} />
    </Screen>
  );
}
