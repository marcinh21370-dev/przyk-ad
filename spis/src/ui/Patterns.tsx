import { useEffect, useState } from 'react';
import type { CartonPattern } from '../types';
import { db, nowIso, uuid } from '../db';
import { getDetector } from '../camera';
import { lookupKey } from '../core/gtin';
import { add, parseDecimal, toDecimal } from '../core/qty';
import { confirm, info, Screen } from './common';
import { thumbnail } from './PhotoCount';
import { parseLabel } from '../core/labelText';
import { ocrText, upright } from '../ocr';

type Form = Omit<CartonPattern, 'pcs' | 'updatedAt'> & { pcs: string };
const empty = (): Form => ({ id: uuid(), code: '', name: '', pcs: '', unitMassG: '', massR2G: '', runnerMassG: '', taraG: '', note: '' });
const num = (s: string) => s.trim().replace(',', '.');
const g = (s?: string) => (s ? `${s.replace('.', ',')} g` : '—');

/** What a set label holds: shown folded, unfolds to the details' codes and names. */
export function PartsList({ parts }: { parts?: CartonPattern['parts'] }) {
  if (!parts?.length) return null;
  return (
    <details className="parts" data-testid="parts">
      <summary>Skład kompletu: {parts.length} {parts.length === 1 ? 'detal' : parts.length < 5 ? 'detale' : 'detali'}</summary>
      <ul>{parts.map((d, i) => <li key={i}><b className="mono">{d.code}</b> {d.name}</li>)}</ul>
    </details>
  );
}

/** Details in one set: the listed parts, or 2 when a second MasaR is given; 1 for a single detail. */
export const detailsPerSet = (pt: CartonPattern) => Math.max(pt.parts?.length ?? 0, pt.massR2G ? 2 : 1);

/** Mass of one counted unit: MasaR of the detail, or the sum of both details' MasaR for a set of two. */
export const patternMassG = (pt: Pick<CartonPattern, 'unitMassG' | 'massR2G'>) => (pt.massR2G ? toDecimal(add(parseDecimal(pt.unitMassG), parseDecimal(pt.massR2G)))! : pt.unitMassG);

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
      // Codes from the photo: the white label's EAN is also on a yellow one, so the most frequent digits code wins;
      // QR codes starting with P_/S_/K_ are the parts of the set.
      const codes = (await (await getDetector()).detect(img).catch(() => [])).map((c) => c.rawValue);
      const digits = codes.filter((c) => /^\d{8,14}$/.test(c));
      const ean = digits.sort((a, b) => digits.filter((d) => d === b).length - digits.filter((d) => d === a).length)[0];
      const parts = [...new Set(codes.filter((c) => /^[PSK]_/i.test(c)))];
      setForm((x) => x && {
        ...x, photo: t.dataUrl, code: x.code || ean || '',
        parts: [...(x.parts ?? []).filter((d) => d.code), ...parts.filter((c) => !x.parts?.some((d) => d.code === c)).map((code) => ({ code, name: '' }))],
      });
      setBusy('Odczyt tekstu etykiety… (pierwszy raz pobiera się czytnik, ok. 7 MB)');
      let err = '';
      const r = parseLabel(await ocrText(upright(img)).catch((e: Error) => ((err = e.message), '')));
      // Only empty fields are filled: what the user typed wins.
      setForm((x) => x && { ...x, code: x.code || r.base || '', name: x.name || r.name || '', pcs: x.pcs || r.pcs || '', unitMassG: x.unitMassG || r.unitMassG || '', runnerMassG: x.runnerMassG || r.runnerMassG || '', taraG: x.taraG || r.taraG || '' });
      await info('Sprawdź odczytane dane', [ean ? `Kod: ${ean}` : 'Bez kodu kreskowego: kodem jest nazwa detalu (np. OP-933-D).', parts.length ? `Detale: ${parts.join(', ')}` : '', Object.values(r).some(Boolean) ? 'Uzupełniono puste pola z tekstu etykiety. Porównaj je z etykietą, OCR może się mylić.' : `Tekstu etykiety nie odczytano — wpisz dane ręcznie.${err && ` (${err})`}`].filter(Boolean).map((l) => <div key={l}>{l}</div>));
    } catch (e) {
      await info('Nie odczytano zdjęcia', (e as Error).message);
    }
    setBusy('');
  };

  // The part itself (the housing): shown with the label data after a scan. No reading, just the picture.
  const image = async (f?: File) => {
    if (!f) return;
    const t = await thumbnail(await createImageBitmap(f, { imageOrientation: 'from-image' }));
    setForm((x) => x && { ...x, image: t.dataUrl });
  };

  const save = async () => {
    if (!form) return;
    const code = lookupKey(form.code || form.name), pcs = Number(form.pcs);
    try {
      if (!code) throw new Error('Podaj kod kreskowy albo nazwę');
      if (!form.name.trim()) throw new Error('Podaj nazwę');
      // Pieces and masses are optional: a label in the folder may be just a photo; weighing needs MasaR.
      if (form.pcs.trim() && (!Number.isInteger(pcs) || pcs <= 0)) throw new Error('Sztuk w kartonie: liczba całkowita większa od 0');
      const pos = (k: string, v: string) => { if (parseDecimal(num(v)).n <= 0n) throw new Error(`${k}: liczba większa od 0`); };
      if (form.unitMassG.trim()) pos('MasaR', form.unitMassG);
      else if (form.massR2G?.trim()) throw new Error('Najpierw MasaR');
      const bad = (form.parts ?? []).find((d) => d.code.trim() && !/^[PSK]_/i.test(d.code.trim()));
      if (bad) throw new Error(`Kod detalu „${bad.code}”: musi zaczynać się od P_, S_ albo K_`);
      if (form.massR2G?.trim()) pos('MasaR detalu 2', form.massR2G);
      if (form.taraG.trim()) pos('Tara', form.taraG);
      if (form.runnerMassG?.trim()) parseDecimal(num(form.runnerMassG));
    } catch (e) {
      return info('Popraw wzorzec', (e as Error).message);
    }
    const other = await db.patterns.where('code').equals(code).first();
    if (other && other.id !== form.id && !(await confirm('Kod już ma wzorzec', `„${other.name}” używa tego kodu. Zastąpić go?`, 'Zastąp'))) return;
    const parts = (form.parts ?? []).map((d) => ({ code: d.code.trim(), name: d.name.trim() })).filter((d) => d.code || d.name);
    const p: CartonPattern = { ...form, parts: parts.length ? parts : undefined, code, pcs: form.pcs.trim() ? pcs : 0, name: form.name.trim(), unitMassG: num(form.unitMassG), massR2G: num(form.massR2G ?? '') || undefined, taraG: num(form.taraG), runnerMassG: num(form.runnerMassG ?? '') || undefined, note: form.note?.trim() || undefined, updatedAt: nowIso() };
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
      <Screen title="Etykieta" back="#/patterns">
        <p className="hint">Zrób zdjęcie etykiety albo wybierz je z galerii: kod, detale (kody QR P_/S_/K_), nazwa, Sztuk, MasaR, MasaW i Tara uzupełnią się same. Sprawdź je z etykietą i popraw, jeśli trzeba.</p>
        {form.photo && <img className="evidence" src={form.photo} alt="Zdjęcie etykiety" />}
        <div className="row2">
          <label className="button">Zdjęcie etykiety<input type="file" accept="image/*" capture="environment" hidden data-testid="pat-photo" onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <label className="button">Z galerii<input type="file" accept="image/*" hidden onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ''; }} /></label>
        </div>
        {busy && <div className="small muted">{busy}</div>}
        <h2>Zdjęcie detalu (obudowy)</h2>
        {form.image && <img className="evidence" src={form.image} alt="Zdjęcie detalu" data-testid="pat-image-view" />}
        <div className="row2">
          <label className="button">{form.image ? 'Zmień zdjęcie detalu' : 'Zdjęcie detalu'}<input type="file" accept="image/*" hidden data-testid="pat-image" onChange={(e) => { void image(e.target.files?.[0]); e.target.value = ''; }} /></label>
          {form.image && <button onClick={() => setForm({ ...form, image: undefined })}>Usuń zdjęcie detalu</button>}
        </div>
        {text('code', 'Kod kreskowy (jeśli jest)', 'Cyfry pod kodem, np. 2000000137254. Etykieta bez kodu: zostaw puste, kodem będzie nazwa (np. OP-933-D).')}
        {text('name', 'Nazwa', 'Np. KOMPLET OP-1003-D,E biały')}
        {text('pcs', 'Sztuk w pełnym kartonie', '„Sztuk” z etykiety.', 'numeric')}
        {text('unitMassG', 'MasaR [g]', '„MasaR” (masa rzeczywista) z etykiety; dla kompletu to masa całego kompletu.', 'decimal')}
        {/* Older labels may hold a 2nd detail MasaR (summed when counting): shown only then, so it can be cleared. */}
        {form.massR2G && text('massR2G', 'MasaR detalu 2 [g] (starsza etykieta)', 'Liczy się z sumą MasaR. Wyczyść, jeśli MasaR z etykiety dotyczy całego kompletu.', 'decimal')}
        {text('runnerMassG', 'MasaW [g] (informacyjnie)', '„MasaW” (z wlewkiem) z etykiety. Nie jest używana do liczenia.', 'decimal')}
        {text('taraG', 'Tara domyślna [g] (opcjonalnie)', '„Tara” z etykiety. Przy ważeniu tarę wybiera się z listy albo wpisuje.', 'decimal')}
        <h2>Skład kompletu (detale)</h2>
        <p className="hint">Kody (zaczynają się od P_, S_ albo K_) i nazwy detali z ich własnych etykiet (np. żółtych), gdy kod z tej etykiety oznacza komplet kilku detali. Przy ważeniu wynik pokaże komplety i sztuki detali.</p>
        {(form.parts ?? []).map((d, i) => {
          const set = (o: Partial<typeof d>) => setForm({ ...form, parts: form.parts!.map((x, j) => (j === i ? { ...x, ...o } : x)) });
          return (
            <div className="row2" key={i}>
              <label className="field"><span>Kod detalu {i + 1}</span><input value={d.code} onChange={(e) => set({ code: e.target.value })} data-testid="part-code" placeholder="P_008.01.01296.07.01" /></label>
              <label className="field"><span>Nazwa</span><input value={d.name} onChange={(e) => set({ name: e.target.value })} data-testid="part-name" /></label>
              <button className="link" onClick={() => setForm({ ...form, parts: form.parts!.filter((_, j) => j !== i) })}>usuń detal</button>
            </div>
          );
        })}
        <button className="wide" onClick={() => setForm({ ...form, parts: [...(form.parts ?? []), { code: '', name: '' }] })}>+ Dodaj detal</button>
        {text('note', 'Uwagi', 'Np. granulat, barwnik, nr maszyny.')}
        <button className="primary wide" onClick={() => void save()}>Zapisz etykietę</button>
        {list.some((p) => p.id === form.id) && <button className="danger wide" onClick={() => void remove(list.find((p) => p.id === form.id)!)}>Usuń etykietę</button>}
      </Screen>
    );
  }

  return (
    <Screen title="Folder etykiet" back="#/db">
      <p className="hint">Wszystkie etykiety ze zdjęciami. Stąd przypisujesz je do regałów (Baza danych → regał). Przy liczeniu liczą się tylko etykiety przypisane do regałów: wtedy po skanie widać zdjęcie i dane, a z MasaR „Waga z wzorca” przelicza masę na sztuki: (masa − tara) ÷ MasaR.</p>
      <button className="primary wide" onClick={() => setForm(empty())}>Dodaj etykietę</button>
      <ul className="list">
        {list.map((p) => (
          <li key={p.id}>
            <button className="row pattern-row" onClick={() => setForm({ ...p, pcs: p.pcs ? String(p.pcs) : '', massR2G: p.massR2G ?? '', runnerMassG: p.runnerMassG ?? '', note: p.note ?? '' })}>
              {p.photo && <img src={p.photo} alt="" />}
              <span><b>{p.name}</b><br /><span className="small muted mono">{p.code}</span><br /><span className="small">{[p.pcs && `${p.pcs} szt.`, p.unitMassG && `MasaR ${p.massR2G ? `${g(p.unitMassG)} + ${g(p.massR2G)} = ${g(patternMassG(p))}` : g(p.unitMassG)}`, p.taraG && `tara ${g(p.taraG)}`].filter(Boolean).join(' · ')}</span></span>
            </button>
            <PartsList parts={p.parts} />
          </li>
        ))}
      </ul>
      {!list.length && <p className="muted">Folder jest pusty.</p>}
    </Screen>
  );
}
