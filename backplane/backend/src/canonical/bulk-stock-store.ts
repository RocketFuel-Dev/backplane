import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { CanonicalError, notFound, type Tx } from './store';
import { z } from 'zod';
import { parseInput } from './input';
import { bulkStockInputs } from './bulk-stock-inputs';
import { MAX_QUANTITY, safeStockNumber, stockTotal } from './bulk-stock-read';
import { freePieces } from './allocation-store';

/**
 * Counted cable stock: one pool per cable model, with a quantity at each location. Every change is a movement
 * numbered by the pool's revision (register is 1), so the quantities can be retraced.
 */

type Fact = { quantity: number; reason: string; sourceReference: string | null };
const conflict = (code: string, message: string): never => { throw new CanonicalError(code, message, 409); };

function requireRow(db: DatabaseSync, table: 'part_models' | 'inventory_locations' | 'bulk_stock', id: string) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw notFound(table);
  return row;
}

function movement(tx: Tx, stockId: string, revision: number, action: string, from: string | null, to: string, f: Fact) {
  tx.db.prepare('INSERT INTO bulk_stock_movements (id, stock_id, stock_revision, action, from_location_id, to_location_id, quantity, reason, source_reference, change_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    randomUUID(), stockId, revision, action, from, to, f.quantity, f.reason, f.sourceReference, tx.changeId, new Date().toISOString());
}

/** Bumps the pool's movement number. */
function nextRevision(db: DatabaseSync, stockId: string): number {
  const revision = safeStockNumber(requireRow(db, 'bulk_stock', stockId).revision, 1);
  if (revision === MAX_QUANTITY) conflict('REVISION_EXHAUSTED', 'This cable stock has reached its revision limit');
  db.prepare('UPDATE bulk_stock SET revision = ? WHERE id = ?').run(revision + 1, stockId);
  return revision + 1;
}

export function registerBulkStock(tx: Tx, input: z.input<typeof bulkStockInputs.register>): string {
  const p = parseInput(bulkStockInputs.register, input);
  const { db } = tx;
  requireRow(db, 'part_models', p.partModelId);
  requireRow(db, 'inventory_locations', p.locationId);
  if (db.prepare('SELECT 1 FROM bulk_stock WHERE part_model_id = ?').get(p.partModelId)) conflict('DEPENDENCY_CONFLICT', 'This model already has cable stock; add to it instead');
  const id = randomUUID();
  db.prepare('INSERT INTO bulk_stock (id, part_model_id, unit, part_number, revision) VALUES (?, ?, ?, ?, 1)').run(id, p.partModelId, p.unit, p.partNumber ?? null);
  db.prepare('INSERT INTO bulk_stock_balances (stock_id, location_id, quantity) VALUES (?, ?, ?)').run(id, p.locationId, p.quantity);
  movement(tx, id, 1, 'register', null, p.locationId, p);
  return id;
}

export function addBulkStock(tx: Tx, input: z.input<typeof bulkStockInputs.add>): void {
  const p = parseInput(bulkStockInputs.add, input);
  const { db } = tx;
  requireRow(db, 'bulk_stock', p.stockId);
  requireRow(db, 'inventory_locations', p.locationId);
  const total = stockTotal(db.prepare('SELECT quantity FROM bulk_stock_balances WHERE stock_id = ?').all(p.stockId).map(r => safeStockNumber(r.quantity)));
  if (total > MAX_QUANTITY - p.quantity) conflict('QUANTITY_OVERFLOW', 'That would record more pieces than can be held');
  db.prepare(`INSERT INTO bulk_stock_balances (stock_id, location_id, quantity) VALUES (?, ?, ?)
    ON CONFLICT(stock_id, location_id) DO UPDATE SET quantity = quantity + excluded.quantity`).run(p.stockId, p.locationId, p.quantity);
  movement(tx, p.stockId, nextRevision(db, p.stockId), 'add', null, p.locationId, p);
}

/** Moves unassigned pieces from one location to another. */
export function moveBulkStock(tx: Tx, input: z.input<typeof bulkStockInputs.move>): void {
  const p = parseInput(bulkStockInputs.move, input);
  const { db } = tx;
  requireRow(db, 'bulk_stock', p.stockId);
  requireRow(db, 'inventory_locations', p.fromLocationId);
  requireRow(db, 'inventory_locations', p.toLocationId);
  if (p.fromLocationId === p.toLocationId) conflict('DEPENDENCY_CONFLICT', 'The source and destination are the same');
  const balances = db.prepare('SELECT location_id, quantity FROM bulk_stock_balances WHERE stock_id = ?').all(p.stockId);
  const source = safeStockNumber(balances.find(b => b.location_id === p.fromLocationId)?.quantity ?? 0);
  if (source < p.quantity) conflict('INSUFFICIENT_STOCK', `Only ${source} pieces are recorded there; ${p.quantity} requested`);
  const free = freePieces(db, p.stockId, p.fromLocationId);
  if (free < BigInt(p.quantity)) conflict('INSUFFICIENT_STOCK', `Only ${free} unassigned pieces are left there; ${p.quantity} requested`);
  const destination = safeStockNumber(balances.find(b => b.location_id === p.toLocationId)?.quantity ?? 0);
  if (destination > MAX_QUANTITY - p.quantity) conflict('QUANTITY_OVERFLOW', 'That would put more pieces at the destination than can be recorded');
  db.prepare('UPDATE bulk_stock_balances SET quantity = ? WHERE stock_id = ? AND location_id = ?').run(source - p.quantity, p.stockId, p.fromLocationId);
  db.prepare(`INSERT INTO bulk_stock_balances (stock_id, location_id, quantity) VALUES (?, ?, ?)
    ON CONFLICT(stock_id, location_id) DO UPDATE SET quantity = excluded.quantity`).run(p.stockId, p.toLocationId, destination + p.quantity);
  movement(tx, p.stockId, nextRevision(db, p.stockId), 'move', p.fromLocationId, p.toLocationId, p);
}
