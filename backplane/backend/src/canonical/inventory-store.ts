import type { DatabaseSync } from 'node:sqlite';
import { CanonicalError, notFound, type Tx } from './store';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { parseInput } from './input';
import { inventoryInputs } from './inventory-inputs';
import { recordMovement } from './physical-store';
import { ACTIVE } from './allocation-store';

/** Individual items (transceivers, adapters, switches): registering one, moving it and noting its condition. */

const dependency = (message: string): never => { throw new CanonicalError('DEPENDENCY_CONFLICT', message, 409); };

export function createAsset(tx: Tx, input: z.input<typeof inventoryInputs.createAsset>): string {
  const p = parseInput(inventoryInputs.createAsset, input);
  const { db } = tx;
  if (p.partModelId !== null && !db.prepare('SELECT 1 FROM part_models WHERE id = ?').get(p.partModelId)) throw notFound('part_models');
  if (p.locationId !== null && !db.prepare('SELECT 1 FROM inventory_locations WHERE id = ?').get(p.locationId)) throw notFound('inventory_locations');
  const id = randomUUID();
  db.prepare('INSERT INTO assets (id, part_model_id, serial, part_number, location_id) VALUES (?, ?, ?, ?, ?)').run(id, p.partModelId, p.serial, p.partNumber ?? null, p.locationId);
  const movement = recordMovement(tx, id, null, p.locationId, 'register', p.reason);
  if (p.sourceReference !== null) db.prepare('INSERT INTO inventory_movement_sources VALUES (?, ?)').run(movement, p.sourceReference);
  return id;
}

/** Damaged, retired or (null) fine again. */
export function recordAssetCondition({ db }: Tx, input: z.input<typeof inventoryInputs.recordAssetCondition>): void {
  const p = parseInput(inventoryInputs.recordAssetCondition, input);
  if (!db.prepare('SELECT 1 FROM assets WHERE id = ?').get(p.assetId)) throw notFound('assets');
  db.prepare('UPDATE assets SET condition = ? WHERE id = ?').run(p.condition, p.assetId);
}

/** Moves an item to another site or the warehouse. Assigned items and installed devices stay where they are. */
export function moveAsset(tx: Tx, input: z.input<typeof inventoryInputs.moveAsset>): void {
  const p = parseInput(inventoryInputs.moveAsset, input);
  const { db } = tx;
  const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(p.assetId);
  if (!asset) throw notFound('assets');
  if (!db.prepare('SELECT 1 FROM inventory_locations WHERE id = ?').get(p.toLocationId)) throw notFound('inventory_locations');
  const device = !!db.prepare('SELECT 1 FROM devices WHERE id = ?').get(p.assetId);
  if (device) {
    if (db.prepare("SELECT 1 FROM device_installations WHERE device_id = ? AND state = 'installed'").get(p.assetId)) dependency('This device is installed; uninstall it first');
    if (db.prepare('SELECT 1 FROM installed_device_patch_claims c JOIN device_ports p ON p.id = c.port_id WHERE p.device_id = ? LIMIT 1').get(p.assetId)) dependency('This device has an installed connection; remove it first');
  }
  if (asset.location_id === p.toLocationId) dependency(`This ${device ? 'device' : 'item'} is already there`);
  if (asset.location_id === null) dependency(`This ${device ? 'device' : 'item'} has no recorded location, so it can't be moved; record where it is first`);
  if (db.prepare(`SELECT 1 FROM allocations WHERE asset_id = ? AND ${ACTIVE}`).get(p.assetId)) dependency('This item is assigned to a connection; unassign it first');
  db.prepare('UPDATE assets SET location_id = ? WHERE id = ?').run(p.toLocationId, p.assetId);
  recordMovement(tx, p.assetId, String(asset.location_id), p.toLocationId, 'move', p.reason);
}

const partNumberColumn = "part_number TEXT CHECK(part_number IS NULL OR length(trim(part_number)) BETWEEN 1 AND 200)";
/** Migration 23: the manufacturer's part number of an item or a cable stock, as the inventory form records it. */
export function migratePartNumbers(db: DatabaseSync): void {
  db.exec(`ALTER TABLE assets ADD COLUMN ${partNumberColumn}; ALTER TABLE bulk_stock ADD COLUMN ${partNumberColumn};`);
}
