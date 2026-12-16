import { useEffect, useState } from 'react';
import type { CartonPattern, Rack, Tare } from '../types';
import { parseDecimal, pl } from '../core/qty';
import { db, nowIso, uuid } from '../db';
import { classify, labelOf } from '../core/scan';
import { lookupKey } from '../core/gtin';
import { Camera } from './Camera';
import { getDetector } from '../camera';
import { thumbnail } from './PhotoCount';
import { PartsList, patternMassG } from './Patterns';
import { ask, confirm, go, info, Screen, useApp, useScan } from './common';
import { feedback } from './feedback';

/** Asks for a new tare (name + grams) and saves it to the list. */
export async function addTare(): Promise<Tare | undefined> {
  const a = await ask({ title: 'Nowa tara', input: { label: 'Nazwa', placeholder: 'np. karton 60×40' }, buttons: [{ id: 'no', label: 'Anuluj' }, { id: 'ok', label: 'Dalej', kind: 'primary' }] });
  const name = a.value?.trim();
  if (a.id !== 'ok' || !name) return;
  if (await db.tares.where('name').equals(name).count()) return void info('Taka tara już jest', name);
  const b = await ask({ title: `Tara „${name}”`, input: { label: 'Masa pustego opakowania [g]', placeholder: 'np. 247,6' }, buttons: [{ id: 'no', label: 'Anuluj' }, { id: 'ok', label: 'Zapisz', kind: 'primary' }] });
  if (b.id !== 'ok') return;
  const grams = (b.value ?? '').trim().replace(',', '.');
  let ok = false;
  try { ok = parseDecimal(grams).n > 0n; } catch { /* not a number */ }
  if (!ok) return void info('Tara: liczba gramów większa od 0', b.value);
  const t: Tare = { id: uuid(), name, grams, updatedAt: nowIso() };
  await db.tares.add(t);
  return t;
}

const SEED = ['Regał 1', 'Regał 2', 'Regał 3', 'Regał 4', 'Regał 5'];

/** The protected database: racks with the labels that belong on them, and carton patterns. Counting only reads it. */
export function Database() {
  const [racks, setRacks] = useState<Rack[]>([]);
  const [tares, setTares] = useState<Tare[]>([]);
  const load = async () => {
    setRacks((await db.racks.toArray()).sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true })));
    setTares((await db.tares.toArray()).sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true })));
  };
  useEffect(() => {
    void (async () => {
      // First visit: the racks of this warehouse; deleting them later does not bring them back.
      if (!(await db.kv.get('racksSeeded'))) {
        if (!(await db.racks.count())) await db.racks.bulkAdd(SEED.map((name) => ({ id: uuid(), name, codes: [], names: {}, updatedAt: nowIso() })));
        await db.kv.put({ key: 'racksSeeded', value: true });
      }
      await load();
    })();
  }, []);

  const add = async () => {
    const a = await ask({ title: 'Nowy regał', input: { label: 'Nazwa', placeholder: `Regał ${racks.length + 1}` }, buttons: [{ id: 'no', label: 'Anuluj' }, { id: 'ok', label: 'Dodaj', kind: 'primary' }] });
    const name = a.value?.trim();
    if (a.id !== 'ok' || !name) return;
    if (await db.racks.where('name').equals(name).count()) return info('Taki regał już jest');
    const r: Rack = { id: uuid(), name, codes: [], names: {}, updatedAt: nowIso() };
    await db.racks.add(r);
    go(`#/db/${r.id}`);
  };

  return (
    <Screen title="Baza danych" back="#/">
      <p className="hint">Baza jest chroniona: zmieniasz ją tylko tutaj. Przy liczeniu aplikacja z niej korzysta, ale jej nie zmienia.</p>
      <h2>Regały</h2>
      <p className="hint">Do regału przypinasz etykiety (kody) rzeczy, które na nim leżą. Przy liczeniu skan rzeczy z innego regału da błąd i podpowie właściwy regał.</p>
      <ul className="list">
        {racks.map((r) => (
          <li key={r.id}>
            <button className="row" onClick={() => go(`#/db/${r.id}`)} data-testid="rack-row">
              <b>{r.name}</b>
              <span className="small muted">{r.codes.length ? `${r.codes.length} etykiet(y)` : 'bez etykiet'}</span>
            </button>
          </li>
        ))}
      </ul>
      <button className="wide" onClick={() => void add()}>Dodaj regał</button>
      <h2>Folder etykiet</h2>
      <button className="wide" onClick={() => go('#/patterns')}>Folder etykiet (zdjęcia, sztuki, MasaR, tara)</button>
      <h2>Tary</h2>
      <p className="hint">Masy pustych opakowań. Przy ważeniu wybiera się je z listy.</p>
      <ul className="rows" data-testid="tares">
        {tares.map((t) => (
          <li key={t.id}>{t.name} — <b>{pl(t.grams)} g</b> <button className="link" onClick={() => void (async () => { if (await confirm(`Usunąć tarę „${t.name}”?`, 'Zapisane wpisy się nie zmienią.', 'Usuń', true)) { await db.tares.delete(t.id); await load(); } })()}>usuń</button></li>
        ))}
      </ul>
      <button className="wide" onClick={() => void addTare().then(load)}>Dodaj tarę</button>
    </Screen>
  );
}

/** One rack: the codes that belong on it — from carton patterns, typed or scanned. A code belongs to one rack only. */
export function RackEdit({ rackId }: { rackId: string }) {
  const app = useApp();
  const [rack, setRack] = useState<Rack | null>(null);
  const [patterns, setPatterns] = useState<CartonPattern[]>([]);
  const [owners, setOwners] = useState(new Map<string, string>());
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState('');

  /** Photo of a label (camera or file): thumbnail kept, the code read from it when visible. */
  const readPhoto = async (f?: File) => {
    if (!f) return;
    try {
      const img = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const t = await thumbnail(img);
      const found = await (await getDetector()).detect(img).catch(() => []);
      return { dataUrl: t.dataUrl, code: (found.find((x) => /^\d{8,14}$/.test(x.rawValue)) ?? found[0])?.rawValue };
    } catch (e) {
      await info('Nie odczytano zdjęcia', (e as Error).message);
    }
  };
  const addPhoto = async (f?: File) => {
    const r = await readPhoto(f);
    if (!r) return;
    setPhoto(r.dataUrl);
    if (r.code && !code) setCode(r.code);
    else if (!r.code && !code) await info('Nie odczytano kodu ze zdjęcia', 'Wpisz kod ręcznie (cyfry pod kodem kreskowym).');
  };
  const setLabelPhoto = async (c: string, f?: File) => {
    const r = await readPhoto(f);
    if (!r || !rack) return;
    await db.racks.update(rack.id, { photos: { ...rack.photos, [c]: r.dataUrl }, updatedAt: nowIso() });
    await load();
  };
  const preview = async (c: string) => {
    const r = await db.racks.get(rackId); // fresh: the preview reopens after a photo is added
    const pt = patterns.find((x) => x.code === c);
    const img = r?.photos?.[c] ?? pt?.photo;
    const file = (label: string, capture: boolean) => (
      <label className="button">{label}<input type="file" accept="image/*" capture={capture ? 'environment' : undefined} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void setLabelPhoto(c, f).then(() => preview(c)); }} /></label>
    );
    void ask({
      title: r?.names[c] ?? pt?.name ?? c,
      render: () => (
        <div data-testid="label-preview">
          {img ? <img className="evidence" src={img} alt="Zdjęcie etykiety" /> : <p className="muted small">Brak zdjęcia etykiety.</p>}
          <p className="mono">{c}</p>
          {pt && <p className="small">{[pt.name, pt.pcs > 0 && `${pt.pcs} szt.`, pt.unitMassG && `MasaR ${pl(patternMassG(pt))} g`].filter(Boolean).join(' · ')}</p>}
          <PartsList parts={pt?.parts} />
          <div className="row2">{file(img ? 'Zmień zdjęcie' : 'Zrób zdjęcie', true)}{file('Wybierz plik', false)}</div>
        </div>
      ),
      buttons: [{ id: 'x', label: 'Zamknij', kind: 'primary' }],
    });
  };
  const load = async () => {
    const r = await db.racks.get(rackId);
    if (!r) return go('#/db');
    setRack(r);
    setPatterns((await db.patterns.toArray()).sort((a, b) => a.name.localeCompare(b.name)));
    const m = new Map<string, string>();
    for (const o of await db.racks.toArray()) if (o.id !== rackId) for (const c of o.codes) m.set(c, o.name);
    setOwners(m);
  };
  useEffect(() => void load(), [rackId]); // eslint-disable-line react-hooks/exhaustive-deps

  const attach = async (raw: string, label?: string, pic?: string) => {
    const c = lookupKey(raw);
    if (!c || !rack) return;
    if (rack.codes.includes(c)) return info('Ta etykieta już jest na tym regale');
    const other = await db.racks.where('codes').equals(c).first();
    if (other && !(await confirm('Kod jest na innym regale', `${c} należy do „${other.name}”. Przenieść na „${rack.name}”?`, 'Przenieś'))) return;
    await db.transaction('rw', db.racks, async () => {
      if (other) await db.racks.update(other.id, { codes: other.codes.filter((x) => x !== c), updatedAt: nowIso() });
      const img = pic ?? other?.photos?.[c];
      await db.racks.update(rack.id, { codes: [...rack.codes, c], names: label ? { ...rack.names, [c]: label } : rack.names, photos: img ? { ...rack.photos, [c]: img } : rack.photos, updatedAt: nowIso() });
    });
    feedback('ok');
    setCode('');
    setName('');
    setPhoto('');
    await load();
  };
  const detach = async (c: string) => {
    if (!rack) return;
    const { [c]: _, ...names } = rack.names;
    const { [c]: _p, ...photos } = rack.photos ?? {};
    await db.racks.update(rack.id, { codes: rack.codes.filter((x) => x !== c), names, photos, updatedAt: nowIso() });
    await load();
  };
  const rename = async () => {
    const a = await ask({ title: 'Zmień nazwę regału', input: { label: 'Nazwa', value: rack!.name }, buttons: [{ id: 'no', label: 'Anuluj' }, { id: 'ok', label: 'Zapisz', kind: 'primary' }] });
    if (a.id === 'ok' && a.value?.trim()) {
      await db.racks.update(rack!.id, { name: a.value.trim(), updatedAt: nowIso() });
      await load();
    }
  };
  const remove = async () => {
    if (!(await confirm(`Usunąć ${rack!.name}?`, 'Etykiety zostaną odpięte. Zapisane wpisy się nie zmienią.', 'Usuń', true))) return;
    await db.racks.delete(rack!.id);
    go('#/db');
  };

  // Scanning on this screen attaches the label to the rack.
  const read = (raw: string, source: Parameters<typeof classify>[1], format?: string) => {
    const p = classify(raw, source, { replacement: app.settings.replacement, separatorsOk: true }, format).parsed;
    const c = labelOf(p).codes[0];
    if (p.kind === 'error' || !c) return void feedback('error');
    void attach(c, patterns.find((x) => x.code === lookupKey(c))?.name);
  };
  useScan((rs) => read(rs.raw, rs.source, rs.format));
  const [cam, setCam] = useState(false);

  if (!rack) return <Screen title="Regał" back="#/db">Ładowanie…</Screen>;
  const pname = new Map(patterns.map((p) => [p.code, p.name]));
  return (
    <Screen title={rack.name} back="#/db" actions={<button className="plain" onClick={() => void rename()}>Zmień nazwę</button>}>
      <h2>Etykiety na regale ({rack.codes.length})</h2>
      <ul className="rows" data-testid="rack-codes">
        {rack.codes.map((c) => (
          <li key={c}>
            <button className="link" onClick={() => void preview(c)} data-testid="rack-label">{(rack.photos?.[c] ?? patterns.find((x) => x.code === c)?.photo) ? '🖼 ' : ''}<b className="mono">{c}</b> {rack.names[c] ?? pname.get(c) ?? ''}</button> <button className="link" onClick={() => void detach(c)}>odepnij</button>
          </li>
        ))}
      </ul>
      {!rack.codes.length && <p className="muted small">Brak etykiet. Zeskanuj je skanerem, wpisz poniżej albo zaznacz z folderu etykiet.</p>}

      <h2>Dodaj etykietę</h2>
      <p className="hint">Zeskanuj kod skanerem albo kamerą (dodaje się sam), wpisz go ręcznie albo dodaj zdjęcie etykiety — kod odczyta się ze zdjęcia. Dotknij przypiętej etykiety, żeby zobaczyć podgląd i dodać zdjęcie.</p>
      <button className="wide" onClick={() => setCam(!cam)} data-testid="rack-camera">{cam ? 'Wyłącz kamerę' : 'Skanuj kamerą'}</button>
      {cam && <Camera onDetect={(raw, format) => read(raw, 'camera', format)} onClose={() => setCam(false)} />}
      <div className="row2">
        <label className="field"><span>Kod</span><input inputMode="text" value={code} onChange={(e) => setCode(e.target.value)} data-testid="rack-code" /></label>
        <label className="field"><span>Nazwa (opcjonalnie)</span><input value={name} onChange={(e) => setName(e.target.value)} data-testid="rack-name" /></label>
      </div>
      <div className="row2">
        <label className="button">Zdjęcie etykiety<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void addPhoto(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <label className="button">Wybierz plik<input type="file" accept="image/*" hidden data-testid="rack-photo" onChange={(e) => { void addPhoto(e.target.files?.[0]); e.target.value = ''; }} /></label>
      </div>
      {photo && <img className="evidence" src={photo} alt="Zdjęcie etykiety" />}
      <button className="primary wide" disabled={!code.trim()} onClick={() => void attach(code, name.trim() || undefined, photo || undefined)}>Przypnij do {rack.name}</button>

      {patterns.length > 0 && (
        <>
          <h2>Z folderu etykiet</h2>
          {patterns.map((p) => (
            <label className="check-inline" key={p.id}>
              <input type="checkbox" checked={rack.codes.includes(p.code)} onChange={(e) => void (e.target.checked ? attach(p.code, p.name) : detach(p.code))} />
              {p.photo && <img className="mini" src={p.photo} alt="" />}<span>{p.name} <span className="small muted mono">{p.code}</span>{owners.get(p.code) ? <span className="small muted"> · na: {owners.get(p.code)}</span> : null}</span>
            </label>
          ))}
        </>
      )}
      <button className="danger wide" onClick={() => void remove()}>Usuń regał</button>
    </Screen>
  );
}
