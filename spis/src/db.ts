import Dexie, { type Table } from 'dexie';
import type { CartonPattern, Rack, Tare, DeviceSettings, Entry, Inventory, Item, Location, Photo, ProfileRecord, Session } from './types';
import { lookupKey } from './core/gtin';
import type { Hit } from './core/resolve';

export class SpisDB extends Dexie {
  inventories!: Table<Inventory, string>;
  sessions!: Table<Session, string>;
  items!: Table<Item, [string, string]>;
  locations!: Table<Location, [string, string]>;
  profile!: Table<ProfileRecord, string>;
  entries!: Table<Entry, string>;
  kv!: Table<{ key: string; value: unknown }, string>;
  photos!: Table<Photo, string>;
  patterns!: Table<CartonPattern, string>;
  racks!: Table<Rack, string>;
  tares!: Table<Tare, string>;

  constructor() {
    // DAN-2: a write is confirmed only after it is flushed to disk.
    super('spis', { chromeTransactionDurability: 'strict' });
    this.version(1).stores({
      inventories: 'id',
      sessions: 'id, inventoryId, status',
      items: '[inventoryId+key], inventoryId, *aliasKeys',
      locations: '[inventoryId+code], inventoryId',
      profile: 'id, inventoryId, sessionId, [inventoryId+itemKey]',
      entries: 'id, sessionId, [sessionId+ts], [sessionId+uniqueId], [sessionId+locationCode], [sessionId+kind], corrects, *supersedes',
      kv: 'key',
    });
    this.version(2).stores({ photos: 'id, sessionId' }); // XR-4
    this.version(3).stores({ patterns: 'id, &code' }); // carton patterns, keyed by the normalised code (lookupKey)
    this.version(4).stores({ racks: 'id, &name, *codes' }); // racks and the codes that belong on them
    this.version(5).stores({ tares: 'id, &name' }); // named tares picked when weighing
  }
}

export const db = new SpisDB();

export const uuid = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

const DEFAULTS: Omit<DeviceSettings, 'deviceId' | 'deviceName'> = {
  prefix: '', maxGap: 50, minLen: 4, replacement: '', sepStatus: 'unknown', sound: true, vibrate: true, theme: 'auto',
};

export async function loadSettings(): Promise<DeviceSettings> {
  const row = await db.kv.get('settings');
  if (row) return { ...DEFAULTS, ...(row.value as DeviceSettings) };
  const s: DeviceSettings = { deviceId: uuid(), deviceName: /Android/.test(navigator.userAgent) ? 'Android' : /iPhone|iPad/.test(navigator.userAgent) ? 'iOS' : 'Komputer', ...DEFAULTS };
  await db.kv.put({ key: 'settings', value: s });
  return s;
}

export const saveSettings = (s: DeviceSettings) => db.kv.put({ key: 'settings', value: s });

/** One atomic write; resolves only after commit (feedback comes after this). */
export async function commit(entries: Entry[], sessionPatch?: Partial<Session> & { id: string }, profile: ProfileRecord[] = [], photos: Photo[] = []) {
  await db.transaction('rw', [db.entries, db.sessions, db.profile, db.photos], async () => {
    await db.entries.bulkAdd(entries);
    if (profile.length) await db.profile.bulkAdd(profile);
    if (photos.length) await db.photos.bulkAdd(photos);
    if (sessionPatch) await db.sessions.update(sessionPatch.id, sessionPatch);
  });
}

/** The rack (from the database) a code belongs to, if any. */
export const rackOf = (codes: string[]) => db.racks.where('codes').anyOf(codes.map(lookupKey)).first();

export async function lookup(inventoryId: string, code: string): Promise<Hit[]> {
  const k = `${inventoryId}|${lookupKey(code)}`;
  const items = await db.items.where('aliasKeys').equals(k).toArray();
  return items.map((it) => ({
    itemKey: it.key,
    factor: it.aliases.find((a) => `${inventoryId}|${lookupKey(a.code)}` === k)?.factor ?? '1',
  }));
}

/** LCZ-4/5 for one record, using indexes only (fast at 10 000 entries). */
export async function inForce(e: Entry): Promise<boolean> {
  if (await db.entries.where('supersedes').equals(e.id).count()) return false;
  for (const c of await db.entries.where('corrects').equals(e.id).toArray()) {
    if (c.kind === 'void') return false;
    const undone = await db.entries.where('corrects').equals(c.id).filter((x) => x.kind === 'void').count();
    if (!undone) return false;
  }
  return true;
}

/** SKN-8: the unique ID already counted (in force) for this item in this session. */
export async function findCounted(sessionId: string, itemKey: string, uniqueId: string): Promise<Entry | undefined> {
  const cands = await db.entries.where('[sessionId+uniqueId]').equals([sessionId, uniqueId]).toArray();
  for (const c of cands.filter((x) => x.itemKey === itemKey && !x.kind).sort((a, b) => b.ts.localeCompare(a.ts))) {
    if (await inForce(c)) return c;
  }
  return undefined;
}

export const sessionRange = (sessionId: string, from: string | typeof Dexie.minKey = Dexie.minKey) =>
  db.entries.where('[sessionId+ts]').between([sessionId, from], [sessionId, Dexie.maxKey], true, true);

export const locationRecords = (sessionId: string, code: string) =>
  db.entries.where('[sessionId+locationCode]').equals([sessionId, code]).toArray();

/** Locations closed in this session (POZ-4 progress), superseded marks excluded. */
export async function closedLocations(sessionId: string): Promise<Map<string, 'loc_done' | 'loc_empty'>> {
  const marks = await db.entries.where('[sessionId+kind]').anyOf([[sessionId, 'loc_done'], [sessionId, 'loc_empty']]).toArray();
  const m = new Map<string, 'loc_done' | 'loc_empty'>();
  if (!marks.length) return m;
  const dead = new Set((await db.entries.where('supersedes').anyOf(marks.map((x) => x.id)).toArray()).flatMap((e) => e.supersedes ?? []));
  for (const x of marks.sort((a, b) => a.ts.localeCompare(b.ts))) if (!dead.has(x.id)) m.set(x.locationCode, x.kind as 'loc_done' | 'loc_empty');
  return m;
}

/** This device's own open session. Sessions imported from other devices (DAN-5) keep their status but are never "ours". */
export async function openSession(): Promise<Session | undefined> {
  const dev = ((await db.kv.get('settings'))?.value as DeviceSettings | undefined)?.deviceId;
  return db.sessions.where('status').equals('open').filter((s) => s.deviceId === dev).first();
}

/** LCZ-3: while a round-2 session of this inventory is open here, the other sessions' data stays hidden (blind). */
export async function blindSession(inventoryId: string): Promise<Session | undefined> {
  const s = await openSession();
  return s?.round === 2 && s.inventoryId === inventoryId ? s : undefined;
}
