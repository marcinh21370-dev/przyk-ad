/** SKN-7: draw number k of a session, from the seed stored in the session (reproducible). */
export function draw(seed: number, k: number): number {
  let t = ((seed ^ Math.imul(k + 1, 0x9e3779b1)) + 0x6d2b79f5) >>> 0; // mulberry32
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** About 10 % of round-2 label_full choices need confirmation by another method. */
export const needsCheck = (seed: number, k: number) => draw(seed, k) < 0.1;
