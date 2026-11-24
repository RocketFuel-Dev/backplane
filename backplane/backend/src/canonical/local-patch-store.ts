import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { CanonicalError, notFound, type Tx } from './store';
import { z } from 'zod';
import { parseInput } from './input';
import { physicalInputs } from './physical-inputs';
import { End, PatchFacts, patchFacts } from './physical-read';
import { releaseAllFor, requireAssignedAtSite } from './allocation-store';

/**
 * Local patches: a cable from a panel port or switch port to another, at a site, optionally carrying a fiber side
 * (endpoint). Planned and installed patches are live; cancelled and removed ones are ended and keep their ends.
 * An installed patch claims both ports, so no other installed patch can use them.
 */

const fail = (code: string, message: string): never => { throw new CanonicalError(code, message, code === 'INVALID_INPUT' ? 400 : 409); };
const claimTable = (end: End) => (end.kind === 'panelPort' ? 'installed_panel_patch_claims' : 'installed_device_patch_claims');

function owner(db: DatabaseSync, end: End): string | null {
  if (end.kind === 'devicePort') {
    const port = db.prepare('SELECT device_id FROM device_ports WHERE id = ?').get(end.portId);
    if (!port) throw notFound('device_ports');
    return String(port.device_id);
  }
  if (!db.prepare('SELECT id FROM ports WHERE id = ?').get(end.portId)) throw notFound('ports');
  return null;
}

function validate(db: DatabaseSync, siteId: string, fact: PatchFacts, patchId: string) {
  if (!db.prepare('SELECT 1 FROM sites WHERE id = ?').get(siteId)) throw notFound('sites');
  if (fact.a.kind === fact.b.kind && fact.a.portId === fact.b.portId) fail('DEPENDENCY_CONFLICT', 'A connection needs two different ports');
  const aOwner = owner(db, fact.a); const bOwner = owner(db, fact.b);
  if (aOwner !== null && aOwner === bOwner) fail('DEPENDENCY_CONFLICT', "A connection can't join two ports of the same device");
  if (fact.endpointId !== null) {
    const endpoint = db.prepare('SELECT * FROM endpoints WHERE id = ?').get(fact.endpointId);
    if (!endpoint) throw notFound('endpoints');
    if (endpoint.ownership !== 'owned') fail('DEPENDENCY_CONFLICT', "Only our side of a fiber can be patched");
    if (endpoint.site_id !== siteId) fail('SITE_CONFLICT', 'This fiber side is not at this site');
  }
  for (const end of [fact.a, fact.b]) {
    if (end.kind === 'panelPort') {
      const panel = db.prepare('SELECT panels.site_id FROM ports JOIN panels ON panels.id = ports.panel_id WHERE ports.id = ?').get(end.portId)!;
      if (panel.site_id !== siteId) fail('SITE_CONFLICT', 'That panel port is not at this site');
    } else if (fact.state === 'installed') {
      const deviceId = owner(db, end)!;
      const installation = db.prepare("SELECT site_id FROM device_installations WHERE device_id = ? AND state = 'installed'").get(deviceId);
      const location = db.prepare('SELECT l.site_id FROM assets a JOIN inventory_locations l ON l.id = a.location_id WHERE a.id = ?').get(deviceId);
      if (installation?.site_id !== siteId || location?.site_id !== siteId) fail('DEPENDENCY_CONFLICT', "The switch isn't installed at this site yet: set the site to Active (Edit Site) before installing a connection");
    }
    if (fact.state === 'installed') {
      const claim = db.prepare(`SELECT patch_id FROM ${claimTable(end)} WHERE port_id = ?`).get(end.portId);
      if (claim && claim.patch_id !== patchId) fail('OCCUPANCY_CONFLICT', 'That port is already used by another installed connection; remove or move it first');
    }
  }
}

function write(db: DatabaseSync, patchId: string, siteId: string, after: PatchFacts, reason: string, existing: boolean) {
  const now = new Date().toISOString();
  if (existing) {
    db.prepare('DELETE FROM installed_panel_patch_claims WHERE patch_id = ?').run(patchId);
    db.prepare('DELETE FROM installed_device_patch_claims WHERE patch_id = ?').run(patchId);
    db.prepare('UPDATE local_patches SET endpoint_id = ?, state = ?, reason = ?, updated_at = ? WHERE id = ?').run(after.endpointId, after.state, reason, now, patchId);
    db.prepare('DELETE FROM local_patch_ends WHERE patch_id = ?').run(patchId);
  } else db.prepare('INSERT INTO local_patches (id, site_id, endpoint_id, state, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(patchId, siteId, after.endpointId, after.state, reason, now, now);
  for (const [side, end] of [['A', after.a], ['B', after.b]] as const) {
    db.prepare('INSERT INTO local_patch_ends VALUES (?, ?, ?, ?)').run(patchId, side, end.kind === 'panelPort' ? end.portId : null, end.kind === 'devicePort' ? end.portId : null);
    if (after.state === 'installed') db.prepare(`INSERT INTO ${claimTable(end)} VALUES (?, ?)`).run(end.portId, patchId);
  }
}

function requirePatch(db: DatabaseSync, patchId: string) {
  const row = db.prepare('SELECT * FROM local_patches WHERE id = ?').get(patchId);
  if (!row) throw notFound('local_patches');
  return row;
}

export function createLocalPatch({ db }: Tx, input: z.input<typeof physicalInputs.createLocalPatch>): string {
  const p = parseInput(physicalInputs.createLocalPatch, input);
  const id = randomUUID();
  const after: PatchFacts = { state: p.state, endpointId: p.endpointId, a: p.a, b: p.b };
  validate(db, p.siteId, after, id);
  write(db, id, p.siteId, after, p.reason, false);
  return id;
}

/** Moves a live patch to other ports or another fiber side. */
export function reassignLocalPatch({ db }: Tx, input: z.input<typeof physicalInputs.reassignLocalPatch>): void {
  const p = parseInput(physicalInputs.reassignLocalPatch, input);
  const row = requirePatch(db, p.patchId);
  const before = patchFacts(db, p.patchId);
  if (before.state !== 'planned' && before.state !== 'installed') fail('DEPENDENCY_CONFLICT', 'This connection has ended and cannot be moved');
  const after: PatchFacts = { state: before.state, endpointId: p.endpointId, a: p.a, b: p.b };
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  validate(db, String(row.site_id), after, p.patchId);
  write(db, p.patchId, String(row.site_id), after, p.reason, true);
}

/**
 * Installs a planned patch, or ends one: a planned patch is cancelled, an installed one removed. Ending releases
 * the inventory assigned to it; installing needs that inventory at the site.
 */
export function setLocalPatchState({ db }: Tx, input: z.input<typeof physicalInputs.setLocalPatchState>): void {
  const p = parseInput(physicalInputs.setLocalPatchState, input);
  const row = requirePatch(db, p.patchId);
  const before = patchFacts(db, p.patchId);
  if (before.state === p.state) return;
  const allowed = (before.state === 'planned' && (p.state === 'installed' || p.state === 'cancelled')) || (before.state === 'installed' && p.state === 'removed');
  if (!allowed) fail('DEPENDENCY_CONFLICT', `A ${before.state} connection can't become ${p.state}`);
  const after: PatchFacts = { ...before, state: p.state };
  if (p.state === 'installed') {
    validate(db, String(row.site_id), after, p.patchId);
    requireAssignedAtSite(db, p.patchId, String(row.site_id));
  } else releaseAllFor(db, p.patchId);
  write(db, p.patchId, String(row.site_id), after, p.reason, true);
}

/** The "in progress" status: a flag on a planned patch, so its state stays planned for everything else. */
export function setPatchInProgress({ db }: Tx, p: { patchId: string; inProgress: boolean }): void {
  requirePatch(db, p.patchId);
  db.prepare('UPDATE local_patches SET in_progress = ? WHERE id = ?').run(p.inProgress ? 1 : 0, p.patchId);
}

/**
 * The "decommissioned" status: the connection ends (as setLocalPatchState does) but its row stays in the patch matrix
 * until it is set back, unassigned or replaced (see views/sites.ts). `decommissioned: false` takes an ended one off.
 */
export function setPatchDecommissioned(tx: Tx, p: { patchId: string; decommissioned: boolean; reason: string }): void {
  const row = requirePatch(tx.db, p.patchId);
  if (p.decommissioned && (row.state === 'planned' || row.state === 'installed')) {
    setLocalPatchState(tx, { patchId: p.patchId, state: row.state === 'installed' ? 'removed' : 'cancelled', reason: p.reason });
  }
  tx.db.prepare('UPDATE local_patches SET decommissioned = ?, reason = ?, updated_at = ? WHERE id = ?').run(p.decommissioned ? 1 : 0, p.reason, new Date().toISOString(), p.patchId);
}
