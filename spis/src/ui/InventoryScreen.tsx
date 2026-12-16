import { useEffect, useState } from 'react';
import type { Inventory, InventoryConfig, Scale, Session } from '../types';
import { blindSession, db, nowIso, openSession, uuid } from '../db';
import { parseAliases, parseItems, parseLocations, type ImportReport } from '../data/master';
import { exportPackage, importPackage, importSessions, localTime, share } from '../data/io';
import { decodeText } from '../core/csv';
import { div, parseDecimal, pl, q, toDecimal } from '../core/qty';
import { ask, confirm, go, info, Screen, useApp } from './common';
import { QrShow } from './JoinCode';
import { toChunks } from '../data/qr';
import { IosInstall, iosTab } from './Home';
import { applyUpdate, updateReady } from './update';

const MODES: [Session['mode'], string][] = [['b', 'Skan, potem ilość'], ['a', 'Każdy skan = +1'], ['c', 'Licznik +1 / −1 / +10']];

function Report({ title, r }: { title: string; r: ImportReport }) {
  return (
    <div className={`card ${r.errors.length ? 'err' : ''}`} data-testid="import-report">
      <b>{title}: {r.errors.length ? 'NIE zaimportowano' : `zaimportowano ${r.ok}`}</b>
      {r.errors.slice(0, 20).map((e, i) => <div key={i} className="small err-text">{e}</div>)}
      {r.errors.length > 20 && <div className="small">…i {r.errors.length - 20} kolejnych błędów</div>}
      {r.warnings.map((w, i) => <div key={i} className="small warn-text">{w}</div>)}
    </div>
  );
}

const pct = (frac: string) => (frac ? pl(toDecimal(div(parseDecimal(frac), q(1n, 100n)))!) : '');

export function InventoryScreen({ inventoryId }: { inventoryId: string }) {
  const app = useApp();
  const [inv, setInv] = useState<Inventory | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [report, setReport] = useState<{ title: string; r: ImportReport } | null>(null);
  const [cfg, setCfg] = useState<InventoryConfig & { deltaPct: string } | null>(null);
  const [person, setPerson] = useState('');
  const [mode, setMode] = useState<Session['mode']>('b');
  const [round, setRound] = useState<1 | 2>(1);
  const [blind, setBlind] = useState<Session | undefined>();

  const load = async () => {
    const i = await db.inventories.get(inventoryId);
    if (!i) return go('#/');
    setInv(i);
    setCfg({ ...i.config, deltaPct: pct(i.config.xrayDelta) });
    if (i.round2Locations?.length && !i.coordinator) setRound(2);
    const b = await blindSession(inventoryId);
    setBlind(b);
    const all = (await db.sessions.where('inventoryId').equals(inventoryId).toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    setSessions(b ? all.filter((x) => x.id === b.id) : all);
  };
  useEffect(() => void load(), [inventoryId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!inv || !cfg) return <Screen title="Spis" back="#/">Ładowanie…</Screen>;

  const readFile = async (f: File | undefined) => (f ? decodeText(await f.arrayBuffer()) : null);

  const importItems = async (f?: File) => {
    const text = await readFile(f);
    if (text === null) return;
    const { items, report: r } = parseItems(text, inv.id);
    if (!r.errors.length) {
      if (inv.itemCount && !(await confirm('Zastąpić kartotekę?', `Obecna kartoteka (${inv.itemCount} poz.) i jej aliasy zostaną zastąpione. Aliasy wczytaj ponownie.`, 'Zastąp'))) return;
      await db.transaction('rw', [db.items, db.inventories], async () => {
        await db.items.where('inventoryId').equals(inv.id).delete();
        await db.items.bulkAdd(items);
        await db.inventories.update(inv.id, { itemCount: items.length });
      });
      if (inv.itemCount) r.warnings.push('Aliasy wyczyszczone — wczytaj ponownie aliasy.csv');
    }
    setReport({ title: 'Kartoteka', r });
    await load();
  };

  const importAliases = async (f?: File) => {
    const text = await readFile(f);
    if (text === null) return;
    const items = await db.items.where('inventoryId').equals(inv.id).toArray();
    if (!items.length) return info('Najpierw kartoteka', 'Aliasy wskazują indeksy z kartoteki — wczytaj najpierw kartoteka.csv.');
    const r = parseAliases(text, items);
    if (!r.errors.length) await db.items.bulkPut(items);
    setReport({ title: 'Aliasy', r });
  };

  const importLocations = async (f?: File) => {
    const text = await readFile(f);
    if (text === null) return;
    const { locations, report: r } = parseLocations(text, inv.id);
    if (!r.errors.length) {
      await db.transaction('rw', [db.locations, db.inventories], async () => {
        await db.locations.where('inventoryId').equals(inv.id).delete();
        await db.locations.bulkAdd(locations);
        await db.inventories.update(inv.id, { locationCount: locations.length });
      });
    }
    setReport({ title: 'Lokalizacje', r });
    await load();
  };

  const saveCfg = async () => {
    const { deltaPct, ...c } = cfg;
    let xrayDelta = '';
    try {
      if (deltaPct.trim()) xrayDelta = toDecimal(div(parseDecimal(deltaPct), q(100n)))!;
      if (c.uD.trim()) parseDecimal(c.uD);
      for (const t of c.reelTypes) if (!t.name.trim() || Number(parseDecimal(t.hub).n) <= 0) throw new Error(`Typ rolki „${t.name}”: podaj nazwę i średnicę piasty`);
      for (const w of c.scales) {
        if (!w.name.trim() || parseDecimal(w.d).n <= 0n) throw new Error(`Waga „${w.name}”: podaj nazwę i działkę d`);
        if (w.u?.trim() && parseDecimal(w.u).n <= 0n) throw new Error(`Waga „${w.name}”: niepewność u musi być dodatnia`);
      }
    } catch (e) {
      return info('Błędne ustawienia', (e as Error).message);
    }
    const config: InventoryConfig = { ...c, locationPrefix: c.locationPrefix.trim().toUpperCase(), assetPrefix: c.assetPrefix.trim().toUpperCase(), xrayDelta, uD: c.uD.trim().replace(',', '.') || '1', reelTypes: c.reelTypes.map((t) => ({ ...t, hub: t.hub.replace(',', '.') })),
      scales: c.scales.map((w) => ({ ...w, d: w.d.replace(',', '.'), u: w.u?.trim() ? w.u.replace(',', '.') : undefined })) };
    await db.inventories.update(inv.id, { config });
    await info('Zapisano ustawienia spisu', 'Urządzenia dołączone wcześniej potrzebują nowego pakietu.');
    await load();
  };

  const sharePackage = async () => {
    const { text, sha256, filename } = await exportPackage(inv.id);
    try {
      await share(text, filename, 'application/json');
      await info('Pakiet spisu gotowy', <>Plik {filename}<br />SHA-256: <span className="mono small break">{sha256}</span><br />Pakiet zawiera kartotekę, aliasy, lokalizacje i ustawienia — bez żadnych wpisów.</>);
    } catch (e) {
      await info('Nie udostępniono', (e as Error).message);
    }
  };

  const showCode = async () => {
    const chunks = toChunks((await exportPackage(inv.id, undefined, true)).text);
    await ask({ title: 'Kod dołączenia do spisu', text: 'Pracownik: ekran główny → „Dołącz do spisu (kod)” → skieruj aparat na ten kod. Kod zawiera kartotekę, lokalizacje, regały i wzorce (bez zdjęć) — bez żadnych wpisów.',
      render: () => <QrShow chunks={chunks} />, buttons: [{ id: 'x', label: 'Zamknij', kind: 'primary' }] });
  };

  const removeInventory = async () => {
    if (!(await confirm(`Usunąć spis „${inv.name}”?`, 'Usuwa z tego telefonu spis, jego sesje i wszystkie wpisy. Tego nie da się cofnąć — jeśli wpisy są potrzebne, najpierw wyeksportuj JSON.', 'Usuń spis', true))) return;
    const ids = (await db.sessions.where('inventoryId').equals(inv.id).toArray()).map((x) => x.id);
    await db.transaction('rw', [db.inventories, db.sessions, db.items, db.locations, db.profile, db.entries, db.photos], async () => {
      await db.entries.where('sessionId').anyOf(ids).delete();
      await db.photos.where('sessionId').anyOf(ids).delete();
      await db.profile.where('inventoryId').equals(inv.id).delete();
      await db.items.where('inventoryId').equals(inv.id).delete();
      await db.locations.where('inventoryId').equals(inv.id).delete();
      await db.sessions.where('inventoryId').equals(inv.id).delete();
      await db.inventories.delete(inv.id);
    });
    go('#/');
  };

  const reloadPackage = async (f?: File) => {
    const text = await readFile(f);
    if (text === null) return;
    try {
      await importPackage(text);
      await info('Wczytano pakiet');
      await load();
    } catch (e) {
      await info('Nie wczytano pakietu', (e as Error).message);
    }
  };

  /** DAN-5: sessions exported on other devices. */
  const importJson = async (files: FileList | null) => {
    const lines: string[] = [];
    for (const f of [...(files ?? [])]) {
      try {
        const r = await importSessions(decodeText(await f.arrayBuffer()), app.settings.deviceId);
        if (r.inventory.id !== inv.id) lines.push(`${f.name}: inny spis („${r.inventory.name}”) — dodano tam`);
        else lines.push(`${f.name}: sesje ${r.sessions}, nowe wpisy ${r.entries}, już były ${r.known}${r.closedSkipped ? `, sesje zamknięte bez zmian: ${r.closedSkipped}` : ''}`);
      } catch (e) {
        lines.push(`${f.name}: ${(e as Error).message}`);
      }
    }
    await info('Import sesji', <>{lines.map((l, i) => <div key={i}>{l}</div>)}</>);
    await load();
  };

  const newSession = async () => {
    if (!person.trim()) return info('Podaj osobę lub zespół');
    const open = await openSession();
    // ZAŁOŻENIE: na jednym urządzeniu najwyżej jedna otwarta sesja (bieżąca lokalizacja i skaner należą do jednej sesji).
    if (open) return info('Na tym urządzeniu jest otwarta sesja', 'Zamknij ją (Podsumowanie → Zamknij sesję) albo wróć do niej z ekranu głównego.');
    if (updateReady() && (await confirm('Dostępna nowa wersja', 'W trakcie sesji aktualizacja jest zablokowana (DAN-8). Zainstalować ją teraz, przed rozpoczęciem sesji?', 'Zainstaluj teraz'))) return applyUpdate();
    const s: Session = {
      id: uuid(), inventoryId: inv.id, round, person: person.trim(), deviceId: app.settings.deviceId, deviceName: app.settings.deviceName,
      status: 'open', createdAt: nowIso(), seed: crypto.getRandomValues(new Uint32Array(1))[0], mode, currentLocation: null, assignments: {}, localItems: {},
    };
    await db.sessions.add(s);
    go(`#/count/${s.id}`);
  };

  const field = (k: 'locationPrefix' | 'assetPrefix' | 'deltaPct' | 'uD', label: string, hint?: string) => (
    <label className="field"><span>{label}</span>
      <input value={cfg[k]} disabled={!inv.coordinator} onChange={(e) => setCfg({ ...cfg, [k]: e.target.value })} />
      {hint && <span className="small muted">{hint}</span>}
    </label>
  );

  return (
    <Screen title={inv.name} back="#/">
      {iosTab() && <IosInstall />}
      <div className="small muted">{[inv.area, inv.cutoff && `cut-off ${inv.cutoff.replace('T', ' ')}`, inv.team && `zespół: ${inv.team}`, inv.responsible && `odpowiedzialny: ${inv.responsible}`].filter(Boolean).join(' · ')}</div>
      <div className="small">Kartoteka: {inv.itemCount || 'brak (kluczem jest kod)'} · lokalizacje: {inv.locationCount || 'brak listy (rozpoznawanie po prefiksie)'} · {inv.coordinator ? 'to urządzenie jest koordynatorem' : 'dołączono pakietem'}</div>

      <div className="row3">
        <button onClick={() => go(`#/xray/${inv.id}`)}>X-ray</button>
        <label className={`button ${blind ? 'disabled' : ''}`}>Importuj sesje (JSON)<input type="file" accept=".json,application/json" multiple hidden disabled={!!blind} onChange={(e) => void importJson(e.target.files).finally(() => (e.target.value = ''))} data-testid="file-sessions" /></label>
        <button onClick={() => go(`#/form/${inv.id}`)}>Formularz papierowy</button>
      </div>
      {blind && <div className="banner warn">Trwa sesja rundy 2 (na ślepo): inne sesje, raport różnic i import są niedostępne do jej zamknięcia (LCZ-3).</div>}

      <h2>Sesje na tym urządzeniu</h2>
      <ul className="list">
        {sessions.map((s) => (
          <li key={s.id}>
            <button className="row" onClick={() => go(s.status === 'open' && s.deviceId === app.settings.deviceId ? `#/count/${s.id}` : `#/summary/${s.id}`)}>
              <b>{s.person} · runda {s.round}</b>
              <span className="small muted">{s.status === 'open' ? 'otwarta' : `zamknięta ${localTime(s.closedAt!)}`} · {localTime(s.createdAt)} · {s.deviceName}{s.deviceId !== app.settings.deviceId ? ' · zaimportowana' : ''}</span>
            </button>
          </li>
        ))}
      </ul>
      {!iosTab() && (
        <div className="card">
          <h2>Nowa sesja</h2>
          <label className="field"><span>Osoba lub zespół liczący</span><input value={person} onChange={(e) => setPerson(e.target.value)} data-testid="person" /></label>
          <div className="field"><span>Runda</span>
            <div className="row2">
              <button className={round === 1 ? 'on' : ''} aria-pressed={round === 1} onClick={() => setRound(1)}>1 — liczenie</button>
              <button className={round === 2 ? 'on' : ''} aria-pressed={round === 2} disabled={!inv.round2Locations?.length} onClick={() => setRound(2)}>2 — kontrola na ślepo</button>
            </div>
            {round === 2 && <span className="small muted">Lista do przeliczenia: {inv.round2Locations?.length} lokalizacji. Liczy inna osoba niż w rundzie 1.</span>}
            {!inv.round2Locations?.length && <span className="small muted">Runda 2 po wczytaniu pakietu rundy 2 (koordynator: X-ray → Raport różnic).</span>}
          </div>
          <div className="field"><span>Tryb liczenia (można zmienić w trakcie)</span>
            <div className="modes">{MODES.map(([m, l]) => <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>{l}</button>)}</div>
          </div>
          <button className="primary wide" onClick={() => void newSession()}>Rozpocznij sesję</button>
        </div>
      )}

      <h2>Dane spisu {inv.coordinator ? '(koordynator)' : ''}</h2>
      {inv.coordinator ? (
        <>
          <p className="small muted">Pliki CSV bez ilości (kartoteka to nie stan księgowy). Separator ; , lub tabulator, kodowanie UTF-8 albo Windows-1250.</p>
          <div className="row3">
            <label className="button">kartoteka.csv<input type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => void importItems(e.target.files?.[0]).finally(() => (e.target.value = ''))} data-testid="file-items" /></label>
            <label className="button">aliasy.csv<input type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => void importAliases(e.target.files?.[0]).finally(() => (e.target.value = ''))} data-testid="file-aliases" /></label>
            <label className="button">lokalizacje.csv<input type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => void importLocations(e.target.files?.[0]).finally(() => (e.target.value = ''))} data-testid="file-locations" /></label>
          </div>
          {report && <Report {...report} />}
          <button className="primary wide" onClick={() => void showCode()} data-testid="gen-code">Generuj kod (dołączanie pracowników)</button>
          <button className="wide" onClick={() => void sharePackage()}>Eksportuj pakiet spisu (plik)</button>
        </>
      ) : (
        <label className="button wide">Wczytaj nowszy pakiet spisu<input type="file" accept=".json,application/json" hidden onChange={(e) => void reloadPackage(e.target.files?.[0])} /></label>
      )}

      <h2>Ustawienia spisu</h2>
      {field('locationPrefix', 'Prefiks etykiet lokalizacji', 'Kod z tym prefiksem to lokalizacja, także spoza listy.')}
      {field('assetPrefix', 'Prefiks numerów inwentarzowych', 'Kod z tym prefiksem to środek trwały (ilość 1, unikalne ID). Puste = tylko z kartoteki (rodzaj „unikalna”).')}
      {field('uD', 'Niepewność pomiaru średnicy u_D [mm]', 'Do pomiaru średnicy rolki (etap 2).')}
      <div className="field"><span>Wagi: działka d i u — niepewność standardowa ze świadectwa wzorcowania (U/2), w jednostce wagi. Bez świadectwa u = d/√6 „z rozdzielczości”.</span>
        {cfg.scales.map((w, i) => {
          const set = (o: Partial<Scale>) => setCfg({ ...cfg, scales: cfg.scales.map((x, j) => (j === i ? { ...x, ...o } : x)) });
          return (
            <div className="row4" key={w.id}>
              <input aria-label="Nazwa wagi" placeholder="nazwa" value={w.name} disabled={!inv.coordinator} onChange={(e) => set({ name: e.target.value })} />
              <select aria-label="Jednostka wagi" value={w.unit} disabled={!inv.coordinator} onChange={(e) => set({ unit: e.target.value as Scale['unit'] })}><option value="kg">kg</option><option value="g">g</option></select>
              <input aria-label="Działka d" placeholder="d" inputMode="decimal" value={w.d} disabled={!inv.coordinator} onChange={(e) => set({ d: e.target.value })} />
              <input aria-label="Niepewność u" placeholder="u (opcj.)" inputMode="decimal" value={w.u ?? ''} disabled={!inv.coordinator} onChange={(e) => set({ u: e.target.value })} />
              {inv.coordinator && <button onClick={() => setCfg({ ...cfg, scales: cfg.scales.filter((_, j) => j !== i) })}>Usuń</button>}
            </div>
          );
        })}
        {inv.coordinator && <button onClick={() => setCfg({ ...cfg, scales: [...cfg.scales, { id: uuid(), name: '', unit: 'kg', d: '' }] })}>Dodaj wagę</button>}
      </div>
      <div className="field"><span>Typy rolek (średnica piasty d_p — zmierz ją)</span>
        {cfg.reelTypes.map((t, i) => (
          <div className="row3" key={t.id}>
            <input aria-label="Nazwa typu" placeholder="np. 7″" value={t.name} disabled={!inv.coordinator} onChange={(e) => setCfg({ ...cfg, reelTypes: cfg.reelTypes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            <input aria-label="Piasta mm" placeholder="piasta mm" inputMode="decimal" value={t.hub} disabled={!inv.coordinator} onChange={(e) => setCfg({ ...cfg, reelTypes: cfg.reelTypes.map((x, j) => (j === i ? { ...x, hub: e.target.value } : x)) })} />
            {inv.coordinator && <button onClick={() => setCfg({ ...cfg, reelTypes: cfg.reelTypes.filter((_, j) => j !== i) })}>Usuń</button>}
          </div>
        ))}
        {inv.coordinator && <button onClick={() => setCfg({ ...cfg, reelTypes: [...cfg.reelTypes, { id: uuid(), name: '', hub: '' }] })}>Dodaj typ rolki</button>}
      </div>
      {inv.coordinator && <button className="primary wide" onClick={() => void saveCfg()}>Zapisz ustawienia spisu</button>}
      <button className="danger wide" onClick={() => void removeInventory()}>Usuń spis z tego telefonu</button>
    </Screen>
  );
}
