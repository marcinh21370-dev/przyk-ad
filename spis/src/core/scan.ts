import { GS, parseGs1, gs1Date } from './gs1';
import { parseMh10, parseDiField } from './mh10';
import { toGtin14, upcEToA } from './gtin';

export type Source = 'wedge' | 'camera' | 'manual';

export type Parsed =
  | { kind: 'gtin'; gtin: string }
  | { kind: 'gs1'; ai: Record<string, string> }
  | { kind: 'mh10'; di: Record<string, string>; ai?: Record<string, string> }
  | { kind: 'di'; di: string; value: string }
  | { kind: 'text'; text: string }
  | { kind: 'error'; reason: 'check' | 'separators' | 'format' | 'empty'; message: string };

export interface Scan {
  /** As received, control characters shown as ⟨GS⟩ ⟨RS⟩ ⟨EOT⟩ (stored in Entry.rawCode). */
  raw: string;
  /** AIM identifier stripped, replacement char turned into GS. */
  data: string;
  aim?: string;
  source: Source;
  format?: string;
  parsed: Parsed;
}

export interface ScanOpts { replacement?: string; separatorsOk: boolean }

const MARKS: Record<string, string> = { '\x1d': '⟨GS⟩', '\x1e': '⟨RS⟩', '\x04': '⟨EOT⟩' };

export function visible(s: string): string {
  return s.replace(/[\x00-\x1f\x7f]/g, (c) => MARKS[c] ?? `⟨x${c.charCodeAt(0).toString(16).padStart(2, '0')}⟩`);
}

export function fromVisible(s: string): string {
  return s
    .replace(/⟨GS⟩/g, '\x1d').replace(/⟨RS⟩/g, '\x1e').replace(/⟨EOT⟩/g, '\x04')
    .replace(/⟨x([0-9a-f]{2})⟩/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

export const AIM_RE = /^\][A-Za-z][0-9A-Za-z]/;
const GS1_AIM = new Set([']C1', ']d2', ']Q3', ']e0']);
const RETAIL_FORMATS = new Set(['ean_13', 'ean_8', 'upc_a', 'itf']);
const GS1_FORMATS = new Set(['databar', 'databar_expanded', 'databar_limited']);

const err = (reason: Extract<Parsed, { kind: 'error' }>['reason'], message: string): Parsed => ({ kind: 'error', reason, message });
const diOrText = (d: string): Parsed => {
  const f = parseDiField(d);
  return f ? { kind: 'di', ...f } : { kind: 'text', text: d };
};
const SEP_MSG = 'Brak separatorów ⟨GS⟩ ze skanera — wykonaj test skanera (Diagnostyka) i ustaw zamiennik';

function gs1(d: string, guard: boolean): Parsed {
  const r = parseGs1(d);
  if (!r.ok) return err('format', r.error);
  // D8: without separators a variable-length AI may have swallowed the next ones; never guess.
  if (guard && r.hasVar && !d.includes(GS)) return err('separators', SEP_MSG);
  return { kind: 'gs1', ai: r.ai };
}

function parse(d: string, aim: string | undefined, fmt: string | undefined, guard: boolean): Parsed {
  if (d.startsWith('[)>')) {
    if (guard && !d.includes(GS)) return err('separators', SEP_MSG);
    const r = parseMh10(d);
    return r.ok ? { kind: 'mh10', di: r.di, ai: r.ai } : err('format', r.error);
  }
  if (fmt === 'upc_e' || (aim === ']E0' && d.length === 8)) {
    const a = upcEToA(d);
    const g = a && toGtin14(a);
    return g ? { kind: 'gtin', gtin: g } : err('check', 'Błędna cyfra kontrolna UPC-E');
  }
  if (RETAIL_FORMATS.has(fmt ?? '') || (aim && /^\](E[04]|I[01])$/.test(aim))) {
    if ((fmt === 'itf' || aim?.startsWith(']I')) && d.length !== 14) return { kind: 'text', text: d };
    const g = toGtin14(d);
    return g ? { kind: 'gtin', gtin: g } : err('check', 'Błędna cyfra kontrolna');
  }
  if ((aim && GS1_AIM.has(aim)) || GS1_FORMATS.has(fmt ?? '')) return gs1(d, guard);
  if (aim) return diOrText(d);
  // No symbology information (wedge without AIM, manual entry, plain camera formats): D2.
  if (/^\d+$/.test(d)) {
    if (d.length === 13 || d.length === 14) {
      const g = toGtin14(d);
      return g ? { kind: 'gtin', gtin: g } : err('check', 'Błędna cyfra kontrolna');
    }
    if (d.length === 8 || d.length === 12) {
      const g = toGtin14(d);
      if (g) return { kind: 'gtin', gtin: g };
    }
  }
  if (d.includes(GS)) return gs1(d, guard);
  if (d.startsWith('(')) return gs1(d, false); // typed HRI form: GS1 by definition
  if (/^(00|0[12])\d/.test(d)) {
    const r = parseGs1(d);
    if (r.ok && ('00' in r.ai || '01' in r.ai || '02' in r.ai)) return gs1(d, guard);
  }
  return diOrText(d);
}

export function classify(raw: string, source: Source, opts: ScanOpts, format?: string): Scan {
  let d = fromVisible(raw).replace(/[\r\n]+$/, '');
  let aim: string | undefined;
  const m = AIM_RE.exec(d);
  if (m) {
    aim = m[0];
    d = d.slice(3);
  }
  if (opts.replacement) d = d.split(opts.replacement).join(GS);
  if (d.startsWith(GS)) d = d.slice(1);
  const parsed = d ? parse(d, aim, format, source === 'wedge' && !opts.separatorsOk) : err('empty', 'Pusty odczyt');
  return { raw: visible(fromVisible(raw).replace(/[\r\n]+$/, '')), data: d, aim, source, format, parsed };
}

/** GS1 HRI form, AIs sorted (object key order is not insertion order for numeric-looking keys). */
export const hri = (ai: Record<string, string>) =>
  Object.keys(ai).sort().map((k) => `(${k})${ai[k]}`).join(' ');

/** One-line summary used by diagnostics (SKN-11) and the AK-16 label fixture. */
export function describeParsed(p: Parsed): string {
  switch (p.kind) {
    case 'gtin': return `gtin ${p.gtin}`;
    case 'gs1': return `gs1 ${hri(p.ai)}`;
    case 'mh10': return `mh10 ${Object.entries(p.di).map(([k, v]) => `${k}=${v}`).join(' ')}${p.ai ? ' ' + hri(p.ai) : ''}`;
    case 'di': return `di ${p.di}=${p.value}`;
    case 'text': return `text ${p.text}`;
    case 'error': return `error ${p.message}`;
  }
}

/** What a label tells us about the item (independent of the master file). */
export interface Label {
  codes: string[];
  qty?: { value: string; src: 'Q' | '30' | '37' };
  lot?: string;
  dateCode?: string;
  expiry?: string;
  uniqueId?: string;
  mpn?: string;
  cpn?: string;
  ai?: Record<string, string>;
  di?: Record<string, string>;
}

const strip0 = (s: string) => s.replace(/^0+(?=\d)/, '');

export function labelOf(p: Parsed): Label {
  switch (p.kind) {
    case 'gtin':
      return { codes: [p.gtin] };
    case 'text':
      return { codes: [p.text] };
    case 'di':
      return labelFromDi({ [p.di]: p.value });
    case 'gs1':
      return labelFromAi(p.ai);
    case 'mh10': {
      const a = p.ai ? labelFromAi(p.ai) : { codes: [] };
      const b = labelFromDi(p.di);
      return { ...a, ...b, codes: [...b.codes, ...a.codes], ai: p.ai, di: p.di };
    }
    default:
      return { codes: [] };
  }
}

export function labelFromAi(ai: Record<string, string>): Label {
  const gtin = ai['01'] ?? ai['02'];
  const l: Label = { codes: gtin ? [gtin] : [], ai };
  if (ai['37'] && ai['02'] && !ai['01']) l.qty = { value: strip0(ai['37']), src: '37' };
  else if (ai['30']) l.qty = { value: strip0(ai['30']), src: '30' };
  if (ai['10']) l.lot = ai['10'];
  if (ai['17']) l.expiry = gs1Date(ai['17']) ?? undefined;
  if (ai['21']) l.uniqueId = `SN:${ai['21']}`;
  else if (ai['00']) l.uniqueId = `SSCC:${ai['00']}`;
  return l;
}

export function labelFromDi(di: Record<string, string>): Label {
  // D3: the manufacturer part number keys the item when there is no master file.
  const codes = [di['1P'], di.P].filter((c): c is string => !!c);
  const l: Label = { codes, di };
  if (di.Q) l.qty = { value: strip0(di.Q), src: 'Q' };
  if (di['1T']) l.lot = di['1T'];
  if (di['10D'] ?? di['9D']) l.dateCode = di['10D'] ?? di['9D'];
  if (di['1P']) l.mpn = di['1P'];
  if (di.P) l.cpn = di.P;
  if (di['3S']) l.uniqueId = `3S:${di['3S']}`;
  else if (di.S) l.uniqueId = `S:${di.S}`;
  return l;
}
