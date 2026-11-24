import { DatabaseSync } from 'node:sqlite';
import { physicalSnapshot } from './physical-read';
export interface InventoryItemView {
  assetId: string;
  deviceId: string | null;
  locationId: string | null;
  placement: 'unknown-location' | 'stored' | 'installed';
  currentInstallationId: string | null;
  condition: string | null;
  moveBlockers: Array<{ kind: 'deviceInstallation' | 'localPatch' | 'allocation'; id: string }>;
  possibleDuplicateAssetIds: string[];
}
export function inventorySnapshot(db: DatabaseSync, physical: ReturnType<typeof physicalSnapshot>) {
  const inventoryMovementSources = db.prepare('SELECT * FROM inventory_movement_sources ORDER BY movement_id').all().map(r => ({ movementId: String(r.movement_id), sourceReference: String(r.source_reference) }));
  const inventoryItems: InventoryItemView[] = physical.assets.map(asset => {
    const current = physical.deviceInstallations.find(i => i.deviceId === asset.id && i.state === 'installed');
    const moveBlockers: InventoryItemView['moveBlockers'] = [];
    moveBlockers.push(...db.prepare("SELECT id FROM allocations WHERE asset_id=? AND state = 'inUse' ORDER BY id").all(asset.id).map(a => ({ kind: 'allocation' as const, id: String(a.id) })));
    if (current) moveBlockers.push({ kind: 'deviceInstallation', id: current.id });
    const patches = db.prepare('SELECT DISTINCT c.patch_id FROM installed_device_patch_claims c JOIN device_ports p ON p.id = c.port_id WHERE p.device_id = ? ORDER BY c.patch_id').all(asset.id);
    moveBlockers.push(...patches.map(p => ({ kind: 'localPatch' as const, id: String(p.patch_id) })));
    return {
      assetId: asset.id, deviceId: physical.devices.some(d => d.id === asset.id) ? asset.id : null,
      locationId: asset.locationId,
      placement: current ? 'installed' as const : asset.locationId === null ? 'unknown-location' as const : 'stored' as const,
      currentInstallationId: current?.id ?? null,
      condition: asset.condition,
      moveBlockers,
      possibleDuplicateAssetIds: asset.serial === null ? [] : physical.assets.filter(other => other.id !== asset.id && other.serial === asset.serial && other.partModelId === asset.partModelId).map(other => other.id),
    };
  });
  return { inventoryMovementSources, inventoryItems };
}
