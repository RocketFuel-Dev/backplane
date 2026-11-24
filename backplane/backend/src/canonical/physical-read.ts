import { DatabaseSync } from 'node:sqlite';
import { hardwareProfileId } from './hardware-definitions';

/** How devices are described: a two-port converter, or any device port by port. Neither generates configuration. */
export const representationProfiles = Object.freeze([
  Object.freeze({ id: 'generic-converter-2port@1' as const, hardwareValidation: 'unverified' as const, configurationGeneration: false as const, portRule: 'exactly-two' as const }),
  Object.freeze({ id: 'manual-physical@1' as const, hardwareValidation: 'unverified' as const, configurationGeneration: false as const, portRule: 'explicit-physical' as const }),
]);

export type End = { kind: 'panelPort' | 'devicePort'; portId: string };
export type State = 'planned' | 'installed' | 'cancelled' | 'removed';
export interface PatchFacts { state: State; endpointId: string | null; a: End; b: End }
const nullable = (v: unknown): string | null => v === null ? null : String(v);

export function physicalSnapshot(db: DatabaseSync) {
  const rows = (table: string) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();
  const partModels = rows('part_models').map(r => ({ id: String(r.id), manufacturer: nullable(r.manufacturer), model: String(r.model), kind: String(r.kind) }));
  const inventoryLocations = rows('inventory_locations').map(r => ({ id: String(r.id), kind: String(r.kind), siteId: nullable(r.site_id), name: nullable(r.name) }));
  const assets = rows('assets').map(r => ({ id: String(r.id), partModelId: nullable(r.part_model_id), serial: nullable(r.serial), partNumber: nullable(r.part_number), locationId: nullable(r.location_id), condition: nullable(r.condition) }));
  const devices = db.prepare('SELECT * FROM devices ORDER BY id').all().map(r => ({ id: String(r.id), name: String(r.name), kind: String(r.kind), profile: String(r.profile) }));
  const devicePorts = rows('device_ports').map(r => ({ id: String(r.id), deviceId: String(r.device_id), label: String(r.label), ordinal: Number(r.ordinal) }));
  const deviceInstallations = rows('device_installations').map(r => ({ id: String(r.id), deviceId: String(r.device_id), siteId: String(r.site_id), position: nullable(r.position), state: String(r.state) as State, reason: nullable(r.reason), createdAt: String(r.created_at), updatedAt: String(r.updated_at) }));
  const inventoryMovements = rows('inventory_movements').map(r => ({ id: String(r.id), assetId: String(r.asset_id), fromLocationId: nullable(r.from_location_id), toLocationId: nullable(r.to_location_id), action: String(r.action), basis: String(r.basis), reason: String(r.reason), changeId: String(r.change_id), createdAt: String(r.created_at) }));
  const localPatches = rows('local_patches').map(r => ({ id: String(r.id), siteId: String(r.site_id), ...patchFacts(db, String(r.id)), inProgress: Number(r.in_progress) === 1, decommissioned: Number(r.decommissioned) === 1, reason: String(r.reason), createdAt: String(r.created_at), updatedAt: String(r.updated_at) }));
  const generationSupported = new Set(db.prepare("SELECT d.id FROM devices d JOIN assets a ON a.id=d.id JOIN part_models p ON p.id=a.part_model_id JOIN device_hardware_profiles hp ON hp.device_id=d.id WHERE d.kind='switch' AND p.kind='switch' AND p.manufacturer='Arista' AND p.model='7280CR3A-32S' AND hp.profile_id=?").all(hardwareProfileId).map(row => String(row.id)));
  const warnings: { code: string; entityType: 'device' | 'localPatch'; entityId: string; relatedIds: string[]; message: string }[] = [];
  for (const device of devices) {
    warnings.push({ code: 'HARDWARE_UNVERIFIED', entityType: 'device', entityId: device.id, relatedIds: [], message: generationSupported.has(device.id) ? 'Recorded physical representation is not hardware validated; installed hardware, optics, EOS version and active L1 profile remain unverified.' : 'Recorded physical representation is not hardware validated; configuration generation is disabled.' });
    if (assets.find(a => a.id === device.id)!.locationId === null) warnings.push({ code: 'LOCATION_UNKNOWN', entityType: 'device', entityId: device.id, relatedIds: [], message: 'Current location is undocumented; this is not available stock.' });
  }
  for (const patch of localPatches) {
    const warn = (code: string, relatedIds: string[], message: string) => warnings.push({ code, entityType: 'localPatch', entityId: patch.id, relatedIds: [...new Set(relatedIds)].sort(), message });
    const active = patch.state === 'planned' || patch.state === 'installed';
    if (active) {
      const notReady = [patch.a, patch.b].filter(e => e.kind === 'devicePort').map(e => devicePorts.find(p => p.id === e.portId)!.deviceId).filter(id => {
        const installation = deviceInstallations.find(i => i.deviceId === id && i.state === 'installed');
        const location = inventoryLocations.find(l => l.id === assets.find(a => a.id === id)!.locationId);
        return installation?.siteId !== patch.siteId || location?.siteId !== patch.siteId;
      });
      if (notReady.length) warn('DEVICE_NOT_AT_PATCH_SITE', notReady, 'Referenced devices are not currently installed and located at this patch site.');
    }
    if (patch.state === 'planned') {
      const overlapping = localPatches.filter(other => other.id !== patch.id && (other.state === 'planned' || other.state === 'installed') && [patch.a, patch.b].some(e => [other.a, other.b].some(o => o.kind === e.kind && o.portId === e.portId)));
      if (overlapping.length) warn('PLANNED_PORT_OVERLAP', overlapping.map(p => p.id), 'Plan overlaps other local use; planning does not reserve terminations.');
    }
    if (patch.state === 'installed' && !db.prepare("SELECT id FROM allocations WHERE patch_id=? AND state='inUse' LIMIT 1").get(patch.id)) warn('ACCESSORY_STOCK_UNRECORDED', [], 'Accessory stock allocations are not recorded; this does not assert accessories are absent.');
    if (patch.endpointId !== null) {
      const mismatches = [patch.a, patch.b].filter(e => e.kind === 'panelPort').flatMap(e => db.prepare('SELECT h.endpoint_id FROM handoff_ports hp JOIN handoffs h ON h.id = hp.handoff_id WHERE hp.port_id = ? AND h.endpoint_id != ?').all(e.portId, patch.endpointId!).map(r => String(r.endpoint_id)));
      if (mismatches.length) warn('HANDOFF_ANNOTATION_MISMATCH', mismatches, 'Provider handoff annotation differs; local segment remains independently recorded.');
    }
  }
  warnings.sort((a, b) => a.entityType.localeCompare(b.entityType) || a.entityId.localeCompare(b.entityId) || a.code.localeCompare(b.code));
  return { partModels, inventoryLocations, assets, devices, devicePorts, deviceInstallations, inventoryMovements, localPatches, representationProfiles: representationProfiles.map(p => ({ ...p })), warnings };
}

export function patchFacts(db: DatabaseSync, patchId: string): PatchFacts {
  const r = db.prepare('SELECT * FROM local_patches WHERE id = ?').get(patchId)!;
  const end = (side: string): End => {
    const e = db.prepare('SELECT * FROM local_patch_ends WHERE patch_id = ? AND side = ?').get(patchId, side)!;
    return e.panel_port_id !== null ? { kind: 'panelPort', portId: String(e.panel_port_id) } : { kind: 'devicePort', portId: String(e.device_port_id) };
  };
  return { state: String(r.state) as State, endpointId: nullable(r.endpoint_id), a: end('A'), b: end('B') };
}
