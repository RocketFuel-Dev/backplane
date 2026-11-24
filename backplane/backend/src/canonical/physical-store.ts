import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { CanonicalError, notFound, type Tx } from './store';
import { z } from 'zod';
import { parseInput } from './input';
import { physicalInputs } from './physical-inputs';

/** Part models, stock locations and devices: registering a device, and planning or recording its installation. */

const invalid = (message: string): never => { throw new CanonicalError('INVALID_INPUT', message, 400); };
const dependency = (message: string): never => { throw new CanonicalError('DEPENDENCY_CONFLICT', message, 409); };

function requireRow(db: DatabaseSync, table: 'sites' | 'part_models' | 'inventory_locations' | 'devices' | 'assets', id: string) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw notFound(table);
  return row;
}

/** Records where an item went and which change moved it. */
export function recordMovement(tx: Tx, assetId: string, from: string | null, to: string | null, action: string, reason: string): string {
  const id = randomUUID();
  tx.db.prepare('INSERT INTO inventory_movements (id, asset_id, from_location_id, to_location_id, action, basis, reason, change_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, assetId, from, to, action, from === null ? 'observed' : 'recorded', reason, tx.changeId, new Date().toISOString());
  return id;
}

export function createPartModel({ db }: Tx, input: z.input<typeof physicalInputs.createPartModel>): string {
  const p = parseInput(physicalInputs.createPartModel, input);
  const id = randomUUID();
  db.prepare('INSERT INTO part_models (id, manufacturer, model, kind) VALUES (?, ?, ?, ?)').run(id, p.manufacturer, p.model, p.kind);
  return id;
}

/** A site's stock location, created the first time it's needed. */
export function siteLocation({ db }: Tx, siteId: string): string {
  requireRow(db, 'sites', siteId);
  const prior = db.prepare('SELECT id FROM inventory_locations WHERE site_id = ?').get(siteId);
  if (prior) return String(prior.id);
  const id = randomUUID();
  db.prepare("INSERT INTO inventory_locations (id, kind, site_id, name) VALUES (?, 'site', ?, NULL)").run(id, siteId);
  return id;
}

export function createInventoryLocation(tx: Tx, input: z.input<typeof physicalInputs.createInventoryLocation>): string {
  const p = parseInput(physicalInputs.createInventoryLocation, input);
  if (p.kind === 'site') {
    if (p.siteId === null || p.name !== null) invalid('A site location names its site and has no name of its own');
    return siteLocation(tx, p.siteId!);
  }
  if (p.siteId !== null || p.name === null) invalid('A warehouse has a name and no site');
  const id = randomUUID();
  tx.db.prepare('INSERT INTO inventory_locations (id, kind, site_id, name) VALUES (?, ?, NULL, ?)').run(id, p.kind, p.name);
  return id;
}

export function createDevice(tx: Tx, input: z.input<typeof physicalInputs.createDevice>): string {
  const p = parseInput(physicalInputs.createDevice, input);
  const { db } = tx;
  if (p.partModelId !== null) requireRow(db, 'part_models', p.partModelId);
  if (p.locationId !== null) requireRow(db, 'inventory_locations', p.locationId);
  const id = randomUUID();
  db.prepare('INSERT INTO assets (id, part_model_id, serial, location_id) VALUES (?, ?, ?, ?)').run(id, p.partModelId, p.serial, p.locationId);
  deviceFromAsset(tx, { assetId: id, name: p.name, kind: p.kind, profile: p.profile, portLabels: p.portLabels });
  recordMovement(tx, id, null, p.locationId, 'register', p.reason);
  return id;
}

/** Makes an item already recorded (a switch or converter in stock) a device, keeping its identity and serial. */
export function deviceFromAsset({ db }: Tx, input: z.input<typeof physicalInputs.deviceFromAsset>): void {
  const p = parseInput(physicalInputs.deviceFromAsset, input);
  if ((p.kind === 'converter') !== (p.profile === 'generic-converter-2port@1') || (p.kind === 'converter' && p.portLabels.length !== 2)) invalid('A converter has exactly two ports; other devices are described manually');
  const asset = requireRow(db, 'assets', p.assetId);
  if (db.prepare('SELECT 1 FROM devices WHERE id = ?').get(p.assetId)) invalid('This item is already a device');
  if (asset.part_model_id !== null && requireRow(db, 'part_models', String(asset.part_model_id)).kind !== p.kind) invalid("The model's kind must match the device's");
  db.prepare('INSERT INTO devices (id, name, kind, profile) VALUES (?, ?, ?, ?)').run(p.assetId, p.name, p.kind, p.profile);
  p.portLabels.forEach((label, ordinal) => db.prepare('INSERT INTO device_ports VALUES (?, ?, ?, ?)').run(randomUUID(), p.assetId, label, ordinal));
}

/**
 * Ends a device's place at a site: a plan is cancelled, an installation removed. The device stays in the site's stock.
 * Refused while a connection still uses one of its ports.
 */
export function endDeviceInstallation({ db }: Tx, input: z.input<typeof physicalInputs.endDeviceInstallation>): void {
  const p = parseInput(physicalInputs.endDeviceInstallation, input);
  const row = db.prepare("SELECT id, state FROM device_installations WHERE device_id = ? AND site_id = ? AND state IN ('planned','installed') ORDER BY state = 'installed' DESC").get(p.deviceId, p.siteId);
  if (!row) throw notFound('device_installations');
  const used = db.prepare(`SELECT 1 FROM local_patch_ends e JOIN local_patches lp ON lp.id = e.patch_id JOIN device_ports dp ON dp.id = e.device_port_id
    WHERE dp.device_id = ? AND lp.state IN ('planned','installed') LIMIT 1`).get(p.deviceId);
  if (used) dependency('Connections still use this device; move or disconnect them first');
  db.prepare('UPDATE device_installations SET state = ?, reason = ?, updated_at = ? WHERE id = ?')
    .run(row.state === 'installed' ? 'removed' : 'cancelled', p.reason, new Date().toISOString(), String(row.id));
}

export function renameDevice({ db }: Tx, input: z.input<typeof physicalInputs.renameDevice>): void {
  const p = parseInput(physicalInputs.renameDevice, input);
  requireRow(db, 'devices', p.deviceId);
  db.prepare('UPDATE devices SET name = ? WHERE id = ?').run(p.name, p.deviceId);
}

/** Plans where a device will be installed; an existing plan moves to the new site and position. */
export function planDeviceInstallation({ db }: Tx, input: z.input<typeof physicalInputs.planDeviceInstallation>): void {
  const p = parseInput(physicalInputs.planDeviceInstallation, input);
  requireRow(db, 'devices', p.deviceId); requireRow(db, 'sites', p.siteId);
  const plan = db.prepare("SELECT id FROM device_installations WHERE device_id = ? AND state = 'planned'").get(p.deviceId);
  const now = new Date().toISOString();
  if (plan) db.prepare('UPDATE device_installations SET site_id = ?, position = ?, updated_at = ? WHERE id = ?').run(p.siteId, p.position, now, String(plan.id));
  else db.prepare("INSERT INTO device_installations VALUES (?, ?, ?, ?, 'planned', NULL, ?, ?)").run(randomUUID(), p.deviceId, p.siteId, p.position, now, now);
}

/** Installs a device at a site (its plan there, if any, becomes the installation) and moves it to the site's stock. */
export function installDevice(tx: Tx, input: z.input<typeof physicalInputs.installDevice>): void {
  const p = parseInput(physicalInputs.installDevice, input);
  const { db } = tx;
  requireRow(db, 'devices', p.deviceId); requireRow(db, 'sites', p.siteId);
  const current = db.prepare("SELECT * FROM device_installations WHERE device_id = ? AND state = 'installed'").get(p.deviceId);
  if (current) {
    if (current.site_id === p.siteId && current.position === p.position) return;
    dependency(`This device is already installed at ${String(db.prepare('SELECT name FROM sites WHERE id = ?').get(String(current.site_id))?.name ?? 'another site')}; uninstall it first`);
  }
  const locationId = siteLocation(tx, p.siteId);
  const from = db.prepare('SELECT location_id FROM assets WHERE id = ?').get(p.deviceId)!.location_id;
  db.prepare('UPDATE assets SET location_id = ? WHERE id = ?').run(locationId, p.deviceId);
  recordMovement(tx, p.deviceId, from === null ? null : String(from), locationId, 'install', p.reason);
  const now = new Date().toISOString();
  const plan = db.prepare("SELECT id FROM device_installations WHERE device_id = ? AND state = 'planned' AND site_id = ?").get(p.deviceId, p.siteId);
  if (plan) db.prepare("UPDATE device_installations SET state = 'installed', position = ?, reason = ?, updated_at = ? WHERE id = ?").run(p.position, p.reason, now, String(plan.id));
  else db.prepare("INSERT INTO device_installations VALUES (?, ?, ?, ?, 'installed', ?, ?, ?)").run(randomUUID(), p.deviceId, p.siteId, p.position, p.reason, now, now);
}

/** Fills a part model's category and specs where they aren't recorded yet. */
export function fillPartModelDetails({ db }: Tx, p: { partModelId: string; category: string; specs: unknown }): void {
  db.prepare('UPDATE part_models SET category = coalesce(category, ?), specs = coalesce(specs, ?) WHERE id = ?').run(p.category, p.specs ? JSON.stringify(p.specs) : null, p.partModelId);
}

/** The device facts the site form edits besides its name. Fields left out keep their value. */
export function updateDevice({ db }: Tx, p: {
  deviceId: string; serial?: string | null | undefined; partModelId?: string | undefined; osVersion?: string | null | undefined;
  eosImageUrl?: string | null | undefined; unsupportedTransceivers?: boolean | undefined; transceiverVendor?: string | null | undefined;
  rackUnit?: string | null | undefined;
}): void {
  requireRow(db, 'devices', p.deviceId);
  if (p.serial !== undefined) db.prepare('UPDATE assets SET serial = ? WHERE id = ?').run(p.serial, p.deviceId);
  if (p.partModelId !== undefined) {
    requireRow(db, 'part_models', p.partModelId);
    db.prepare('UPDATE assets SET part_model_id = ? WHERE id = ?').run(p.partModelId, p.deviceId);
  }
  const set = (column: string, value: string | number | null | undefined) => {
    if (value !== undefined) db.prepare(`UPDATE devices SET ${column} = ? WHERE id = ?`).run(value, p.deviceId);
  };
  set('os_version', p.osVersion);
  set('eos_image_url', p.eosImageUrl);
  set('unsupported_transceivers', p.unsupportedTransceivers === undefined ? undefined : p.unsupportedTransceivers ? 1 : 0);
  set('transceiver_vendor', p.transceiverVendor);
  if (p.rackUnit !== undefined) {
    // The current installation, or the plan if it isn't installed yet.
    db.prepare(`UPDATE device_installations SET position = ?, updated_at = ? WHERE id = (SELECT id FROM device_installations
      WHERE device_id = ? AND state IN ('installed', 'planned') ORDER BY state = 'installed' DESC LIMIT 1)`).run(p.rackUnit, new Date().toISOString(), p.deviceId);
  }
}
