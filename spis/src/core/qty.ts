/** Exact rational arithmetic on BigInt (KAL-1): quantities never touch floating point. */
export interface Q { n: bigint; d: bigint }

export class QtyError extends Error {}

const abs = (a: bigint) => (a < 0n ? -a : a);
function gcd(a: bigint, b: bigint): bigint {
  a = abs(a);
  b = abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

export function q(n: bigint, d: bigint = 1n): Q {
  if (d === 0n) throw new QtyError('Dzielenie przez zero');
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}
export const add = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Q, b: Q) => q(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d);
export const div = (a: Q, b: Q) => {
  if (b.n === 0n) throw new QtyError('Dzielenie przez zero');
  return q(a.n * b.d, a.d * b.n);
};
export const cmp = (a: Q, b: Q) => {
  const x = a.n * b.d - b.n * a.d;
  return x < 0n ? -1 : x > 0n ? 1 : 0;
};

export function parseDecimal(s: string): Q {
  const m = /^(-?)(\d+)(?:[.,](\d+))?$/.exec(s.trim());
  if (!m) throw new QtyError(`To nie jest liczba: ${s}`);
  const frac = m[3] ?? '';
  return q(BigInt(m[2] + frac) * (m[1] ? -1n : 1n), 10n ** BigInt(frac.length));
}

/** Exact decimal string ('.' separator) or null if the expansion does not terminate. */
export function toDecimal(x: Q): string | null {
  let d = x.d, twos = 0, fives = 0;
  while (d % 2n === 0n) { d /= 2n; twos++; }
  while (d % 5n === 0n) { d /= 5n; fives++; }
  if (d !== 1n) return null;
  const k = Math.max(twos, fives);
  const scaled = (x.n * 10n ** BigInt(k)) / x.d;
  let s = abs(scaled).toString().padStart(k + 1, '0');
  if (k) s = (s.slice(0, -k) + '.' + s.slice(-k)).replace(/0+$/, '').replace(/\.$/, '');
  return (scaled < 0n ? '-' : '') + s;
}

/** Display form: decimal comma. */
export const pl = (dec: string) => dec.replace('.', ',');

/** Keypad expression → exact value. Grammar: + − × ÷, parentheses, decimal comma or dot; no eval. */
export function evaluate(expr: string): Q {
  const s = expr.replace(/×/g, '*').replace(/÷|:/g, '/').replace(/[−–]/g, '-').replace(/\s+/g, '');
  if (!s) throw new QtyError('Wpisz ilość');
  let i = 0;
  const number = (): Q => {
    const m = /^\d+(?:[.,]\d+)?/.exec(s.slice(i));
    if (!m) throw new QtyError(i < s.length ? `Nieoczekiwany znak „${s[i]}”` : 'Niedokończone wyrażenie');
    i += m[0].length;
    return parseDecimal(m[0]);
  };
  const factor = (): Q => {
    if (s[i] === '-') { i++; return sub(q(0n), factor()); }
    if (s[i] === '+') { i++; return factor(); }
    if (s[i] === '(') {
      i++;
      const v = sum();
      if (s[i] !== ')') throw new QtyError('Brak nawiasu zamykającego');
      i++;
      return v;
    }
    return number();
  };
  const term = (): Q => {
    let v = factor();
    while (s[i] === '*' || s[i] === '/') {
      const op = s[i++];
      v = op === '*' ? mul(v, factor()) : div(v, factor());
    }
    return v;
  };
  const sum = (): Q => {
    let v = term();
    while (s[i] === '+' || s[i] === '-') {
      const op = s[i++];
      v = op === '+' ? add(v, term()) : sub(v, term());
    }
    return v;
  };
  const v = sum();
  if (i < s.length) throw new QtyError(`Nieoczekiwany znak „${s[i]}”`);
  return v;
}

const COUNTABLE = new Set(['szt', 'kpl', 'para', 'pary', 'opak', 'op', 'rolka', 'rol', 'pcs', 'pc', 'ea', 'st']);
export const isCountable = (unit: string) => COUNTABLE.has(unit.trim().toLowerCase().replace(/\.$/, ''));
export const unitLabel = (unit: string) => (unit === 'szt' ? 'szt.' : unit);

export const MAX_QTY = q(1_000_000n);

export interface QtyCheck { value?: string; error?: string; needsConfirm?: boolean }

/** LCZ-6 + SKN-3: exact value, no fractions of pieces in exact methods, > 1 000 000 needs confirmation. */
export function checkQty(expr: string, unit: string, exact = true): QtyCheck {
  let v: Q;
  try {
    v = evaluate(expr);
  } catch (e) {
    return { error: e instanceof QtyError ? e.message : 'Błędne wyrażenie' };
  }
  if (v.n < 0n) return { error: 'Ilość ujemna' };
  if (exact && isCountable(unit) && v.d !== 1n) return { error: 'Ułamek przy sztukach' };
  const value = toDecimal(v);
  if (value === null) return { error: 'Wynik nie ma skończonego rozwinięcia dziesiętnego' };
  return { value, needsConfirm: cmp(v, MAX_QTY) > 0 };
}

export const isExpression = (expr: string) => /[-+*/×÷−()]/.test(expr.replace(/^\s*-/, ''));

export const toNum = (x: Q) => Number(x.n) / Number(x.d);

/** Nearest whole number, halves up (quantities are never negative). */
export const roundHalfUp = (x: Q): bigint => (2n * x.n + x.d) / (2n * x.d);

/** Decimal string rounded to `digits` places, trailing zeros dropped. */
export const fixed = (x: Q, digits: number) => {
  const f = 10n ** BigInt(digits);
  return toDecimal(q(roundHalfUp(mul(x, q(f))), f))!;
};

/** Display form: decimal comma; 5+ integer digits grouped with a non-breaking space (Polish style: 21 340, but 2134). */
export function fmt(dec: string): string {
  const [i, f] = dec.split('.');
  const neg = i.startsWith('-'), d = neg ? i.slice(1) : i;
  return (neg ? '-' : '') + (d.length > 4 ? d.replace(/\B(?=(\d{3})+$)/g, ' ') : d) + (f ? `,${f}` : '');
}
