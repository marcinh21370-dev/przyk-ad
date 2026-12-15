import { useEffect, useState, type ReactNode } from 'react';
import type { Entry, Inventory, Session } from '../types';
import { METHOD_LABEL } from '../types';
import { db } from '../db';
import { effective, expandedU, sumEntries, type SumRow } from '../core/entries';
import { fmt, unitLabel } from '../core/qty';
import { localTime } from '../data/io';
import { go } from './common';

type Row = SumRow & { name: string; methods: string };
const BLANK_ROWS = 30;

/** DAN-7: sheet for window.print(); with rows = null it is the empty emergency form for counting on paper. */
function Sheet({ inv, session, rows, total }: { inv: Inventory; session?: Session; rows: Row[] | null; total?: number }) {
  const lines = rows ?? Array.from({ length: BLANK_ROWS }, () => null);
  const lb = session?.lastBackup;
  return (
    <div className="sheet">
      <h1>Arkusz spisu z natury</h1>
      <table className="head">
        <tbody>
          <tr><th>Spis</th><td>{inv.name}</td><th>Pole spisowe</th><td>{inv.area}</td></tr>
          <tr><th>Cut-off</th><td>{inv.cutoff.replace('T', ' ')}</td><th>Zespół spisowy</th><td>{inv.team}</td></tr>
          <tr><th>Osoba materialnie odpowiedzialna</th><td>{inv.responsible}</td><th>Osoba licząca / runda</th><td>{session ? `${session.person} / ${session.round}` : ''}</td></tr>
          <tr><th>Rozpoczęto</th><td>{session ? localTime(session.createdAt) : ''}</td><th>Urządzenie</th><td>{session?.deviceName ?? ''}</td></tr>
        </tbody>
      </table>
      <table className="items" data-testid="sheet-rows">
        <thead>
          <tr><th>Lp.</th><th>Indeks</th><th>Nazwa</th><th>J.m.</th><th>Ilość stwierdzona</th><th>Metoda, ± U (informacyjnie)</th><th>Cena</th><th>Wartość</th></tr>
        </thead>
        <tbody>
          {lines.map((r, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td className="mono">{r?.itemKey}</td>
              <td>{r?.name}{r && r.owner !== 'zakład' ? ` (własność: ${r.owner})` : ''}</td>
              <td>{r ? unitLabel(r.unit) : ''}</td>
              <td className="num">{r ? fmt(r.qty) : ''}</td>
              <td className="small">{r ? `${r.methods}${r.estimate ? `; szacunek ${r.u == null ? 'u nieokreślona' : `± ${expandedU(r.u)}`}${r.notes ? `; ${r.notes.join('; ')}` : ''}` : ''}` : ''}</td>
              <td></td>
              <td></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Spis zakończono na pozycji nr <b>{rows ? rows.length : '……'}</b>.</p>
      <p className="small">
        SHA-256 pliku JSON: {lb ? <span className="mono break">{lb.sha256}</span> : '…………………………………………'}
        {lb && <> (eksport {localTime(lb.ts)})</>}
        {lb && total !== undefined && lb.total !== total && <b> UWAGA: po tym eksporcie dopisano wpisy — wyeksportuj JSON ponownie.</b>}
        {session && !lb && <b> Brak eksportu JSON — wyeksportuj go przed wydrukiem.</b>}
      </p>
      <div className="signs">
        <div>Zespół spisowy (imię, nazwisko, podpis):<br />1. …………………………………<br />2. …………………………………<br />3. …………………………………</div>
        <div>Osoba materialnie odpowiedzialna:<br />…………………………………<br />Data i podpis:<br />…………………………………</div>
      </div>
    </div>
  );
}

function Frame({ back, children }: { back: string; children: ReactNode }) {
  return (
    <div className="print-page">
      <div className="noprint row2">
        <button onClick={() => go(back)}>Wróć</button>
        <button className="primary" onClick={() => window.print()}>Drukuj</button>
      </div>
      {children}
    </div>
  );
}

export function PrintSession({ sessionId }: { sessionId: string }) {
  const [d, setD] = useState<{ inv: Inventory; s: Session; rows: Row[]; total: number } | null>(null);
  useEffect(() => {
    void (async () => {
      const s = await db.sessions.get(sessionId);
      if (!s) return go('#/');
      const inv = (await db.inventories.get(s.inventoryId))!;
      const entries: Entry[] = await db.entries.where('sessionId').equals(sessionId).toArray();
      const eff = effective(entries).filter((e) => !e.kind);
      const names = new Map((await db.items.where('inventoryId').equals(inv.id).toArray()).map((i) => [i.key, i.name]));
      const methods = new Map<string, Set<string>>();
      for (const e of eff) {
        const k = [e.itemKey, e.owner, e.unit].join('\u0000');
        methods.set(k, (methods.get(k) ?? new Set()).add(METHOD_LABEL[e.method]));
      }
      const rows = sumEntries(eff).sort((a, b) => a.itemKey.localeCompare(b.itemKey) || a.owner.localeCompare(b.owner)).map((r) => ({
        ...r, name: names.get(r.itemKey) ?? s.localItems[r.itemKey]?.name ?? '', methods: [...(methods.get([r.itemKey, r.owner, r.unit].join('\u0000')) ?? [])].join(', '),
      }));
      setD({ inv, s, rows, total: entries.length });
    })();
  }, [sessionId]);
  if (!d) return <div className="print-page">Ładowanie…</div>;
  return <Frame back={`#/summary/${sessionId}`}><Sheet inv={d.inv} session={d.s} rows={d.rows} total={d.total} /></Frame>;
}

export function PrintForm({ inventoryId }: { inventoryId: string }) {
  const [inv, setInv] = useState<Inventory | null>(null);
  useEffect(() => void db.inventories.get(inventoryId).then((i) => (i ? setInv(i) : go('#/'))), [inventoryId]);
  if (!inv) return <div className="print-page">Ładowanie…</div>;
  return <Frame back={`#/inv/${inventoryId}`}><Sheet inv={inv} rows={null} /></Frame>;
}
