import type { Item, Location } from '../types';
import { mapHeader, parseCsv } from '../core/csv';
import { lookupKey } from '../core/gtin';
import { isCountable, parseDecimal, toDecimal, QtyError } from '../core/qty';

export interface ImportReport { ok: number; errors: string[]; warnings: string[] }

const H = {
  key: ['indeks', 'index', 'kod', 'symbol', 'kodtowaru', 'nrindeksu', 'numerindeksu'],
  name: ['nazwa', 'name', 'opis', 'nazwatowaru'],
  unit: ['jednostka', 'jednostkabazowa', 'jm', 'jmbazowa', 'unit', 'jednostkamiary'],
  kind: ['rodzaj', 'typ', 'kind', 'rodzajpozycji'],
  owner: ['wlasciciel', 'owner', 'wlascicieldomyslny'],
  abc: ['klasaabc', 'abc', 'klasa'],
  msl: ['msl'],
  alias: ['alias', 'ean', 'gtin', 'kodkreskowy', 'kod'],
  factor: ['przelicznik', 'factor', 'mnoznik', 'iloscwopakowaniu'],
  code: ['kod', 'lokalizacja', 'code', 'kodlokalizacji'],
  type: ['typ', 'type', 'rodzaj'],
};

const pick = <K extends keyof typeof H>(...keys: K[]) => Object.fromEntries(keys.map((k) => [k, H[k]])) as Record<K, string[]>;
const UNIQUE = new Set(['unikalna', 'unikalny', 'unikalne', 'unique', 'u', 'sn', 'seryjna', 'srodektrwaly']);

function header(rows: string[][], spec: Record<string, string[]>, required: string[], rep: ImportReport) {
  if (!rows.length) {
    rep.errors.push('Pusty plik');
    return null;
  }
  const m = mapHeader(rows[0], spec, required);
  if (m.rejected.length) rep.warnings.push(`Pominięto kolumny z ilością (${m.rejected.join(', ')}): plik nie może zawierać stanu`);
  if (m.missing.length) {
    rep.errors.push(`Brak kolumn: ${m.missing.join(', ')} (nagłówek: ${rows[0].join(' | ')})`);
    return null;
  }
  return m.idx;
}

/** POZ-1 kartoteka.csv → items (aliases are attached later by parseAliases). */
export function parseItems(text: string, inventoryId: string): { items: Item[]; report: ImportReport } {
  const rep: ImportReport = { ok: 0, errors: [], warnings: [] };
  const rows = parseCsv(text);
  const ix = header(rows, pick('key', 'name', 'unit', 'kind', 'owner', 'abc', 'msl'), ['key'], rep);
  if (!ix) return { items: [], report: rep };
  const seen = new Map<string, Item>();
  rows.slice(1).forEach((r, i) => {
    const key = (r[ix.key] ?? '').trim();
    if (!key) return void rep.errors.push(`Wiersz ${i + 2}: brak indeksu`);
    if (seen.has(key)) return void rep.errors.push(`Wiersz ${i + 2}: indeks ${key} powtórzony`);
    const kind = UNIQUE.has((r[ix.kind] ?? '').toLowerCase().replace(/[^a-z]/g, '')) ? 'unique' : 'qty';
    seen.set(key, {
      inventoryId, key, name: r[ix.name] ?? '', unit: (r[ix.unit] ?? '').trim() || 'szt', kind,
      owner: r[ix.owner] ?? '', abc: (r[ix.abc] ?? '').toUpperCase(), msl: r[ix.msl] ?? '',
      aliases: [], aliasKeys: [`${inventoryId}|${lookupKey(key)}`],
    });
    rep.ok++;
  });
  return { items: [...seen.values()], report: rep };
}

/** POZ-1 aliasy.csv; mutates `items`. One alias may point at several indexes (asked at scan, POZ-2). */
export function parseAliases(text: string, items: Item[]): ImportReport {
  const rep: ImportReport = { ok: 0, errors: [], warnings: [] };
  const rows = parseCsv(text);
  const ix = header(rows, pick('alias', 'key', 'factor'), ['alias', 'key'], rep);
  if (!ix) return rep;
  const byKey = new Map(items.map((it) => [it.key, it]));
  for (const it of items) {
    it.aliases = [];
    it.aliasKeys = it.aliasKeys.slice(0, 1);
  }
  const targets = new Map<string, Set<string>>();
  rows.slice(1).forEach((r, i) => {
    const alias = (r[ix.alias] ?? '').trim(), key = (r[ix.key] ?? '').trim();
    const it = byKey.get(key);
    if (!alias || !key) return void rep.errors.push(`Wiersz ${i + 2}: brak aliasu lub indeksu`);
    if (!it) return void rep.errors.push(`Wiersz ${i + 2}: indeks ${key} nie istnieje w kartotece`);
    let factor = '1';
    try {
      const f = parseDecimal((r[ix.factor] ?? '').trim() || '1');
      if (f.n <= 0n) throw new QtyError('przelicznik musi być dodatni');
      if (isCountable(it.unit) && f.d !== 1n) throw new QtyError(`ułamkowy przelicznik przy jednostce ${it.unit}`);
      factor = toDecimal(f)!;
    } catch (e) {
      return void rep.errors.push(`Wiersz ${i + 2}: ${e instanceof Error ? e.message : e}`);
    }
    const lk = `${it.inventoryId}|${lookupKey(alias)}`;
    if (it.aliasKeys.includes(lk)) return;
    it.aliases.push({ code: alias, factor });
    it.aliasKeys.push(lk);
    targets.set(lk, (targets.get(lk) ?? new Set()).add(key));
    rep.ok++;
  });
  const multi = [...targets.entries()].filter(([, s]) => s.size > 1);
  if (multi.length) rep.warnings.push(`${multi.length} alias(ów) wskazuje kilka indeksów — przy skanie aplikacja zapyta (np. ${multi[0][0].split('|')[1]} → ${[...multi[0][1]].join(', ')})`);
  return rep;
}

/** POZ-4 lokalizacje.csv; codes are stored upper-case (labels are case-insensitive). */
export function parseLocations(text: string, inventoryId: string): { locations: Location[]; report: ImportReport } {
  const rep: ImportReport = { ok: 0, errors: [], warnings: [] };
  const rows = parseCsv(text);
  const ix = header(rows, pick('code', 'name', 'type', 'owner'), ['code'], rep);
  if (!ix) return { locations: [], report: rep };
  const seen = new Map<string, Location>();
  rows.slice(1).forEach((r, i) => {
    const code = (r[ix.code] ?? '').trim().toUpperCase();
    if (!code) return void rep.errors.push(`Wiersz ${i + 2}: brak kodu`);
    if (seen.has(code)) return void rep.errors.push(`Wiersz ${i + 2}: kod ${code} powtórzony`);
    seen.set(code, { inventoryId, code, name: r[ix.name] ?? '', type: r[ix.type] ?? '', owner: r[ix.owner] ?? '' });
    rep.ok++;
  });
  return { locations: [...seen.values()], report: rep };
}
