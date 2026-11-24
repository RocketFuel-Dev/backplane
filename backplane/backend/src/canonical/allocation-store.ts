import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { Resource, allocationInputs } from './allocation-inputs';
import { CanonicalError, notFound, type Tx } from './store';
import { parseInput } from './input';
import { safeStockNumber } from './bulk-stock-read';

/**
 * Inventory assigned to a connection: one item, or a number of cable pieces, is assigned to a patch or
 * released. The legacy app showed an assigned item as in use whether the connection was planned or installed, so there is
 * no separate reservation: an assignment is in use until released.
 */
export const ACTIVE = "state = 'inUse'";

const conflict = (code: string, message: string): never => { throw new CanonicalError(code, message, 409); };

/** Pieces of a cable stock at a location that aren't assigned to a connection. */
export function freePieces(db: DatabaseSync, stockId: string, locationId: string): bigint {
  const balance = db.prepare('SELECT quantity FROM bulk_stock_balances WHERE stock_id=? AND location_id=?').get(stockId, locationId);
  const claimed = db.prepare(`SELECT quantity FROM allocations WHERE stock_id=? AND location_id=? AND ${ACTIVE}`).all(stockId, locationId)
    .reduce((sum, a) => sum + BigInt(safeStockNumber(a.quantity, 1)), 0n);
  return BigInt(safeStockNumber(balance?.quantity ?? 0)) - claimed;
}

/** Assigns an item or cable pieces to a planned or installed connection. An installed one needs them at its site. */
export function assignInventory({ db }: Tx, raw: { patchId: string; resource: Resource; reason: string }): string {
  const input = parseInput(allocationInputs.assign, raw);
  const patch = db.prepare('SELECT * FROM local_patches WHERE id=?').get(input.patchId);
  if (!patch) throw notFound('local_patches');
  if (patch.state !== 'planned' && patch.state !== 'installed') conflict('DEPENDENCY_CONFLICT', 'This connection has ended; inventory can only be assigned to a planned or installed one');
  const r = input.resource;
  let locationId: string;
  if (r.kind === 'asset') {
    const asset = db.prepare('SELECT * FROM assets WHERE id=?').get(r.assetId);
    if (!asset) throw notFound('assets');
    if (db.prepare('SELECT 1 FROM devices WHERE id=?').get(r.assetId)) conflict('DEPENDENCY_CONFLICT', 'A switch or other device is installed at a site, not assigned to a connection');
    if (asset.location_id === null) conflict('DEPENDENCY_CONFLICT', "This item has no recorded location; record where it is first");
    if (db.prepare(`SELECT 1 FROM allocations WHERE asset_id=? AND ${ACTIVE}`).get(r.assetId)) conflict('ALLOCATION_CONFLICT', 'This item is already assigned to another connection or installation');
    locationId = String(asset.location_id);
  } else {
    if (!db.prepare('SELECT 1 FROM bulk_stock WHERE id=?').get(r.stockId)) throw notFound('bulk_stock');
    if (!db.prepare('SELECT 1 FROM inventory_locations WHERE id=?').get(r.locationId)) throw notFound('inventory_locations');
    const free = freePieces(db, r.stockId, r.locationId);
    if (free < BigInt(r.quantity)) conflict('INSUFFICIENT_STOCK', `Only ${free} unassigned pieces are left there; ${r.quantity} requested`);
    locationId = r.locationId;
  }
  if (patch.state === 'installed') requireAtSite(db, locationId, String(patch.site_id));
  const id = randomUUID(); const now = new Date().toISOString();
  db.prepare('INSERT INTO allocations (id, patch_id, asset_id, stock_id, location_id, quantity, state, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, input.patchId, r.kind === 'asset' ? r.assetId : null,
    r.kind === 'bulkStock' ? r.stockId : null, locationId, r.kind === 'asset' ? 1 : r.quantity, 'inUse', now, now);
  return id;
}

/** Makes an assigned item or cable pieces available again. Releasing a released assignment changes nothing. */
export function releaseInventory({ db }: Tx, input: { allocationId: string }): void {
  release(db, parseInput(allocationInputs.release, input).allocationId);
}

function release(db: DatabaseSync, allocationId: string): void {
  const row = db.prepare('SELECT state FROM allocations WHERE id=?').get(allocationId);
  if (!row) throw notFound('allocations');
  if (row.state !== 'released') db.prepare("UPDATE allocations SET state='released', updated_at=? WHERE id=?").run(new Date().toISOString(), allocationId);
}

/** Releases everything assigned to a connection (it ended; those items are available again). */
export function releaseAllFor(db: DatabaseSync, patchId: string): void {
  for (const a of db.prepare(`SELECT id FROM allocations WHERE patch_id=? AND ${ACTIVE}`).all(patchId)) release(db, String(a.id));
}

/** Refuses to install a connection whose assigned inventory is at another location than its site. */
export function requireAssignedAtSite(db: DatabaseSync, patchId: string, siteId: string): void {
  for (const a of db.prepare(`SELECT location_id FROM allocations WHERE patch_id=? AND ${ACTIVE}`).all(patchId)) requireAtSite(db, String(a.location_id), siteId);
}

function requireAtSite(db: DatabaseSync, locationId: string, siteId: string): void {
  if (db.prepare('SELECT site_id FROM inventory_locations WHERE id=?').get(locationId)?.site_id !== siteId) {
    conflict('SITE_CONFLICT', 'The assigned inventory is not at this site; move it here first');
  }
}
