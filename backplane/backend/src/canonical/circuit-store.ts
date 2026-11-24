import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CanonicalError, notFound, type Tx } from './store';
import { parseInput } from './input';
import { circuitDetails } from './circuit-details';
import { CIRCUIT_DETAIL_LABELS } from '../../../shared/circuitDetails';

/**
 * Circuits (fibers) and their two sides (endpoints). A wave has both sides ours; DIA and DZX have one side ours and
 * the partner's (external) on the other. Our side is delivered at a site's panel port (the handoff). A circuit's
 * revision guards its form against stale saves.
 */

const name = z.string().trim().min(1).max(200);
const id = z.string().min(1).max(200);
const schemas = {
  create: z.object({
    type: z.enum(['wave', 'dia', 'dzx']), name, ownedSlot: z.enum(['A', 'Z']).default('A'),
    aSiteId: id.nullable().default(null), zSiteId: id.nullable().default(null), externalName: name.nullable().default(null),
  }).strict(),
  details: z.object({ circuitId: id, details: circuitDetails.patch }).strict(),
  ourSide: z.object({ circuitId: id, ourSlot: z.enum(['A', 'Z']) }).strict(),
  endpoint: z.object({ endpointId: id, siteId: id.nullable().optional(), externalName: name.nullable().optional() }).strict(),
  handoff: z.object({ endpointId: id, portIds: z.array(id).min(1).max(10000).refine(ids => new Set(ids).size === ids.length).transform(ids => [...ids].sort()) }).strict(),
};
const LABELS = { name: 'Name', externalName: 'Partner', ...CIRCUIT_DETAIL_LABELS };
const fail = (code: string, message: string, status = 409): never => { throw new CanonicalError(code, message, status); };

function requireRow(db: DatabaseSync, table: 'sites' | 'circuits' | 'endpoints', rowId: string) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(rowId);
  if (!row) throw notFound(table);
  return row;
}

/** Counts a change to the circuit, so a form opened before it is refused on save. */
export function bumpCircuitRevision(db: DatabaseSync, circuitId: string): void {
  db.prepare('UPDATE circuits SET revision = revision + 1 WHERE id = ?').run(circuitId);
}

/** Creates a circuit with its A and Z sides; only our sides can be at a site, only the partner's has a name. */
export function createCircuit({ db }: Tx, input: z.input<typeof schemas.create>): string {
  const p = parseInput(schemas.create, input, LABELS);
  if (p.type === 'wave' && p.externalName !== null) fail('INVALID_INPUT', 'Both sides of a wave are ours; it has no partner', 400);
  const sides = (['A', 'Z'] as const).map(slot => ({
    slot, ownership: p.type === 'wave' || p.ownedSlot === slot ? 'owned' : 'external', siteId: slot === 'A' ? p.aSiteId : p.zSiteId,
  }));
  for (const side of sides) {
    if (side.ownership === 'external' && side.siteId !== null) fail('INVALID_INPUT', "The partner's side can't be at one of our sites", 400);
    if (side.siteId !== null) requireRow(db, 'sites', side.siteId);
  }
  const circuitId = randomUUID();
  db.prepare('INSERT INTO circuits (id, type, name, revision) VALUES (?, ?, ?, 1)').run(circuitId, p.type, p.name);
  for (const side of sides) {
    db.prepare('INSERT INTO endpoints (id, circuit_id, slot, ownership, site_id, external_name) VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), circuitId, side.slot, side.ownership, side.siteId, side.ownership === 'external' ? p.externalName : null);
  }
  return circuitId;
}

/** Saves the circuit details given; fields left out keep their value. */
export function updateCircuitDetails({ db }: Tx, input: { circuitId: string; details: Record<string, unknown> }): void {
  const p = parseInput(schemas.details, input, LABELS);
  requireRow(db, 'circuits', p.circuitId);
  if (circuitDetails.update(db, p.circuitId, p.details)) bumpCircuitRevision(db, p.circuitId);
}

/**
 * Chooses which side of a DIA or DZX circuit is ours. The two sides swap slots but keep their identities, since
 * handoffs and patches refer to them.
 */
export function setCircuitOurSide({ db }: Tx, input: { circuitId: string; ourSlot: 'A' | 'Z' }): void {
  const p = parseInput(schemas.ourSide, input);
  requireRow(db, 'circuits', p.circuitId);
  const ends = db.prepare('SELECT id, slot, ownership FROM endpoints WHERE circuit_id = ?').all(p.circuitId);
  const owned = ends.filter(e => e.ownership === 'owned');
  const external = ends.find(e => e.ownership === 'external');
  if (owned.length !== 1 || !external) fail('INVALID_INPUT', 'Only a circuit with one side of ours (DIA or DZX) has a side to choose', 400);
  if (owned[0]!.slot === p.ourSlot) return;
  // Slots are unique per circuit and SQLite checks that row by row, so one side passes through a temporary slot
  // with CHECK constraints paused for these three statements only.
  const setSlot = db.prepare('UPDATE endpoints SET slot = ? WHERE id = ?');
  db.exec('PRAGMA ignore_check_constraints = ON');
  try {
    setSlot.run('-', String(owned[0]!.id));
    setSlot.run(String(owned[0]!.slot), String(external!.id));
    setSlot.run(p.ourSlot, String(owned[0]!.id));
  } finally { db.exec('PRAGMA ignore_check_constraints = OFF'); }
  bumpCircuitRevision(db, p.circuitId);
}

/**
 * Moves our side of a circuit to a site (or off one), or renames the partner's side. Our side can't leave a site
 * while it's delivered or patched there.
 */
export function updateEndpoint({ db }: Tx, input: { endpointId: string; siteId?: string | null; externalName?: string | null }): void {
  const p = parseInput(schemas.endpoint, input, LABELS);
  const row = requireRow(db, 'endpoints', p.endpointId);
  const siteId = p.siteId === undefined ? (row.site_id == null ? null : String(row.site_id)) : p.siteId;
  const externalName = p.externalName === undefined ? (row.external_name == null ? null : String(row.external_name)) : p.externalName;
  if ((row.ownership === 'external' && siteId !== null) || (row.ownership === 'owned' && externalName !== null)) fail('INVALID_INPUT', "Only our side is at a site, and only the partner's side has a name", 400);
  if (siteId !== null) requireRow(db, 'sites', siteId);
  if (siteId !== row.site_id && db.prepare('SELECT id FROM handoffs WHERE endpoint_id = ?').get(p.endpointId)) {
    fail('DEPENDENCY_CONFLICT', "This fiber is delivered at a panel port at its current site; disconnect it there first");
  }
  const patched = db.prepare("SELECT s.name FROM local_patches lp JOIN sites s ON s.id = lp.site_id WHERE lp.endpoint_id = ? AND lp.state IN ('planned','installed') AND lp.site_id IS NOT ? LIMIT 1").get(p.endpointId, siteId);
  if (patched) fail('DEPENDENCY_CONFLICT', `This fiber side is patched at ${String(patched.name)}; unassign it there in the patch matrix first`);
  if (siteId === row.site_id && externalName === row.external_name) return;
  db.prepare('UPDATE endpoints SET site_id = ?, external_name = ? WHERE id = ?').run(siteId, externalName, p.endpointId);
  bumpCircuitRevision(db, String(row.circuit_id));
}

/** Records the panel ports where our side of a circuit is delivered at its site. */
export function recordHandoff({ db }: Tx, input: { endpointId: string; portIds: string[] }): void {
  const p = parseInput(schemas.handoff, input);
  const endpoint = requireRow(db, 'endpoints', p.endpointId);
  if (endpoint.ownership !== 'owned' || endpoint.site_id === null) fail('DEPENDENCY_CONFLICT', 'Only our side of a fiber, once it is at a site, can be delivered at a panel port');
  const existing = db.prepare('SELECT id FROM handoffs WHERE endpoint_id = ?').get(p.endpointId);
  for (const portId of p.portIds) {
    const port = db.prepare('SELECT panels.site_id FROM ports JOIN panels ON panels.id = ports.panel_id WHERE ports.id = ?').get(portId);
    if (!port) fail('NOT_FOUND', 'Selected port does not exist', 404);
    if (port!.site_id !== endpoint.site_id) fail('SITE_CONFLICT', 'Selected port is not at the site of this fiber side');
    const claim = db.prepare('SELECT handoff_id FROM handoff_ports WHERE port_id = ?').get(portId);
    if (claim && claim.handoff_id !== existing?.id) fail('OCCUPANCY_CONFLICT', 'Selected port already has a fiber delivered at it');
  }
  const handoffId = existing ? String(existing.id) : randomUUID();
  if (existing) db.prepare('DELETE FROM handoff_ports WHERE handoff_id = ?').run(handoffId);
  else db.prepare('INSERT INTO handoffs (id, endpoint_id) VALUES (?, ?)').run(handoffId, p.endpointId);
  for (const portId of p.portIds) db.prepare('INSERT INTO handoff_ports VALUES (?, ?)').run(handoffId, portId);
}

const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** A circuit's readable ID, used in URLs; unique ignoring case. */
export function setCircuitCode({ db }: Tx, p: { circuitId: string; code: string }): void {
  if (!CODE.test(p.code)) fail('INVALID_INPUT', 'A fiber ID uses letters, digits, ".", "_" or "-" (up to 100)', 400);
  requireRow(db, 'circuits', p.circuitId);
  if (db.prepare('SELECT 1 FROM circuits WHERE code = ? COLLATE NOCASE AND id != ?').get(p.code, p.circuitId)) fail('NAME_CONFLICT', `Fiber ID ${p.code} is already used`);
  db.prepare('UPDATE circuits SET code = ? WHERE id = ?').run(p.code, p.circuitId);
}

/** Renames a circuit or changes its type between DIA and DZX. A wave can't become either, or the other way round. */
export function updateCircuit({ db }: Tx, input: { circuitId: string; name: string; type: 'wave' | 'dia' | 'dzx' }): void {
  const p = parseInput(z.object({ circuitId: id, name, type: z.enum(['wave', 'dia', 'dzx']) }).strict(), input, LABELS);
  const row = requireRow(db, 'circuits', p.circuitId);
  if (row.name === p.name && row.type === p.type) return;
  if (row.type !== p.type && (p.type === 'wave' || row.type === 'wave')) fail('INVALID_INPUT', 'Changing a fiber between WAVE and DIA/DZX is not supported; create a new fiber instead', 400);
  db.prepare('UPDATE circuits SET name = ?, type = ? WHERE id = ?').run(p.name, p.type, p.circuitId);
  bumpCircuitRevision(db, p.circuitId);
}
