import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { CanonicalError, type Tx } from './store';
import { parseInput } from './input';

/**
 * Archive instead of delete: an archived site, circuit or device is hidden but kept with everything that
 * refers to it. Nothing cascades. While archived it can't gain new references (a panel, a circuit end, an
 * installation, a patch); clean-up such as uninstalling stays possible. The screens archive fibers only (the
 * fiber page's delete); archived sites and devices can only come from older data.
 */
export type ArchivedKind = 'site' | 'circuit' | 'device';
const TABLE = { site: 'sites', circuit: 'circuits', device: 'devices' } as const;

/** Archived records, for the snapshot. */
export function archivedRecords(db: DatabaseSync): { kind: ArchivedKind; id: string; archivedAt: string; reason: string | null }[] {
  return (Object.keys(TABLE) as ArchivedKind[]).flatMap(kind =>
    db.prepare(`SELECT id, archived_at, archive_reason FROM ${TABLE[kind]} WHERE archived_at IS NOT NULL ORDER BY id`).all().map(r => ({
      kind, id: String(r.id), archivedAt: String(r.archived_at), reason: r.archive_reason == null ? null : String(r.archive_reason),
    })));
}

const reason = z.string().trim().min(1, 'Say why it is archived').max(1000).refine(v => !/[\r\n]/.test(v), 'One line of text');

/** Archives a fiber: it disappears from lists and can't be patched or delivered anywhere new. */
export function archiveCircuit({ db }: Tx, input: { circuitId: string; reason: string }): void {
  const p = parseInput(z.object({ circuitId: z.string().min(1).max(200), reason }).strict(), input, { reason: 'Reason' });
  const row = db.prepare('SELECT archived_at FROM circuits WHERE id = ?').get(p.circuitId);
  if (!row) throw new CanonicalError('NOT_FOUND', 'Referenced circuit does not exist', 404);
  if (row.archived_at !== null) throw new CanonicalError('INVALID_STATE', 'This circuit is already archived', 409);
  db.prepare('UPDATE circuits SET archived_at = ?, archive_reason = ?, revision = revision + 1 WHERE id = ?').run(new Date().toISOString(), p.reason, p.circuitId);
}

/**
 * Every live reference to an archived site, circuit or device, keyed so that a new reference (or a reference
 * becoming live, such as a planned patch being installed) gets a new key. Stock counts at an archived site's
 * location are returned separately: they may go down (clean-up) but not up.
 */
function archivedReferences(db: DatabaseSync): { refs: Map<string, string>; stock: Map<string, number> } {
  const live = "('planned','installed')";
  const site = "s.archived_at IS NOT NULL"; const circuit = "c.archived_at IS NOT NULL"; const device = "d.archived_at IS NOT NULL";
  const queries = [
    `SELECT 'site' AS kind, s.name AS name, s.id || ' panel ' || p.id AS ref FROM panels p JOIN sites s ON s.id = p.site_id WHERE ${site}`,
    `SELECT 'site' AS kind, s.name AS name, s.id || ' end ' || e.id AS ref FROM endpoints e JOIN sites s ON s.id = e.site_id WHERE ${site}`,
    `SELECT 'site' AS kind, s.name AS name, s.id || ' handoff ' || hp.port_id AS ref FROM handoff_ports hp JOIN ports po ON po.id = hp.port_id JOIN panels p ON p.id = po.panel_id JOIN sites s ON s.id = p.site_id WHERE ${site}`,
    `SELECT 'site' AS kind, s.name AS name, s.id || ' installation ' || i.id || ' ' || i.state AS ref FROM device_installations i JOIN sites s ON s.id = i.site_id WHERE ${site} AND i.state IN ${live}`,
    `SELECT 'site' AS kind, s.name AS name, s.id || ' patch ' || lp.id || ' ' || lp.state AS ref FROM local_patches lp JOIN sites s ON s.id = lp.site_id WHERE ${site} AND lp.state IN ${live}`,
    `SELECT 'site' AS kind, s.name AS name, s.id || ' location ' || l.id AS ref FROM inventory_locations l JOIN sites s ON s.id = l.site_id WHERE ${site}`,
    `SELECT 'site' AS kind, s.name AS name, s.id || ' asset ' || a.id AS ref FROM assets a JOIN inventory_locations l ON l.id = a.location_id JOIN sites s ON s.id = l.site_id WHERE ${site}`,
    `SELECT 'site' AS kind, s.name AS name, s.id || ' allocation ' || al.id || ' ' || al.state AS ref FROM allocations al JOIN local_patches lp ON lp.id = al.patch_id JOIN sites s ON s.id = lp.site_id WHERE ${site} AND al.state != 'released'`,
    `SELECT 'circuit' AS kind, c.name AS name, c.id || ' handoff ' || hp.port_id AS ref FROM handoff_ports hp JOIN handoffs h ON h.id = hp.handoff_id JOIN endpoints e ON e.id = h.endpoint_id JOIN circuits c ON c.id = e.circuit_id WHERE ${circuit}`,
    `SELECT 'circuit' AS kind, c.name AS name, c.id || ' patch ' || lp.id || ' ' || lp.state AS ref FROM local_patches lp JOIN endpoints e ON e.id = lp.endpoint_id JOIN circuits c ON c.id = e.circuit_id WHERE ${circuit} AND lp.state IN ${live}`,
    `SELECT 'circuit' AS kind, c.name AS name, c.id || ' management path ' || mp.id AS ref FROM management_paths mp JOIN circuits c ON c.id = mp.circuit_id WHERE ${circuit}`,
    `SELECT 'device' AS kind, d.name AS name, d.id || ' installation ' || i.id || ' ' || i.state AS ref FROM device_installations i JOIN devices d ON d.id = i.device_id WHERE ${device} AND i.state IN ${live}`,
    `SELECT 'device' AS kind, d.name AS name, d.id || ' patch ' || lp.id || ' ' || lp.state AS ref FROM local_patch_ends le JOIN local_patches lp ON lp.id = le.patch_id JOIN device_ports dp ON dp.id = le.device_port_id JOIN devices d ON d.id = dp.device_id WHERE ${device} AND lp.state IN ${live}`,
    `SELECT 'device' AS kind, d.name AS name, d.id || ' network setup ' || n.id AS ref FROM network_contexts n JOIN devices d ON d.id = n.device_id WHERE ${device}`,
  ];
  const refs = new Map<string, string>();
  for (const sql of queries) {
    for (const r of db.prepare(sql).all()) refs.set(`${String(r.kind)} ${String(r.ref)}`, `${String(r.name)} is an archived ${String(r.kind)}`);
  }
  const stock = new Map(db.prepare(`SELECT b.stock_id || ' ' || b.location_id AS ref, b.quantity, s.name FROM bulk_stock_balances b
    JOIN inventory_locations l ON l.id = b.location_id JOIN sites s ON s.id = l.site_id WHERE ${site}`).all().map(r => [String(r.ref), Number(r.quantity)]));
  return { refs, stock };
}

/**
 * Guards one command: call before it runs, then call the returned check after it ran (same transaction). The
 * check throws when the command gave an archived site, circuit or device a new reference: new panels, circuit ends,
 * handoffs, installations, patches, network setups, stock or allocations. Clean-up (removing, cancelling,
 * uninstalling, moving things out) adds none, so it passes.
 */
export function guardArchived(db: DatabaseSync): () => void {
  const before = archivedReferences(db);
  return () => {
    const after = archivedReferences(db);
    for (const [ref, label] of after.refs) {
      if (!before.refs.has(ref)) throw new CanonicalError('ARCHIVED', `${label} and can't take anything new`, 409);
    }
    for (const [ref, quantity] of after.stock) {
      if (quantity > (before.stock.get(ref) ?? 0)) {
        const name = db.prepare('SELECT s.name FROM inventory_locations l JOIN sites s ON s.id = l.site_id WHERE l.id = ?').get(ref.split(' ')[1]!)?.name;
        throw new CanonicalError('ARCHIVED', `${String(name)} is an archived site and can't take anything new`, 409);
      }
    }
  };
}
