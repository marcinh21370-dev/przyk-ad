import { useEffect, useState, type ReactNode } from 'react';
import type { Entry, Inventory, Session } from '../types';
import { METHOD_LABEL } from '../types';
import { blindSession, db } from '../db';
import { buildReport, type Report as R } from '../core/report';
import { entryStatus, qtyText, sumText } from '../core/entries';
import { fmt } from '../core/qty';
import { exportPackage, localTime, share } from '../data/io';
import { ask, go, info, Screen, useApp } from './common';

interface Data { inv: Inventory; sessions: Map<string, Session>; entries: Entry[]; rep: R; names: Map<string, string> }

/** XR-1: difference report over the merged sessions; result: whole locations to recount (round-2 package). */
export function Report({ inventoryId }: { inventoryId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [blind, setBlind] = useState(false);
  const [sel, setSel] = useState(new Set<string>());

  useEffect(() => {
    void (async () => {
      if (await blindSession(inventoryId)) return setBlind(true);
      const inv = await db.inventories.get(inventoryId);
      if (!inv) return go('#/');
      const sessions = await db.sessions.where('inventoryId').equals(inventoryId).toArray();
      const entries = await db.entries.where('sessionId').anyOf(sessions.map((s) => s.id)).toArray();
      const items = await db.items.where('inventoryId').equals(inventoryId).toArray();
      const listed = (await db.locations.where('inventoryId').equals(inventoryId).toArray()).map((l) => l.code);
      const names = new Map(items.map((i) => [i.key, i.name]));
      for (const s of sessions) for (const [k, v] of Object.entries(s.localItems)) if (v.name && !names.has(k)) names.set(k, v.name);
      const rep = buildReport(sessions, entries, new Map(items.map((i) => [i.key, i.abc])), listed);
      setSel(new Set(rep.recount.map((r) => r.code)));
      setD({ inv, sessions: new Map(sessions.map((s) => [s.id, s])), entries, rep, names });
    })();
  }, [inventoryId]);

  if (blind) return <Screen title="Raport różnic" back={`#/inv/${inventoryId}`}><div className="banner warn">Na tym urządzeniu trwa sesja rundy 2 (na ślepo). Raport będzie dostępny po jej zamknięciu (LCZ-3).</div></Screen>;
  if (!d) return <Screen title="Raport różnic" back={`#/xray/${inventoryId}`}>Ładowanie…</Screen>;
  const { rep, names } = d;
  const nm = (k: string) => `${k}${names.get(k) ? ` ${names.get(k)}` : ''}`;
  const status = entryStatus(d.entries);

  /** „Dotknięcie pozycji pokazuje pełną historię wpisów” — every session and round, every status. */
  const history = (itemKey: string) => {
    const es = d.entries.filter((e) => e.itemKey === itemKey && !e.kind).sort((a, b) => a.ts.localeCompare(b.ts));
    void ask({
      title: `Historia: ${nm(itemKey)}`,
      text: (
        <ul className="hist" data-testid="history">
          {es.map((e) => {
            const s = d.sessions.get(e.sessionId);
            return (
              <li key={e.id}>
                <b>{e.locationCode}</b> · {qtyText(e)} · {METHOD_LABEL[e.method]} <span className="tag">{status.get(e.id)}</span>
                <div className="small muted">{localTime(e.ts)} · runda {s?.round} · {s?.person} · {s?.deviceName}{e.reason ? ` · powód: ${e.reason}` : ''}{e.owner !== 'zakład' ? ` · ${e.owner}` : ''}</div>
              </li>
            );
          })}
        </ul>
      ),
    });
  };
  const item = (k: string) => <button className="link" onClick={() => history(k)}>{nm(k)}</button>;
  const section = (title: string, n: number, body: ReactNode, id: string) => (
    <section className="card" data-testid={id}>
      <h2>{title} <span className="tag">{n}</span></h2>
      {n ? body : <div className="small muted">brak</div>}
    </section>
  );

  const exportRound2 = async () => {
    const codes = [...sel].sort();
    if (!codes.length) return info('Lista jest pusta');
    const { text, sha256, filename } = await exportPackage(inventoryId, codes);
    try {
      await share(text, filename, 'application/json');
      await info('Pakiet rundy 2 gotowy', <>Plik {filename}: {codes.length} lokalizacji, bez kodów i ilości z rundy 1.<br />SHA-256: <span className="mono small break">{sha256}</span></>);
    } catch (e) {
      await info('Nie udostępniono', (e as Error).message);
    }
  };

  const r1 = [...d.sessions.values()].filter((s) => s.round === 1).length, r2 = d.sessions.size - r1;
  return (
    <Screen title="Raport różnic" back={`#/xray/${inventoryId}`}>
      <div className="small muted">{d.inv.name} · sesje rundy 1: {r1}, rundy 2: {r2} · wpisów: {d.entries.length}. Szacunków nie rozstrzyga aplikacja — decyzja należy do komisji.</div>

      <section className="card" data-testid="recount">
        <h2>Lista lokalizacji do ponownego liczenia <span className="tag">{sel.size}</span></h2>
        <div className="small muted">Całe lokalizacje, bez kodów i ilości. Lokalizacje z u „nieokreśloną” są na liście zawsze.</div>
        {rep.recount.map((r) => (
          <label className="check-inline" key={r.code}>
            <input type="checkbox" checked={sel.has(r.code)} disabled={r.locked} onChange={(e) => {
              const n = new Set(sel);
              if (e.target.checked) n.add(r.code);
              else n.delete(r.code);
              setSel(n);
            }} />
            <span><b>{r.code}</b> <span className="small muted">{r.reasons.join(', ')}</span></span>
          </label>
        ))}
        <button className="primary wide" disabled={!sel.size} onClick={() => void exportRound2()}>Eksportuj pakiet rundy 2 ({sel.size} lokalizacji)</button>
      </section>

      {section('Różnice runda 1 / runda 2', rep.diffs.length, (
        <ul className="rows">
          {rep.diffs.map((x, i) => (
            <li key={i} className={x.verdict === 'zgodne' ? '' : 'err'}>
              <b>{x.locationCode}</b> · {item(x.itemKey)}{x.owner !== 'zakład' ? ` · ${x.owner}` : ''}
              <div className="small">R1: {x.r1 ? sumText(x.r1) : '—'} · R2: {x.r2 ? sumText(x.r2) : '—'} · Δ = {fmt(x.delta)}{x.limit !== null ? ` (granica ${fmt(x.limit.toFixed(1))})` : ''}</div>
              <span className={`tag ${x.verdict === 'zgodne' ? '' : 'err'}`}>{x.verdict}</span>{x.unverified && <span className="tag warn">niezweryfikowane</span>}
            </li>
          ))}
        </ul>
      ), 'diffs')}

      {section('Konflikty unikalnych ID', rep.idConflicts.length, (
        <ul className="rows">{rep.idConflicts.map((c, i) => <li key={i}>runda {c.round} · {item(c.itemKey)} · <b>{c.uniqueId}</b> · {c.entries.map((e) => e.locationCode).join(', ')}</li>)}</ul>
      ), 'conflicts')}
      {section('Lokalizacje policzone w jednej rundzie przez dwie sesje', rep.twoSessions.length, (
        <ul className="rows">{rep.twoSessions.map((c, i) => <li key={i}>runda {c.round} · <b>{c.locationCode}</b> · {c.sessionIds.map((id) => d.sessions.get(id)?.person).join(', ')}</li>)}</ul>
      ), 'two-sessions')}
      {section('Szacunki według U (malejąco) i ich udział w ilości', rep.estimates.length, (
        <ul className="rows">{rep.estimates.map((x, i) => <li key={i}>{item(x.itemKey)} · {sumText(x)} · szacunki: {Math.round(x.share * 100)}% ilości</li>)}</ul>
      ), 'estimates')}
      {section('Pozycje z u „nieokreśloną”', rep.undetermined.length, (
        <ul className="rows">{rep.undetermined.map((e) => <li key={e.id}><b>{e.locationCode}</b> · {item(e.itemKey)} · {qtyText(e)}</li>)}</ul>
      ), 'undetermined')}
      {section('Klasa A: szacunek albo bez rundy 2', rep.classA.length, (
        <ul className="rows">{rep.classA.map((c) => <li key={c.itemKey}>{item(c.itemKey)} · {c.reasons.join(', ')} · {c.locations.join(', ')}</li>)}</ul>
      ), 'class-a')}
      {section('Lokalizacje niepoliczone (wobec listy)', rep.uncounted.length, <div>{rep.uncounted.join(', ')}</div>, 'uncounted')}
      {section('Lokalizacje zakończone jako puste', rep.empty.length, <div>{rep.empty.join(', ')}</div>, 'empty')}
      {section('Kody nieznane', rep.unknown.length, (
        <ul className="rows">{rep.unknown.map((e) => <li key={e.id}><b>{e.locationCode}</b> · {item(e.itemKey)} · {qtyText(e)}{e.note ? ` · ${e.note}` : ''}</li>)}</ul>
      ), 'unknown')}
      {section('Anomalie (ponad 10 × mediana wpisów pozycji)', rep.anomalies.length, (
        <ul className="rows">{rep.anomalies.map((a) => <li key={a.entry.id}><b>{a.entry.locationCode}</b> · {item(a.entry.itemKey)} · {qtyText(a.entry)} · mediana {fmt(a.median)}</li>)}</ul>
      ), 'anomalies')}
      {section('Wpisy skorygowane, zastąpione i cofnięte', rep.changed.length, (
        <ul className="rows">{rep.changed.map((c) => <li key={c.entry.id}><b>{c.entry.locationCode}</b> · {item(c.entry.itemKey)} · {qtyText(c.entry)} <span className="tag warn">{c.status}</span></li>)}</ul>
      ), 'changed')}
    </Screen>
  );
}

/** XR: the X-ray tab with its four views. XR-2, XR-3 and XR-4 work inside this device's open session. */
export function Xray({ inventoryId }: { inventoryId: string }) {
  const [open, setOpen] = useState<Session | undefined | null>(null);
  const app = useApp();
  useEffect(() => void db.sessions.where('inventoryId').equals(inventoryId).filter((s) => s.status === 'open' && s.deviceId === app.settings.deviceId).first().then(setOpen), [inventoryId, app.settings.deviceId]);
  return (
    <Screen title="X-ray" back={`#/inv/${inventoryId}`}>
      <button className="wide row" onClick={() => go(`#/report/${inventoryId}`)}><b>Raport różnic i lista do ponownego liczenia</b><span className="small muted">XR-1: scalone sesje, runda 1 wobec rundy 2, konflikty, szacunki, anomalie</span></button>
      <button className="wide row" disabled={open === null} onClick={() => (open ? go(`#/vision/${open.id}`) : void info('Najpierw rozpocznij sesję', 'Statusy dotyczą wpisów sesji: Spis → Nowa sesja.'))}>
        <b>Statusy w kamerze i tryb seryjny</b><span className="small muted">XR-2: wiele kodów w kadrze; zielony — policzony w tej sesji, czerwony — konflikt, szary — niepoliczony; tryb seryjny zatwierdza listę jednym dotknięciem</span>
      </button>
      <button className="wide row" disabled={open === null} onClick={() => (open ? go(`#/count/${open.id}/rtg`) : void info('Najpierw rozpocznij sesję', 'Licznik RTG działa w sesji liczenia: Spis → Nowa sesja.'))}>
        <b>Licznik RTG</b><span className="small muted">XR-3: skan etykiety rolki → wynik licznika (wpis albo skan wydruku); z pomiarem D powstaje punkt kalibracji</span>
      </button>
      <button className="wide row" disabled={open === null} onClick={() => (open ? go(`#/count/${open.id}/photo`) : void info('Najpierw rozpocznij sesję', 'Liczenie ze zdjęcia działa w sesji liczenia: Spis → Nowa sesja.'))}>
        <b>Liczenie ze zdjęcia</b><span className="small muted">XR-4: znaczniki stawia człowiek; detekcja tylko podpowiada, zlepione obiekty na żółto; miniatura zostaje jako dowód</span>
      </button>
    </Screen>
  );
}
