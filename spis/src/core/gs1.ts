import { mod10Ok } from './gtin';

export const GS = '\x1d';

interface Spec { ai: string; len?: number; max: number; num?: boolean }

// Predefined-length AIs (GS1 General Specifications): no separator needed after them.
const FIXED2: Record<string, number> = { '00': 18, '01': 14, '02': 14, '03': 14, '04': 16, '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6, '20': 2 };
const VAR2: Record<string, number> = { '10': 20, '21': 20, '22': 20, '30': 8, '37': 8, '90': 30 };
const VAR3: Record<string, number> = {
  '235': 28, '240': 30, '241': 30, '242': 6, '243': 20, '250': 30, '251': 30, '253': 30, '254': 20, '255': 25,
  '400': 30, '401': 30, '402': 17, '403': 30, '420': 20, '421': 12, '422': 3, '423': 15, '424': 3, '425': 15, '426': 3, '427': 3,
  '710': 20, '711': 20, '712': 20, '713': 20, '714': 20, '715': 20, '716': 20,
};
const VAR4: Record<string, number> = {
  '7001': 13, '7002': 30, '7003': 10, '7004': 4, '7005': 12, '7006': 6, '7007': 12, '7008': 3, '7009': 10, '7010': 2,
  '7020': 20, '7021': 20, '7022': 20, '7023': 30, '7040': 4, '7240': 20,
  '8001': 14, '8002': 20, '8003': 30, '8004': 30, '8005': 6, '8006': 18, '8007': 34, '8008': 12, '8009': 50, '8010': 30,
  '8011': 12, '8012': 20, '8013': 25, '8017': 18, '8018': 18, '8019': 10, '8020': 25, '8026': 18, '8110': 70, '8111': 4,
  '8112': 70, '8200': 70,
};
const NUMERIC_VAR = new Set(['30', '37']);

/** AI table lookup; prefixes in the GS1 table never collide, so the first match wins. */
export function aiSpec(head: string): Spec | null {
  const a2 = head.slice(0, 2), a3 = head.slice(0, 3), a4 = head.slice(0, 4);
  if (a2 in FIXED2) return { ai: a2, len: FIXED2[a2], max: FIXED2[a2], num: true };
  if (a2 in VAR2) return { ai: a2, max: VAR2[a2], num: NUMERIC_VAR.has(a2) };
  if (/^9[1-9]$/.test(a2)) return { ai: a2, max: 90 };
  if (/^41[0-7]$/.test(a3)) return { ai: a3, len: 13, max: 13, num: true };
  if (a3 in VAR3) return { ai: a3, max: VAR3[a3] };
  if (/^3[1-6]\d\d$/.test(a4)) return { ai: a4, len: 6, max: 6, num: true };
  if (/^39[0-5]\d$/.test(a4)) return { ai: a4, max: 18, num: true };
  if (/^703\d$/.test(a4)) return { ai: a4, max: 30 };
  if (a4 in VAR4) return { ai: a4, max: VAR4[a4] };
  return null;
}

export type Gs1Result =
  | { ok: true; ai: Record<string, string>; order: string[]; hasVar: boolean }
  | { ok: false; error: string };

function check(sp: Spec, data: string): string | null {
  if (!data) return `AI (${sp.ai}) bez danych`;
  if (data.length > sp.max) return `AI (${sp.ai}) za długie`;
  if (sp.len && data.length !== sp.len) return `AI (${sp.ai}) wymaga ${sp.len} znaków`;
  if (sp.num && !/^\d+$/.test(data)) return `AI (${sp.ai}) musi być liczbą`;
  if (['00', '01', '02', '03'].includes(sp.ai) && !mod10Ok(data)) return `AI (${sp.ai}): błędna cyfra kontrolna`;
  if (/^1[1-7]$/.test(sp.ai) && !gs1Date(data)) return `AI (${sp.ai}): błędna data`;
  if (data.includes(GS)) return `AI (${sp.ai}): nieoczekiwany separator`;
  return null;
}

/** Parse a GS1 element string (raw with ⟨GS⟩ separators, or HRI with parentheses). */
export function parseGs1(input: string): Gs1Result {
  const s = input.startsWith(GS) ? input.slice(1) : input;
  const ai: Record<string, string> = {};
  const order: string[] = [];
  let hasVar = false;
  const put = (sp: Spec, data: string): string | null => {
    const e = check(sp, data);
    if (e) return e;
    if (sp.ai in ai) return `AI (${sp.ai}) powtórzone`;
    ai[sp.ai] = data;
    order.push(sp.ai);
    if (!sp.len) hasVar = true;
    return null;
  };
  if (s.startsWith('(')) {
    const re = /\((\d{2,4})\)([^(]*)/gy;
    let m: RegExpExecArray | null;
    let end = 0;
    while ((m = re.exec(s))) {
      const sp = aiSpec(m[1]);
      if (!sp || sp.ai !== m[1]) return { ok: false, error: `Nieznany AI (${m[1]})` };
      const e = put(sp, m[2]);
      if (e) return { ok: false, error: e };
      end = re.lastIndex;
    }
    if (end !== s.length || !order.length) return { ok: false, error: 'Niepoprawny zapis z nawiasami' };
    return { ok: true, ai, order, hasVar };
  }
  let i = 0;
  while (i < s.length) {
    const sp = aiSpec(s.slice(i, i + 4));
    if (!sp) return { ok: false, error: `Nieznany AI w pozycji ${i + 1}` };
    i += sp.ai.length;
    let data: string;
    if (sp.len) {
      data = s.slice(i, i + sp.len);
      i += sp.len;
      if (s[i] === GS) i++;
    } else {
      const j = s.indexOf(GS, i);
      data = s.slice(i, j < 0 ? s.length : j);
      i = j < 0 ? s.length : j + 1;
    }
    const e = put(sp, data);
    if (e) return { ok: false, error: e };
  }
  if (!order.length) return { ok: false, error: 'Pusty kod GS1' };
  return { ok: true, ai, order, hasVar };
}

/** GS1 YYMMDD → ISO date (century rule of the GS1 General Specifications; DD=00 → last day). */
export function gs1Date(v: string, today = new Date()): string | null {
  if (!/^\d{6}$/.test(v)) return null;
  const yy = +v.slice(0, 2), mm = +v.slice(2, 4);
  let dd = +v.slice(4, 6);
  if (mm < 1 || mm > 12) return null;
  const cy = today.getFullYear(), century = cy - (cy % 100), diff = yy - (cy % 100);
  const year = century + yy + (diff >= 51 ? -100 : diff <= -50 ? 100 : 0);
  const last = new Date(Date.UTC(year, mm, 0)).getUTCDate();
  if (dd === 0) dd = last;
  if (dd > last) return null;
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/** AI 31nn–36nn value with n decimals → decimal string ('3102','001250' → '12.5'). */
export function aiDecimal(ai: string, data: string): string {
  const n = +ai[3];
  const int = data.slice(0, data.length - n).replace(/^0+(?=\d)/, '') || '0';
  const frac = n ? data.slice(-n).replace(/0+$/, '') : '';
  return frac ? `${int}.${frac}` : int;
}
