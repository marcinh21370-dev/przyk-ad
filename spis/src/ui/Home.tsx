import { useEffect, useState } from 'react';
import type { Inventory, Session } from '../types';
import { db, nowIso, openSession, uuid } from '../db';
import { importPackage, importSessions } from '../data/io';
import { decodeText } from '../core/csv';
import { ask, go, info, Screen, useApp } from './common';
import { QrScan } from './JoinCode';
import { applyUpdate, useUpdateReady } from './update';

export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** DAN-3: on iOS data created in a Safari tab does not reach the home-screen app and may be evicted. */
export const iosTab = () => isIos() && !standalone();

export function IosInstall() {
  return (
    <div className="banner warn" data-testid="ios-install">
      <b>Zainstaluj aplikację przed spisem.</b> W Safari dotknij <b>Udostępnij</b> (kwadrat ze strzałką) → <b>Do ekranu początkowego</b> → <b>Dodaj</b>, potem otwórz „Spis” z ekranu początkowego.
      Dane z tej karty nie przechodzą do aplikacji, a w samej karcie mogą zniknąć po kilku dniach nieużywania.
    </div>
  );
}

const emptyInv = { name: '', area: '', cutoff: '', team: '', responsible: '' };

export function Home() {
  const { persisted, settings } = useApp();
  const [invs, setInvs] = useState<Inventory[]>([]);
  const [open, setOpen] = useState<{ s: Session; inv?: Inventory } | null>(null);
  const [form, setForm] = useState<typeof emptyInv | null>(null);
  const update = useUpdateReady();
  const blocked = iosTab();

  useEffect(() => {
    void (async () => {
      setInvs((await db.inventories.toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      const s = await openSession();
      setOpen(s ? { s, inv: await db.inventories.get(s.inventoryId) } : null);
    })();
  }, []);

  const create = async () => {
    if (!form?.name.trim()) return info('Podaj nazwę spisu');
    const inv: Inventory = {
      ...form, name: form.name.trim(), id: uuid(), createdAt: nowIso(), coordinator: true, itemCount: 0, locationCount: 0,
      // ZAŁOŻENIE: prefiks lokalizacji „L-” jak w przykładzie z P5; koordynator zmienia go w ustawieniach spisu.
      config: { locationPrefix: 'L-', assetPrefix: '', xrayDelta: '', uD: '1', scales: [], reelTypes: [] },
    };
    await db.inventories.add(inv);
    go(`#/inv/${inv.id}`);
  };

  const joinDialog = () => ask({
    title: 'Dołącz do spisu',
    text: 'Na telefonie koordynatora: spis → „Generuj kod”. Zeskanuj kod tutaj.',
    render: (done) => (
      <>
        <QrScan onText={(t) => { done('x'); void joinText(t); }} />
        <p className="hint">Bez aparatu: plik od koordynatora.</p>
        <div className="row2">
          <label className="button">Plik pakietu<input type="file" accept=".json,application/json" hidden data-testid="home-file-package" onChange={(e) => { done('x'); void join(e.target.files?.[0]); }} /></label>
          <label className="button">Przywróć sesje (JSON)<input type="file" accept=".json,application/json" multiple hidden data-testid="home-file-sessions" onChange={(e) => { const f = e.target.files; done('x'); void importJson(f); }} /></label>
        </div>
      </>
    ),
    buttons: [{ id: 'x', label: 'Anuluj' }],
  });

  const join = async (f: File | undefined) => f && joinText(decodeText(await f.arrayBuffer()));
  const joinText = async (text: string) => {
    try {
      const inv = await importPackage(text);
      go(`#/inv/${inv.id}`);
    } catch (e) {
      await info('Nie wczytano pakietu', (e as Error).message);
    }
  };

  const importJson = async (files: FileList | null) => {
    let last: string | undefined;
    const lines: string[] = [];
    for (const f of [...(files ?? [])]) {
      try {
        const r = await importSessions(decodeText(await f.arrayBuffer()), settings.deviceId);
        last = r.inventory.id;
        lines.push(`${f.name}: ${r.created ? `nowy spis „${r.inventory.name}” (bez kartoteki — wczytaj pakiet), ` : ''}sesje ${r.sessions}, nowe wpisy ${r.entries}, już były ${r.known}`);
      } catch (e) {
        lines.push(`${f.name}: ${(e as Error).message}`);
      }
    }
    await info('Import sesji', <>{lines.map((l, i) => <div key={i}>{l}</div>)}</>);
    if (last) go(`#/inv/${last}`);
  };

  return (
    <Screen title="Spis" actions={<button className="plain" onClick={() => go('#/settings')}>Ustawienia</button>}>
      {blocked && <IosInstall />}
      {persisted === false && !blocked && (
        <div className="banner warn">Przeglądarka nie potwierdziła trwałego zapisu. Zainstaluj aplikację (menu przeglądarki → „Zainstaluj aplikację” / „Dodaj do ekranu głównego”) i rób kopie (eksport JSON).</div>
      )}
      {update && !open && (
        <div className="banner">
          Dostępna nowa wersja aplikacji. <button className="primary" onClick={() => void applyUpdate()}>Zainstaluj i uruchom ponownie</button>
        </div>
      )}
      {open && (
        <button className="primary wide big" onClick={() => go(`#/count/${open.s.id}`)} data-testid="resume">
          Wróć do sesji: {open.inv?.name} · {open.s.person}
        </button>
      )}

      <h2>Spisy na tym urządzeniu</h2>
      {!invs.length && <p className="muted">Brak. Koordynator zakłada spis; pozostałe urządzenia dołączają pakietem od koordynatora.</p>}
      <ul className="list">
        {invs.map((i) => (
          <li key={i.id}>
            <button className="row" onClick={() => go(`#/inv/${i.id}`)}>
              <b>{i.name}</b>
              <span className="small muted">{[i.area, i.cutoff && `cut-off ${i.cutoff.replace('T', ' ')}`, i.coordinator ? 'koordynator' : 'z pakietu'].filter(Boolean).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>

      {!blocked && (form ? (
        <div className="card">
          <h2>Nowy spis (koordynator)</h2>
          {([['name', 'Nazwa spisu'], ['area', 'Pole spisowe'], ['team', 'Zespół spisowy'], ['responsible', 'Osoba materialnie odpowiedzialna']] as const).map(([k, l]) => (
            <label className="field" key={k}><span>{l}</span><input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>
          ))}
          <label className="field"><span>Cut-off (zamrożenie ruchów)</span><input type="datetime-local" value={form.cutoff} onChange={(e) => setForm({ ...form, cutoff: e.target.value })} /></label>
          <div className="row2">
            <button onClick={() => setForm(null)}>Anuluj</button>
            <button className="primary" onClick={() => void create()}>Załóż spis</button>
          </div>
        </div>
      ) : (
        <div className="row2">
          <button onClick={() => setForm(emptyInv)}>Nowy spis (koordynator)</button>
          <button onClick={() => void joinDialog()}>Dołącz do spisu (kod)</button>
        </div>
      ))}


      <h2>Narzędzia</h2>
      <div className="row2">
        <button onClick={() => go('#/db')}>Baza danych</button>
        <button onClick={() => go('#/diag')}>Diagnostyka skanera</button>
        <a className="button" href="./kody-testowe.html" target="_blank" rel="noopener">Kody testowe (druk)</a>
      </div>
      <p className="small muted">Dane zostają na tym urządzeniu. Bez kont, bez analityki, bez połączeń z serwerami.</p>
    </Screen>
  );
}
