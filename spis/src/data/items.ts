import type { Inventory, Session } from '../types';
import { db, lookup } from '../db';
import { lookupKey } from '../core/gtin';
import { resolveHits } from '../core/resolve';
import { mul, parseDecimal, toDecimal } from '../core/qty';
import type { Label } from '../core/scan';

export interface ItemInfo {
  key: string; name: string; unit: string; owner: string; kind: 'qty' | 'unique';
  inMaster: boolean; unknown?: boolean; assigned?: boolean; isNew?: boolean;
}

export type Resolved = { kind: 'one'; item: ItemInfo; factor: string } | { kind: 'many'; options: string[] } | { kind: 'unknown'; code: string };

export const isAssetCode = (inv: Inventory, code: string) => {
  const pre = inv.config.assetPrefix.trim().toUpperCase();
  return !!pre && code.startsWith(pre);
};

/** D4: owner from the master file, else the location's default owner, else „zakład”. */
export async function itemInfo(inv: Inventory, key: string, locOwner?: string): Promise<ItemInfo> {
  const it = await db.items.get([inv.id, key]);
  if (!it) throw new Error(`Indeks ${key} nie istnieje w kartotece`);
  return { key: it.key, name: it.name, unit: it.unit, owner: it.owner || locOwner || 'zakład', kind: it.kind, inMaster: true };
}

/** POZ-2/POZ-3: the codes of one label → item. Session assignment, then master file and aliases, else (no master file) the code itself. */
export async function resolveItem(inv: Inventory, session: Session, codes: string[], locOwner?: string): Promise<Resolved> {
  const assigned = codes.map((c) => session.assignments[lookupKey(c)]).find(Boolean);
  if (assigned) return { kind: 'one', item: { ...(await itemInfo(inv, assigned, locOwner)), assigned: true }, factor: '1' };
  const res = resolveHits(await Promise.all(codes.map((c) => lookup(inv.id, c))));
  if (res.kind === 'one') return { kind: 'one', item: await itemInfo(inv, res.itemKey, locOwner), factor: res.factor };
  if (res.kind === 'many') return { kind: 'many', options: res.options };
  const code = lookupKey(codes[0]);
  if (inv.itemCount > 0 && !isAssetCode(inv, code)) return { kind: 'unknown', code };
  const li = session.localItems[code];
  return { kind: 'one', factor: '1', item: { key: code, name: li?.name ?? '', unit: li?.unit ?? 'szt', owner: locOwner || 'zakład', kind: isAssetCode(inv, code) ? 'unique' : 'qty', inMaster: false, isNew: !li } };
}

/** D5: inventory numbers are unique IDs of their own; other items take the ID from the label (SSCC, SN, 3S, S). */
export const uniqueIdOf = (item: ItemInfo, label: Label) => (item.kind === 'unique' ? `INV:${lookupKey(label.codes[0])}` : label.uniqueId);

/** D6: label quantity in the base unit (AI 37 counts packages of the AI 02 GTIN). */
export const labelQtyBase = (label: Label, factor: string) =>
  label.qty!.src === '37' ? toDecimal(mul(parseDecimal(label.qty!.value), parseDecimal(factor)))! : label.qty!.value;
