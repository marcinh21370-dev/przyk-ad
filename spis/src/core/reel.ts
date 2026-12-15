/** KAL-4: reel count from the winding diameter, calibrated on reels of the same 1P/MPN and reel type. */
export interface ReelPoint { id: string; N: number; D: number; hub: number }
export interface ReelPattern { a: number; ra: number; rw: number | null; m: number; refN: number; key: string }

/** FNV-1a: short stable id of the set of calibration points (KAL-5: entries sharing a pattern share r_a). */
const fnv = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
};

export function reelPattern(points: ReelPoint[], uD: number): ReelPattern | null {
  if (!points.length) return null;
  const as = points.map((p) => p.N / (p.D ** 2 - p.hub ** 2));
  const m = as.length, a = as.reduce((x, y) => x + y, 0) / m;
  let ra: number, rw: number | null;
  if (m >= 3) {
    const s = Math.sqrt(as.reduce((x, y) => x + (y - a) ** 2, 0) / (m - 1));
    rw = s / a;
    ra = s / (a * Math.sqrt(m));
  } else {
    rw = null; // spread between reels unknown with 1–2 points
    ra = Math.max(...points.map((p) => (2 * p.D * uD) / (p.D ** 2 - p.hub ** 2)));
  }
  return { a, ra, rw, m, refN: points.reduce((x, p) => x + p.N, 0) / m, key: `reel:${fnv(points.map((p) => p.id).sort().join(','))}` };
}

/** N = a·(D² − d_p²); u_N = √((2·a·D·u_D)² + (N·r_w)² + (N·r_a)²). */
export function reelCount(pt: ReelPattern, D: number, hub: number, uD: number) {
  const N = pt.a * (D ** 2 - hub ** 2);
  const ind = Math.hypot(2 * pt.a * D * uD, N * (pt.rw ?? 0));
  const sh = N * pt.ra;
  return {
    N, n: Math.round(N), u: Math.hypot(ind, sh), ind, sh,
    note: pt.rw === null ? 'niepewność zaniżona: nieznany rozrzut między rolkami' : undefined,
    almostEmpty: N < 0.1 * pt.refN,
  };
}
