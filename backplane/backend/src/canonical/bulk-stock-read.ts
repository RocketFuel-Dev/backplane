import { DatabaseSync } from 'node:sqlite';

export const MAX_QUANTITY = Number.MAX_SAFE_INTEGER;
export function safeStockNumber(value: unknown, minimum = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) throw new Error('Invalid persisted counted-stock number');
  return value;
}
export function stockTotal(quantities: readonly number[]): number {
  const sum = quantities.reduce((total, n) => total + BigInt(safeStockNumber(n)), BigInt(0));
  if (sum > BigInt(MAX_QUANTITY)) throw new Error('Invalid persisted counted-stock total');
  return Number(sum);
}
export function bulkStockSnapshot(db: DatabaseSync) {
  const bulkStocks = db.prepare('SELECT * FROM bulk_stock ORDER BY id').all().map(r => ({
    id: String(r.id), partModelId: String(r.part_model_id), partNumber: r.part_number == null ? null : String(r.part_number), unit: r.unit as 'each', revision: safeStockNumber(r.revision, 1), totalQuantity: 0,
  }));
  const bulkStockBalances = db.prepare('SELECT * FROM bulk_stock_balances ORDER BY stock_id, location_id').all().map(r => ({
    stockId: String(r.stock_id), locationId: String(r.location_id), quantity: safeStockNumber(r.quantity),
  }));
  for (const stock of bulkStocks) stock.totalQuantity = stockTotal(bulkStockBalances.filter(b => b.stockId === stock.id).map(b => b.quantity));
  const bulkStockMovements = db.prepare('SELECT * FROM bulk_stock_movements ORDER BY stock_id, stock_revision, id').all().map(r => ({
    id: String(r.id), stockId: String(r.stock_id), stockRevision: safeStockNumber(r.stock_revision, 1), action: r.action as 'register' | 'add' | 'move',
    fromLocationId: r.from_location_id === null ? null : String(r.from_location_id), toLocationId: String(r.to_location_id),
    quantity: safeStockNumber(r.quantity, 1), reason: String(r.reason), sourceReference: r.source_reference === null ? null : String(r.source_reference),
    changeId: String(r.change_id), createdAt: String(r.created_at),
  }));
  return { bulkStocks, bulkStockBalances, bulkStockMovements };
}
