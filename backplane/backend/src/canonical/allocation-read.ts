import { DatabaseSync } from 'node:sqlite';
import { safeStockNumber } from './bulk-stock-read';
export type AllocationState = 'inUse' | 'released';
export type AllocationTarget = { kind: 'localPatch'; id: string };

/** Inventory assigned to connections, and for each cable pool and location how many pieces are in use. */
export function allocationSnapshot(db: DatabaseSync) {
  const allocations = db.prepare('SELECT * FROM allocations ORDER BY id').all().map(r => ({
    id: String(r.id), target: { kind: 'localPatch', id: String(r.patch_id) } as AllocationTarget,
    resource: r.asset_id === null ? { kind: 'bulkStock' as const, stockId: String(r.stock_id) } : { kind: 'asset' as const, assetId: String(r.asset_id) },
    locationId: String(r.location_id), quantity: safeStockNumber(r.quantity, 1), state: String(r.state) as AllocationState, createdAt: String(r.created_at), updatedAt: String(r.updated_at),
  }));
  const bulkAllocationBalances = db.prepare('SELECT * FROM bulk_stock_balances ORDER BY stock_id,location_id').all().map(b => {
    const inUse = allocations.filter(c => c.resource.kind === 'bulkStock' && c.resource.stockId === b.stock_id && c.locationId === b.location_id && c.state === 'inUse')
      .reduce((sum, c) => sum + BigInt(c.quantity), 0n);
    return { stockId: String(b.stock_id), locationId: String(b.location_id), inUse: safeStockNumber(Number(inUse)), unclaimed: safeStockNumber(Number(BigInt(safeStockNumber(b.quantity)) - inUse)) };
  });
  return { allocations, bulkAllocationBalances };
}
