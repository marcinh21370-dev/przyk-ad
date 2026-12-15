import { useEffect, useState } from 'react';
import type { CartonPattern } from '../types';
import { db, nowIso, uuid } from '../db';
import { getDetector } from '../camera';
import { lookupKey } from '../core/gtin';
import { parseDecimal } from '../core/qty';
import { confirm, info, Screen } from './common';
import { thumbnail } from './PhotoCount';

type Form = Omit<CartonPattern, 'pcs' | 'updatedAt'> & { pcs: string };
const empty = (): Form => ({ id: uuid(), code: '', name: '', pcs: '', unitMassG: '', runnerMassG: '', taraG: '', note: '' });
const num = (s: string) => s.trim().replace(',', '.');
const g = (s?: string) => (s ? `${s.replace('.', ',')} g` : '—');

/** Carton patterns: photo of the production label + the data needed to turn a carton's weight into pieces. */
export function Patterns() {
  const [list, setList] = useState<CartonPattern[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState('');
  const load = async () => setList((await db.patterns.toArray()).sort((a, b) => a.name.localeCompare(b.name)));
  useEffect(() => void load(), []);

  const photo = async (f?: File) => {
    if (!f || !form) return;
    setBusy('Odczyt zdjęcia…');
    try {
      const img = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const t = await thumbnail(img);
      // The code is read from the photo when a barcode is visible; it can always be typed.
      const codes = await (await getDetector()).detect(img).catch(() => []);
      const ean = codes.find((c) => /^\d{8,14}$/.test(c.rawValue)) ?? codes[0];
      setForm((x) => x && { ...x, photo: t.dataUrl, code: x.code || ean?.rawValue || '' });
      if (!ean && !form.code) await info('Nie odczytano kodu ze zdjęcia', 'Wpisz kod kreskowy ręcznie (cyfry pod kodem).');
    } catch (e) {
      await info('Nie odczytano zdjęcia', (e as Error).message);
    }
    setBusy('');
  };

  const save = async () => {
    if (!form) return;
    const code = lookupKey(form.code), pcs = Number(form.pcs);
    try {
      if (!code) throw new Error('Podaj kod kreskowy');
      if (!form.name.trim()) throw new Error('Podaj nazwę');
      if (!Number.isInteger(pcs) || pcs <= 0) throw new Error('Sztuk w kartonie: liczba całkowita większa od 0');
      for (const [k, v] of [['Masa 1 szt.', form.unitMassG], ['Tara', form.taraG]] as const) if (parseDecimal(num(v)).n <= 0n) throw new Error(`${k}: liczba większa od 0`);
      if (form.runnerMassG?.trim()) parseDecimal(num(form.runnerMassG));
    } catch (e) {
      return info('Popraw wzorzec', (e as Error).message);
    }
    const other = await db.patterns.where('code').equals(code).first();
    if (other && other.id !== form.id && !(await confirm('Kod już ma wzorzec', `„${other.name}” używa tego kodu. Zastąpić go?`, 'Zastąp'))) return;
    const p: CartonPattern = { ...form, code, pcs, name: form.name.trim(), unitMassG: num(form.unitMassG), taraG: num(form.taraG), runnerMassG: num(form.runnerMassG ?? '') || undefined, note: form.note?.trim() || undefined, updatedAt: nowIso() };
    await db.transaction('rw', db.patterns, async () => {
      if (other && other.id !== p.id) await db.patterns.delete(other.id);
      await db.patterns.put(p);
    });
    setForm(null);
    await load();
  };

  const remove = async (p: CartonPattern) => {
    if (!(await confirm('Usunąć wzorzec?', `${p.name} (${p.code}). Zapisane wpisy się nie zmienią.`, 'Usuń', true))) return;
    await db.patterns.delete(p.id);
    setForm(null);
    await load();
  };

  const text = (k: keyof Form, label: string, hint?: string, mode: 'text' | 'decimal' | 'numeric' = 'text') => (
    <label className="field"><span>{label}</span>
      <input inputMode={mode} value={String(form![k] ?? '')} onChange={(e) => setForm({ ...form!, [k]: e.target.value })} data-testid={`pat-${k}`} />
      {hint && <span className="hint">{hint}</span>}
    </label>
  );

  if (form) {
    return (
      <Screen title="Wzorzec kartonu" back="#/patterns">
        <p className="hint">Przepisz dane z etykiety kartonu. Zdjęcie etykiety pokaże się przy skanie, a kod odczyta się z niego sam, jeśli jest widoczny.</p>
        {form.photo && <img className="evidence" src={form.photo} alt="Zdjęcie etykiety" />}
        <div className="row2">
          <label className="button">Zdjęcie etykiety<input type="file" accept="image/*" capture="environment" hidden data-testid="pat-photo" onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <label className="button">Z galerii<input type="file" accept="image/*" hidden onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ''; }} /></label>
        </div>
        {busy && <div className="small muted">{busy}</div>}
        {text('code', 'Kod kreskowy', 'Cyfry pod kodem, np. 2000000137254. Ten kod skanujesz potem przy liczeniu.', 'numeric')}
        {text('name', 'Nazwa', 'Np. KOMPLET OP-1003-D,E biały')}
        {text('pcs', 'Sztuk w pełnym kartonie', '„Sztuk” z etykiety.', 'numeric')}
        {text('unitMassG', 'Masa 1 sztuki [g]', 'Masa jednej sztuki, z której liczy się ilość — np. „MasaR” z etykiety. Dla kompletu: masa całego kompletu.', 'decimal')}
        {text('runnerMassG', 'Masa z wlewkiem [g] (informacyjnie)', 'Np. „MasaW”. Nie jest używana do liczenia.', 'decimal')}
        {text('taraG', 'Tara: pusty karton [g]', '„Tara” z etykiety. Przy ważeniu można ją jeszcze zmienić.', 'decimal')}
        {text('note', 'Uwagi', 'Np. skład kompletu: OP-1003-D spód + OP-1003-E góra.')}
        <button className="primary wide" onClick={() => void save()}>Zapisz wzorzec</button>
        {list.some((p) => p.id === form.id) && <button className="danger wide" onClick={() => void remove(list.find((p) => p.id === form.id)!)}>Usuń wzorzec</button>}
      </Screen>
    );
  }

  return (
    <Screen title="Wzorce kartonów" back="#/db">
      <p className="hint">Wzorzec to zdjęcie etykiety kartonu z jej danymi. Przy liczeniu zeskanuj kod kartonu: zobaczysz etykietę, a „Waga z wzorca” przeliczy masę na sztuki bez wysypywania (masa brutto − tara) ÷ masa 1 szt.</p>
      <button className="primary wide" onClick={() => setForm(empty())}>Dodaj wzorzec</button>
      <ul className="list">
        {list.map((p) => (
          <li key={p.id}>
            <button className="row pattern-row" onClick={() => setForm({ ...p, pcs: String(p.pcs), runnerMassG: p.runnerMassG ?? '', note: p.note ?? '' })}>
              {p.photo && <img src={p.photo} alt="" />}
              <span><b>{p.name}</b><br /><span className="small muted mono">{p.code}</span><br /><span className="small">{p.pcs} szt. · 1 szt. {g(p.unitMassG)} · tara {g(p.taraG)}</span></span>
            </button>
          </li>
        ))}
      </ul>
      {!list.length && <p className="muted">Brak wzorców.</p>}
    </Screen>
  );
}
