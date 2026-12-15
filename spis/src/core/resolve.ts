export interface Hit { itemKey: string; factor: string }

export type Resolution =
  | { kind: 'one'; itemKey: string; factor: string }
  | { kind: 'many'; options: string[] }
  | { kind: 'none' };

/**
 * POZ-2: each scanned code (e.g. P and 1P of one label) gives a set of candidate indexes.
 * The intersection decides; more than one candidate → the user is asked, never guessed.
 */
export function resolveHits(perCode: Hit[][]): Resolution {
  const sets = perCode.filter((h) => h.length);
  if (!sets.length) return { kind: 'none' };
  const union = [...new Set(sets.flat().map((h) => h.itemKey))];
  const inter = union.filter((k) => sets.every((s) => s.some((h) => h.itemKey === k)));
  const pick = inter.length ? inter : union;
  if (pick.length > 1) return { kind: 'many', options: pick };
  const hit = sets.flat().find((h) => h.itemKey === pick[0])!;
  return { kind: 'one', itemKey: hit.itemKey, factor: hit.factor };
}
