import type { CanonicalStore } from '../canonical/store';

/**
 * Everything the read routes need, loaded once per request: the store's snapshot plus the fields the screens
 * add (codes, in-progress flags, model categories, device and panel extras, and the fields migration 21 added).
 */
type Snapshot = ReturnType<CanonicalStore['snapshot']>;
type Raw = Record<string, any>;

export interface Model {
  s: Snapshot;
  siteCode: Map<string, string>;
  siteByCode: Map<string, string>;
  circuitCode: Map<string, string>;
  circuitByCode: Map<string, string>;
  inProgress: Set<string>;
  partModel: Map<string, { category: string | null; specs: Raw | null }>;
  device: Map<string, { osVersion: string | null; eosImageUrl: string | null; unsupportedTransceivers: boolean; transceiverVendor: string | null }>;
  panel: Map<string, { rackUnit: string | null; connectorType: string | null; naming: Raw | null }>;
  site: Map<string, { template: string | null; patchMatrixDescription: string | null }>;
  /** A wave's partner company (other circuits name it on their partner end). */
  partnerCompany: Map<string, string | null>;
  connection: Map<string, { fiberCount: number | null; breakoutNotes: string | null }>;
  /** Our end of a circuit as its fiber record describes it, by endpoint ID. */
  endpoint: Map<string, { location: string | null; datacenter: string | null; cableType: string | null }>;
  /** The item's code, notes and list position (items carried over from the earlier JSON-file tool), by asset ID. */
  asset: Map<string, { code: string | null; notes: string | null; importPosition: number | null }>;
  /** The same for a cable stock at a location, by `${stockId}:${locationId}`. */
  stockAt: Map<string, { code: string | null; importPosition: number | null }>;
  /** When a carried-over item was assigned, by allocation ID. */
  assignedDate: Map<string, string>;
  archived: Set<string>;
  /** Position of each circuit in creation order. The import follows the file, so this is the file's order. */
  circuitOrder: Map<string, number>;
  /** Position of each local patch in creation order. */
  patchOrder: Map<string, number>;
}

const json = (v: unknown): Raw | null => (typeof v === 'string' ? JSON.parse(v) : null);
const str = (v: unknown): string | null => (v == null ? null : String(v));

export function loadModel(store: CanonicalStore): Model {
  const s = store.snapshot();
  const siteCode = new Map<string, string>();
  const siteByCode = new Map<string, string>();
  for (const r of store.rows('SELECT id, code FROM sites')) {
    const code = str(r.code) ?? String(r.id);
    siteCode.set(String(r.id), code);
    siteByCode.set(code.toLowerCase(), String(r.id));
  }
  const circuitCode = new Map<string, string>();
  const circuitByCode = new Map<string, string>();
  const circuitOrder = new Map<string, number>();
  for (const r of store.rows('SELECT rowid, id, code FROM circuits')) {
    const code = str(r.code) ?? String(r.id);
    circuitCode.set(String(r.id), code);
    circuitByCode.set(code.toLowerCase(), String(r.id));
    circuitOrder.set(String(r.id), Number(r.rowid));
  }
  const inProgress = new Set<string>();
  const patchOrder = new Map<string, number>();
  for (const r of store.rows('SELECT rowid, id, in_progress FROM local_patches')) {
    if (r.in_progress === 1) inProgress.add(String(r.id));
    patchOrder.set(String(r.id), Number(r.rowid));
  }
  const partModel = new Map(store.rows('SELECT id, category, specs FROM part_models')
    .map(r => [String(r.id), { category: str(r.category), specs: json(r.specs) }]));
  const device = new Map(store.rows('SELECT id, os_version, eos_image_url, unsupported_transceivers, transceiver_vendor FROM devices')
    .map(r => [String(r.id), { osVersion: str(r.os_version), eosImageUrl: str(r.eos_image_url), unsupportedTransceivers: r.unsupported_transceivers === 1, transceiverVendor: str(r.transceiver_vendor) }]));
  const panel = new Map(store.rows('SELECT id, rack_unit, connector_type, naming FROM panels')
    .map(r => [String(r.id), { rackUnit: str(r.rack_unit), connectorType: str(r.connector_type), naming: json(r.naming) }]));
  const num = (v: unknown): number | null => (v == null ? null : Number(v));
  const site = new Map(store.rows('SELECT site_id, template, patch_matrix_description FROM site_details')
    .map(r => [String(r.site_id), { template: str(r.template), patchMatrixDescription: str(r.patch_matrix_description) }]));
  const partnerCompany = new Map(store.rows('SELECT circuit_id, partner_company FROM circuit_details').map(r => [String(r.circuit_id), str(r.partner_company)]));
  const connection = new Map(store.rows('SELECT patch_id, fiber_count, breakout_notes FROM connection_details')
    .map(r => [String(r.patch_id), { fiberCount: num(r.fiber_count), breakoutNotes: str(r.breakout_notes) }]));
  const endpoint = new Map(store.rows('SELECT id, location, datacenter, cable_type FROM endpoints')
    .map(r => [String(r.id), { location: str(r.location), datacenter: str(r.datacenter), cableType: str(r.cable_type) }]));
  const asset = new Map(store.rows('SELECT id, code, notes, import_position FROM assets')
    .map(r => [String(r.id), { code: str(r.code), notes: str(r.notes), importPosition: num(r.import_position) }]));
  const stockAt = new Map(store.rows('SELECT stock_id, location_id, code, import_position FROM bulk_stock_balances')
    .map(r => [`${String(r.stock_id)}:${String(r.location_id)}`, { code: str(r.code), importPosition: num(r.import_position) }]));
  const assignedDate = new Map(store.rows('SELECT id, assigned_date FROM allocations WHERE assigned_date IS NOT NULL').map(r => [String(r.id), String(r.assigned_date)]));
  const archived = new Set(s.archivedRecords.map(a => a.id));
  return { s, siteCode, siteByCode, circuitCode, circuitByCode, inProgress, partModel, device, panel, site, partnerCompany, connection, endpoint, asset, stockAt, assignedDate, archived, circuitOrder, patchOrder };
}

/** Sorts circuit IDs in list order (see circuitOrder). */
export function inCircuitOrder(m: Model, ids: string[]): string[] {
  return ids.sort((a, b) => (m.circuitOrder.get(a) ?? 0) - (m.circuitOrder.get(b) ?? 0));
}

/** A site's ID from its code in a URL (codes are matched ignoring case; a raw ID also works). */
export function siteId(m: Model, code: string): string | undefined {
  return m.siteByCode.get(code.toLowerCase()) ?? (m.siteCode.has(code) ? code : undefined);
}

export function circuitId(m: Model, code: string): string | undefined {
  return m.circuitByCode.get(code.toLowerCase()) ?? (m.circuitCode.has(code) ? code : undefined);
}
