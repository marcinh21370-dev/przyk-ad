import type { Scale } from '../types';
import { add, div, mul, parseDecimal, q, roundHalfUp, fixed, toNum, type Q } from './qty';

/** Mass in kg, exact. Scales show kg or g. */
export const toKg = (mass: string, unit: Scale['unit']): Q => (unit === 'g' ? div(parseDecimal(mass), q(1000n)) : parseDecimal(mass));

/**
 * Section 3: standard uncertainty of one tared reading in kg: from the calibration certificate,
 * otherwise from the resolution d/√6 (two readings, zero and load) — marked "z rozdzielczości".
 */
export function massU(s: Pick<Scale, 'd' | 'u' | 'unit'>): { u: number; res: boolean } {
  const f = s.unit === 'g' ? 1e-3 : 1;
  return s.u ? { u: Number(s.u.replace(',', '.')) * f, res: false } : { u: (Number(s.d.replace(',', '.')) * f) / Math.sqrt(6), res: true };
}

/** KAL-3: CV from k ≥ 3 samples of n_s pieces: CV = √n_s · s / m̄_s (s: sample standard deviation). */
export function cvFromSamples(ns: number, masses: number[]): number {
  const k = masses.length, mean = masses.reduce((a, b) => a + b, 0) / k;
  const s = Math.sqrt(masses.reduce((a, m) => a + (m - mean) ** 2, 0) / (k - 1));
  return (Math.sqrt(ns) * s) / mean;
}

export interface WeighInput {
  /** Pieces in the (pooled) sample, its mass in kg and the mass uncertainty in kg (√k · u for k weighings). */
  ns: number; ms: Q; us: number;
  /** Net mass of the whole in kg (with the sample poured back unless `returned` is false) and its uncertainty. */
  mnet: Q; unet: number;
  /** Relative spread of piece masses; null = unknown. `cvK` = number of samples behind it. */
  cv: number | null; cvK?: number;
  returned: boolean;
}

export interface WeighResult {
  /** Whole pieces saved as the quantity (LCZ-6) and the value before rounding. */
  n: bigint; nRaw: string;
  u: number;
  /** KAL-5: independent part (net mass, CV²/n) and the part shared by every entry using this sample (u_s/m_s, CV²/n_s). */
  ind: number; sh: number;
  note?: string;
}

/** KAL-3: n = n_s·m_net/m_s, u_n = n·√((u_net/m_net)² + (u_s/m_s)² + CV²·(1/n_s + 1/n)). A sample left out is added back. */
export function weighCount(o: WeighInput): WeighResult {
  const nW = div(mul(q(BigInt(o.ns)), o.mnet), o.ms);
  const n = toNum(nW), cv = o.cv ?? 0;
  const ind = n * Math.sqrt((o.unet / toNum(o.mnet)) ** 2 + cv ** 2 / n);
  const sh = n * Math.sqrt((o.us / toNum(o.ms)) ** 2 + cv ** 2 / o.ns);
  const total = o.returned ? nW : add(nW, q(BigInt(o.ns)));
  const note = o.cv === null ? 'niepewność zaniżona: brak rozrzutu mas' : (o.cvK ?? Infinity) < 5 ? 'U orientacyjna' : undefined;
  return { n: roundHalfUp(total), nRaw: fixed(total, 3), u: Math.hypot(ind, sh), ind, sh, note };
}

/** The user's example: pattern 24 g, a box up to 26 g is still plausible → ±1/12 (≈8,3 %) of the pattern's MasaR. */
export const MASAR_TOL = 1 / 12;

/** A box's label MasaR against the pattern's: same, within tolerance (highlight), or over (confirm before saving). */
export function masaRCheck(patternG: string, boxG: string): { level: 'same' | 'tol' | 'over'; pct: number } {
  const p = Number(patternG), b = Number(boxG), d = Math.abs(b - p) / p;
  return { level: d === 0 ? 'same' : d <= MASAR_TOL + 1e-9 ? 'tol' : 'over', pct: Math.round(d * 1000) / 10 };
}
