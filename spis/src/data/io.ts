import type { CartonPattern, Rack, Tare, Entry, Inventory, Item, Location, Photo, ProfileRecord, Session } from '../types';
import { METHOD_LABEL } from '../types';
import { db, nowIso, openSession } from '../db';
import { planMerge } from '../core/merge';
import { wrapJson, unwrapJson } from '../core/exportJson';
import { buildXlsx, type Cell } from '../core/xlsx';
import { toCsv } from '../core/csv';
import { effective, entryStatus, expandedU, isEstimate, sumEntries } from '../core/entries';
import { pl } from '../core/qty';
import { lookupKey } from '../core/gtin';

export interface SessionExport { exportedAt: string; inventory: Inventory; sessions: Session[]; entries: Entry[]; profile: ProfileRecord[]; photos?: Photo[] }
export interface PackagePayload { inventory: Omit<Inventory, 'coordinator'>; round: 1 | 2; items: Omit<Item, 'aliasKeys'>[]; locations: Location[]; patterns?: CartonPattern[]; racks?: Rack[]; tares?: Tare[] }

export async function share(data: BlobPart, filename: string, type: string): Promise<'shared' | 'downloaded'> {
  const file = new File([data], filename, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') throw new Error('Udostępnianie anulowane');
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return 'downloaded';
}

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/gi, 'l').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'spis';
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})/, '$1-');
export const fileBase = (inv: Inventory, s?: Session) => `spis_${slug(inv.name)}${s ? `_${slug(s.person)}_R${s.round}` : ''}_${stamp()}`;
export const localTime = (iso: string) => new Date(iso).toLocaleString('pl-PL');

async function sessionData(sessionId: string) {
  const session = (await db.sessions.get(sessionId))!;
  const inventory = (await db.inventories.get(session.inventoryId))!;
  const entries = await db.entries.where('sessionId').equals(sessionId).toArray();
  entries.sort((a, b) => a.ts.localeCompare(b.ts));
  const profile = await db.profile.where('sessionId').equals(sessionId).toArray();
  return { session, inventory, entries, profile };
}

/** DAN-4: full copy with SHA-256. */
export async function exportJson(sessionId: string) {
  const { session, inventory, entries, profile } = await sessionData(sessionId);
  const photos = await db.photos.where('sessionId').equals(sessionId).toArray();
  const payload: SessionExport = { exportedAt: new Date().toISOString(), inventory, sessions: [session], entries, profile, photos };
  const { text, sha256 } = await wrapJson('spis-eksport', payload);
  return { text, sha256, filename: `${fileBase(inventory, session)}.json` };
}

async function names(inventoryId: string, session: Session) {
  const m = new Map<string, string>();
  await db.items.where('inventoryId').equals(inventoryId).each((it) => m.set(it.key, it.name));
  for (const [k, v] of Object.entries(session.localItems)) if (v.name && !m.has(k)) m.set(k, v.name);
  return m;
}

const uCell = (e: Pick<Entry, 'u'>): Cell => (e.u === undefined ? '' : e.u === null ? 'nieokreślona' : expandedU(e.u));
/** Estimate notes for people: KAL-3/4 remarks and section 3 „z rozdzielczości”. */
const photoNote = (e: Entry) => {
  const p = e.inputs.photo as { auto: number; kept: number; added: number } | undefined;
  return p ? `zdjęcie: podpowiedzi ${p.auto}, zachowane ${p.kept}, dodane ręcznie ${p.added}` : '';
};
const noteCell = (e: Entry) => [e.inputs.uNote, e.inputs.uRes ? 'u masy z rozdzielczości' : '', e.inputs.unknown ? 'kod nieznany' : '', photoNote(e), e.inputs.serial ? 'tryb seryjny' : '', e.note].filter(Boolean).join('; ');

/** DAN-4: XLSX for people — codes, lots and IDs always text cells (AK-13). */
export async function exportXlsx(sessionId: string) {
  const { session, inventory, entries } = await sessionData(sessionId);
  const nm = await names(inventory.id, session);
  const st = entryStatus(entries);
  const locs = await db.locations.where('inventoryId').equals(inventory.id).toArray();
  const eff = effective(entries);
  const rows: Cell[][] = [[
    'Lp.', 'Data i czas', 'Lokalizacja', 'Indeks', 'Nazwa', 'Kod (odczyt)', 'Unikalne ID', 'Partia', 'Kod daty', 'Właściciel',
    'Ilość', 'Jednostka', 'Metoda', '± U', 'Szacunek', 'Stan', 'Status wpisu', 'Rodzaj', 'Koryguje wpis', 'Powód', 'Zastępuje wpisów', 'Uwagi', 'ID wpisu',
  ]];
  entries.forEach((e, i) => rows.push([
    i + 1, localTime(e.ts), e.locationCode, e.itemKey, nm.get(e.itemKey) ?? '', e.rawCode, e.uniqueId ?? '', e.lot ?? '', e.dateCode ?? '', e.owner,
    e.kind ? '' : Number(e.qty), e.unit, e.kind ? '' : METHOD_LABEL[e.method], uCell(e), isEstimate(e) ? 'tak' : '', e.condition ?? '',
    st.get(e.id) ?? '', e.kind === 'loc_done' ? 'lokalizacja zakończona' : e.kind === 'loc_empty' ? 'lokalizacja pusta' : e.kind === 'void' ? 'cofnięcie' : 'liczenie',
    e.corrects ?? '', e.reason ?? '', e.supersedes?.length ?? '', noteCell(e), e.id,
  ]));
  // Each counted scan of a folder label is one carton (inputs.carton).
  const cartons = (r: { itemKey: string; owner: string; unit: string; locationCode?: string }) =>
    eff.filter((e) => !e.kind && e.inputs?.carton && e.itemKey === r.itemKey && e.owner === r.owner && e.unit === r.unit && (r.locationCode === undefined || e.locationCode === r.locationCode)).length;
  const sumRows = (byLoc: boolean): Cell[][] => [
    [...(byLoc ? ['Lokalizacja'] : []), 'Indeks', 'Nazwa', 'Właściciel', 'Ilość', 'Jednostka', '± U', 'Szacunek', 'Wpisów', 'Kartonów', 'Uwagi'],
    ...sumEntries(eff, byLoc).map((r) => [...(byLoc ? [r.locationCode ?? ''] : []), r.itemKey, nm.get(r.itemKey) ?? '', r.owner, Number(r.qty), r.unit, uCell(r), r.estimate ? 'tak' : '', r.count, cartons(r) || '', r.notes?.join('; ') ?? '']),
  ];
  const marks = new Map(eff.filter((e) => e.kind).map((e) => [e.locationCode, e.kind]));
  const counted = new Map<string, number>();
  for (const e of eff) if (!e.kind) counted.set(e.locationCode, (counted.get(e.locationCode) ?? 0) + 1);
  const allLocs = new Map(locs.map((l) => [l.code, l.name]));
  for (const c of [...counted.keys(), ...marks.keys()]) if (!allLocs.has(c)) allLocs.set(c, '');
  const locRows: Cell[][] = [['Kod', 'Nazwa', 'Status', 'Wpisów'], ...[...allLocs].map(([code, name]) => [
    code, name, marks.get(code) === 'loc_empty' ? 'pusta' : marks.get(code) === 'loc_done' ? 'zakończona' : counted.has(code) ? 'w toku' : 'niepoliczona', counted.get(code) ?? 0,
  ])];
  const info: Cell[][] = [['Pole', 'Wartość'],
    ['Spis', inventory.name], ['Pole spisowe', inventory.area], ['Zespół', inventory.team], ['Osoba mat. odpowiedzialna', inventory.responsible],
    ['Sesja', session.id], ['Runda', session.round], ['Osoba / zespół', session.person], ['Urządzenie', session.deviceName], ['Status sesji', session.status === 'open' ? 'otwarta' : 'zamknięta'],
    ['Eksport', localTime(new Date().toISOString())], ['Uwaga', 'Szacunki (± U, U = 2u) nie są liczbami dokładnymi; decyzję podejmuje komisja.']];
  const bytes = buildXlsx([
    { name: 'Wpisy', rows, widths: [6, 18, 14, 18, 28, 26, 18, 12, 9, 12, 10, 8, 16, 8, 9, 12, 12, 18, 12, 16, 10, 16, 36] },
    { name: 'Sumy', rows: sumRows(false), widths: [18, 30, 14, 12, 9, 8, 9, 8, 9] },
    { name: 'Sumy wg lokalizacji', rows: sumRows(true), widths: [14, 18, 30, 14, 12, 9, 8, 9, 8, 9] },
    { name: 'Lokalizacje', rows: locRows, widths: [14, 30, 14, 8] },
    { name: 'Info', rows: info, widths: [26, 60] },
  ]);
  return { bytes, filename: `${fileBase(inventory, session)}.xlsx` };
}

/** DAN-4: CSV for systems — entries in force, `;`, decimal comma, codes quoted. */
export async function exportCsv(sessionId: string) {
  const { session, inventory, entries } = await sessionData(sessionId);
  const head = ['id_wpisu', 'data_czas', 'lokalizacja', 'indeks', 'kod', 'unikalne_id', 'partia', 'kod_daty', 'wlasciciel', 'ilosc', 'jednostka', 'metoda', 'U', 'szacunek', 'stan', 'sesja', 'runda', 'osoba'];
  const rows = effective(entries).filter((e) => !e.kind).map((e) => [
    e.id, e.ts, e.locationCode, e.itemKey, e.rawCode, e.uniqueId ?? '', e.lot ?? '', e.dateCode ?? '', e.owner, pl(e.qty), e.unit, e.method,
    e.u === undefined ? '' : e.u === null ? 'nieokreslona' : String(expandedU(e.u)), isEstimate(e) ? '1' : '0', e.condition ?? '', session.id, String(session.round), session.person,
  ]);
  return { text: toCsv([head, ...rows], new Set([2, 3, 4, 5, 6, 7])), filename: `${fileBase(inventory, session)}.csv` };
}

/**
 * DAN-9: package for devices joining the inventory. Never contains counts; the round-2 package adds only
 * the list of whole locations to recount (section 3: nothing else from round 1).
 */
export async function exportPackage(inventoryId: string, round2?: string[], noPhotos = false) {
  if (round2) await db.inventories.update(inventoryId, { round2Locations: round2 });
  const inv = (await db.inventories.get(inventoryId))!;
  const items = (await db.items.where('inventoryId').equals(inventoryId).toArray()).map(({ aliasKeys: _, ...it }) => it);
  const locations = await db.locations.where('inventoryId').equals(inventoryId).toArray();
  const { coordinator: _c, round2Locations: _r, ...inventory } = inv;
  const payload: PackagePayload = { inventory: round2 ? { ...inventory, round2Locations: round2 } : inventory, round: round2 ? 2 : 1, items, patterns: (await db.patterns.toArray()).map((p) => (noPhotos ? { ...p, photo: undefined, image: undefined } : p)), racks: (await db.racks.toArray()).map((r) => (noPhotos ? { ...r, photos: undefined } : r)), tares: await db.tares.toArray(), locations };
  const { text, sha256 } = await wrapJson('spis-pakiet', payload);
  return { text, sha256, filename: `pakiet${round2 ? '_runda2' : ''}_${fileBase(inv)}.json` };
}

/** DAN-6/DAN-7: remember the last full copy that left the device. */
export async function markBackup(sessionId: string, sha256: string) {
  const total = await db.entries.where('sessionId').equals(sessionId).count();
  await db.sessions.update(sessionId, { lastBackup: { ts: nowIso(), total, sha256 } });
}

export interface ImportResult { inventory: Inventory; created: boolean; sessions: number; entries: number; known: number; closedSkipped: number }

/**
 * DAN-5: sessions from other devices (JSON export), merged by entry and profile record id (idempotent).
 * LCZ-3: sessions of another round only after the open session on this device is closed.
 */
export async function importSessions(text: string, deviceId: string): Promise<ImportResult> {
  const { payload } = await unwrapJson<SessionExport>(text, 'spis-eksport');
  const open = await openSession();
  const other = payload.sessions.find((s) => open && s.round !== open.round);
  if (open && other) throw new Error(`Na tym urządzeniu jest otwarta sesja rundy ${open.round}. Import sesji rundy ${other.round} jest możliwy po jej zamknięciu (LCZ-3).`);
  let inventory = await db.inventories.get(payload.inventory.id);
  const created = !inventory;
  let res!: ImportResult;
  await db.transaction('rw', [db.inventories, db.sessions, db.entries, db.profile, db.photos], async () => {
    if (!inventory) {
      // Without the package this device has no master file or location list: counts stay as imported.
      inventory = { ...payload.inventory, coordinator: false, itemCount: 0, locationCount: 0 };
      await db.inventories.add(inventory);
    }
    const local = (await db.sessions.bulkGet(payload.sessions.map((s) => s.id))).filter((s): s is Session => !!s);
    const plan = planMerge({
      sessions: new Map(local.map((s) => [s.id, s])),
      entryIds: new Set(await db.entries.where('id').anyOf(payload.entries.map((e) => e.id)).primaryKeys()),
      profileIds: new Set(await db.profile.where('id').anyOf(payload.profile.map((p) => p.id)).primaryKeys()),
      photoIds: new Set(await db.photos.where('id').anyOf((payload.photos ?? []).map((p) => p.id)).primaryKeys()),
      deviceId,
    }, payload);
    await db.sessions.bulkPut(plan.sessions);
    await db.entries.bulkAdd(plan.entries);
    await db.profile.bulkAdd(plan.profile);
    await db.photos.bulkAdd(plan.photos);
    res = { inventory, created, sessions: plan.sessions.length, entries: plan.entries.length, known: plan.known, closedSkipped: plan.closedSkipped.length };
  });
  return res;
}

export async function importPackage(text: string): Promise<Inventory> {
  const { payload } = await unwrapJson<PackagePayload>(text, 'spis-pakiet');
  const existing = await db.inventories.get(payload.inventory.id);
  if (existing?.coordinator) throw new Error('To urządzenie jest koordynatorem tego spisu — pakiet nie jest potrzebny');
  const inv: Inventory = { ...payload.inventory, coordinator: false };
  const items: Item[] = payload.items.map((it) => ({ ...it, aliasKeys: [it.key, ...it.aliases.map((a) => a.code)].map((c) => `${inv.id}|${lookupKey(c)}`) }));
  await db.transaction('rw', [db.inventories, db.items, db.locations, db.patterns, db.racks, db.tares], async () => {
    for (const t of payload.tares ?? []) {
      await db.tares.where('name').equals(t.name).delete();
      await db.tares.put(t);
    }
    for (const r of payload.racks ?? []) {
      await db.racks.where('name').equals(r.name).delete();
      await db.racks.put(r);
    }
    for (const p of payload.patterns ?? []) {
      await db.patterns.where('code').equals(p.code).delete(); // the package's version of a pattern wins
      await db.patterns.put(p);
    }
    await db.items.where('inventoryId').equals(inv.id).delete();
    await db.locations.where('inventoryId').equals(inv.id).delete();
    await db.items.bulkAdd(items);
    await db.locations.bulkAdd(payload.locations);
    await db.inventories.put(inv);
  });
  return inv;
}
