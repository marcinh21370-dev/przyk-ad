/** UTF-8 first; Polish Excel saves CSV as Windows-1250, so fall back to it. */
export function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1250').decode(buf);
  }
}

/** RFC 4180-ish parser; delimiter (; tab ,) detected from the header line. */
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = [';', '\t', ','].reduce((best, d) => (first.split(d).length > first.split(best).length ? d : best), ';');
  const rows: string[][] = [];
  let row: string[] = [], field = '', inQ = false;
  const endRow = () => {
    row.push(field);
    if (row.some((f) => f.trim() !== '')) rows.push(row.map((f) => f.trim()));
    row = [];
    field = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else inQ = false;
    } else if (c === '"' && field.trim() === '') { field = ''; inQ = true; }
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; endRow(); }
    else field += c;
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

export const normHeader = (h: string) =>
  h.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

const QTY_HEADERS = new Set(['ilosc', 'stan', 'qty', 'quantity', 'stanksiegowy', 'zapas', 'stanmagazynowy']);

export interface HeaderMap { idx: Record<string, number>; missing: string[]; rejected: string[] }

/** Map header cells to fields by synonyms; quantity columns are rejected (master data is not book stock). */
export function mapHeader(header: string[], spec: Record<string, string[]>, required: string[]): HeaderMap {
  const idx: Record<string, number> = {};
  const used = new Set<number>();
  const norm = header.map(normHeader);
  // Each field takes the column with its best-ranked synonym; a column serves one field ('kod' may mean index or alias).
  for (const [field, syn] of Object.entries(spec)) {
    let best = -1, rank = Infinity;
    norm.forEach((n, i) => {
      const r = syn.indexOf(n);
      if (r >= 0 && r < rank && !used.has(i)) [best, rank] = [i, r];
    });
    if (best >= 0) {
      idx[field] = best;
      used.add(best);
    }
  }
  const rejected = header.filter((_, i) => QTY_HEADERS.has(norm[i]));
  return { idx, missing: required.filter((f) => !(f in idx)), rejected };
}

/** CSV for systems (DAN-4): UTF-8, `;`, decimal comma supplied by caller, code columns always quoted. */
export function toCsv(rows: string[][], quoteCols: Set<number>): string {
  const cell = (v: string, i: number) =>
    quoteCols.has(i) || /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  return rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}
