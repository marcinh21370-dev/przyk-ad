export type Method =
  | 'scan_each' | 'manual' | 'expression' | 'label_full' | 'weight'
  | 'reel_calc' | 'xray_counter' | 'machine_counter' | 'photo';

export const METHOD_LABEL: Record<Method, string> = {
  scan_each: 'skan po sztuce', manual: 'ręcznie', expression: 'kalkulator',
  label_full: 'z etykiety (plomba)', weight: 'waga', reel_calc: 'średnica rolki',
  xray_counter: 'licznik RTG', machine_counter: 'odczyt z maszyny', photo: 'zdjęcie',
};

export type Condition = 'sprawny' | 'uszkodzony' | 'do_likwidacji';

/** DAN-1. Append-only. `u` present ⇒ estimate (null = undetermined). */
export interface Entry {
  id: string;
  sessionId: string;
  ts: string;
  locationCode: string;
  itemKey: string;
  rawCode: string;
  uniqueId?: string;
  lot?: string;
  dateCode?: string;
  owner: string;
  qty: string;
  unit: string;
  method: Method;
  u?: number | null;
  inputs: Record<string, unknown>;
  corrects?: string;
  supersedes?: string[];
  reason?: string;
  condition?: Condition;
  photoId?: string;
  note?: string;
  /** void = undo correction; loc_done / loc_empty = location result (P5). Absent = count. */
  kind?: 'void' | 'loc_done' | 'loc_empty';
}

export interface ReelType { id: string; name: string; hub: string }
/** d and the certificate's standard uncertainty u in the scale's unit. */
export interface Scale { id: string; name: string; unit: 'kg' | 'g'; d: string; u?: string }

export interface InventoryConfig {
  locationPrefix: string;
  assetPrefix: string;
  /** X-ray counter accuracy δ as a decimal fraction ('' = exact). */
  xrayDelta: string;
  uD: string;
  scales: Scale[];
  reelTypes: ReelType[];
}

export interface Inventory {
  id: string;
  name: string;
  area: string;
  cutoff: string;
  team: string;
  responsible: string;
  createdAt: string;
  coordinator: boolean;
  config: InventoryConfig;
  itemCount: number;
  locationCount: number;
  round2Locations?: string[];
}

export interface Session {
  id: string;
  inventoryId: string;
  round: 1 | 2;
  person: string;
  deviceId: string;
  deviceName: string;
  status: 'open' | 'closed';
  createdAt: string;
  closedAt?: string;
  seed: number;
  mode: 'a' | 'b' | 'c';
  currentLocation: string | null;
  locationSince?: string;
  recount?: { locationCode: string; ids: string[] } | null;
  /** POZ-2: unknown code → index chosen once in this session. */
  assignments: Record<string, string>;
  /** POZ-3: codes seen without a master file. */
  localItems: Record<string, { name?: string; unit: string }>;
  scannerCheck?: { ts: string; result: string };
  /** DAN-6/DAN-7: last full copy (JSON) that left the device. */
  lastBackup?: { ts: string; total: number; sha256: string };
  /** SKN-7: number of label_full choices so far (index of the next seeded draw). */
  labelChoices?: number;
}

export interface Item {
  inventoryId: string;
  key: string;
  name: string;
  unit: string;
  kind: 'qty' | 'unique';
  owner: string;
  abc: string;
  msl: string;
  aliases: { code: string; factor: string }[];
  /** `${inventoryId}|${lookupKey}` for the index itself and every alias. */
  aliasKeys: string[];
}

export interface Location { inventoryId: string; code: string; name: string; type: string; owner: string }

export interface ProfileRecord {
  id: string;
  inventoryId: string;
  itemKey: string;
  mpn?: string;
  kind: 'unit_mass' | 'cv' | 'reel_point';
  value: Record<string, string | number>;
  sessionId: string;
  round: 1 | 2;
  sourceEntryId?: string;
  ts: string;
}

/** XR-4 evidence: thumbnail with the approved markers (≤ 200 KB JPEG). */
export interface Photo { id: string; sessionId: string; entryId: string; ts: string; dataUrl: string; w: number; h: number; bytes: number }

/**
 * Carton pattern from a production label (photo + data): pieces per full carton, mass of one piece and the
 * empty carton (tara), so a part-full carton is counted by weight without pouring it out. Masses in grams.
 */
/** unitMassG = MasaR of the (first) detail; massR2G = MasaR of the second detail when the carton holds sets of two. taraG may be empty: tara is then picked from the list. */
export interface CartonPattern { id: string; code: string; name: string; pcs: number; unitMassG: string; massR2G?: string; runnerMassG?: string; taraG: string; /** details the set consists of (e.g. the yellow labels' codes) */ parts?: { code: string; name: string }[]; note?: string; photo?: string; /** photo of the part itself (the housing), shown after the scan */ image?: string; updatedAt: string }

/** Rack from the protected database: the codes (labels) that belong on it. Changed only in „Baza danych”. */
export interface Rack { id: string; name: string; codes: string[]; names: Record<string, string>; /** label photos (data URL) by code */ photos?: Record<string, string>; updatedAt: string }

export interface DeviceSettings {
  deviceId: string;
  deviceName: string;
  prefix: string;
  maxGap: number;
  minLen: number;
  replacement: string;
  sepStatus: 'unknown' | 'ok' | 'missing';
  sound: boolean;
  vibrate: boolean;
  theme: 'auto' | 'light' | 'dark';
}

/** A named empty-container mass (carton, box, crate) picked when weighing. */
export interface Tare { id: string; name: string; grams: string; updatedAt: string }
