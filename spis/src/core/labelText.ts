import { lookupKey } from './gtin';
import type { CartonPattern } from '../types';

/** Fields read from the OCR text of a production label. OCR is fuzzy (e.g. „Szuk:200” for „Sztuk:200”), so the user checks them.
 * Masses keep at most 2 decimals: OCR often reads the unit „g” as a 9 („31.689”). */
export interface LabelFields { /** name without the added colour: the code of a label without a barcode */ base?: string; name?: string; pcs?: string; unitMassG?: string; runnerMassG?: string; taraG?: string }

const COLOR = /(?:^|[^\p{L}])((?:biał|czarn|szar|beżow|niebiesk|czerwon|zielon|żółt|pomarańczow|fioletow|srebrn|złot|grafitow|brązow|kremow|transparentn|bezbarwn|naturaln)\p{L}*)/iu;
const num = (re: RegExp, t: string) => t.match(re)?.[1].replace(',', '.');

export function parseLabel(text: string): LabelFields {
  const base = text.split('\n').find((l) => /KOMPLET|OP-\d/i.test(l))?.replace(/[;|]/g, ' ').replace(/\s+/g, ' ').trim() || undefined;
  // The colour goes into the name (OP-933-D biały) unless the name line already has it (KOMPLET … biały).
  const color = (t?: string) => t?.match(COLOR)?.[1].toLocaleLowerCase('pl');
  return {
    base,
    name: base && (color(base) ? base : [base, color(text)].filter(Boolean).join(' ')),
    pcs: (text.match(/\bS[zt]{0,2}u?k[a-ząę]*\s*[:;]?\s*(\d+)/i) ?? text.match(/\bIlo\S*\s*[:;]?\s*(\d+)/i))?.[1],
    unitMassG: num(/Masa\s*R\s*[:;]?\s*(\d+(?:[.,]\d{1,2})?)/i, text),
    runnerMassG: num(/Masa\s*W\s*[:;]?\s*(\d+(?:[.,]\d{1,2})?)/i, text),
    taraG: num(/Tara\s*[:;]?\s*(\d+(?:[.,]\d{1,2})?)/i, text),
  };
}

/** Upper case, O read as 0, no separators: OCR and typing differ in exactly these. */
const norm = (s: string) => s.toUpperCase().replace(/O/g, '0').replace(/[^A-Z0-9]/g, '');
type P = Pick<CartonPattern, 'code' | 'name' | 'parts'>;

/** A scanned or typed code → its label in the folder: by the label's code, one of its parts' codes (P_/S_/K_) or its name (OP-933-D). */
export function patternFor<T extends P>(raw: string, list: T[]): T | undefined {
  const k = lookupKey(raw), n = norm(raw);
  return list.find((p) => p.code === k) ?? list.find((p) => p.parts?.some((d) => lookupKey(d.code) === k)) ?? list.find((p) => n.length >= 4 && norm(p.name) === n);
}

/** OCR text of a photo → the label whose name or code appears in it; the longest match wins (OP-933-DE before OP-933-D). */
export function patternInText<T extends P>(text: string, list: T[]): T | undefined {
  const t = norm(text);
  const len = (p: T) => Math.max(0, ...[p.name, p.code].map(norm).filter((x) => x.length >= 4 && t.includes(x)).map((x) => x.length));
  return list.filter((p) => len(p) > 0).sort((a, b) => len(b) - len(a))[0];
}
