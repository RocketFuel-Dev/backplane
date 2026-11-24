import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CanonicalError, notFound, type Tx } from './store';
import { parseInput } from './input';
import { siteDetails } from './site-details';
import { SITE_DETAIL_LABELS } from '../../../shared/siteDetails';

/** Sites, their rackspace details and their patch panels. A site's revision guards its form against stale saves. */

const name = z.string().trim().min(1).max(200);
const id = z.string().min(1).max(200);
const schemas = {
  create: z.object({ name }).strict(),
  rename: z.object({ siteId: id, name }).strict(),
  details: z.object({ siteId: id, details: siteDetails.patch }).strict(),
  panel: z.object({ siteId: id, name, portLabels: z.array(name).min(1).max(10000).refine(labels => new Set(labels).size === labels.length, 'Port names must be unique') }).strict(),
};

function requireSite(db: DatabaseSync, siteId: string) {
  const row = db.prepare('SELECT * FROM sites WHERE id = ?').get(siteId);
  if (!row) throw notFound('sites');
  return row;
}

/** Counts a change to the site, so a form opened before it is refused on save. */
export function bumpSiteRevision(db: DatabaseSync, siteId: string): void {
  db.prepare('UPDATE sites SET revision = revision + 1 WHERE id = ?').run(siteId);
}

export function createSite({ db }: Tx, input: { name: string }): string {
  const p = parseInput(schemas.create, input, { name: 'Name' });
  const siteId = randomUUID();
  db.prepare('INSERT INTO sites (id, name, revision) VALUES (?, ?, 1)').run(siteId, p.name);
  return siteId;
}

export function renameSite({ db }: Tx, input: { siteId: string; name: string }): void {
  const p = parseInput(schemas.rename, input, { name: 'Name' });
  if (requireSite(db, p.siteId).name === p.name) return;
  db.prepare('UPDATE sites SET name = ? WHERE id = ?').run(p.name, p.siteId);
  bumpSiteRevision(db, p.siteId);
}

/** Saves the rackspace, facility and power details given; fields left out keep their value. */
export function updateSiteDetails({ db }: Tx, input: { siteId: string; details: Record<string, unknown> }): void {
  const p = parseInput(schemas.details, input, SITE_DETAIL_LABELS);
  requireSite(db, p.siteId);
  if (siteDetails.update(db, p.siteId, p.details)) bumpSiteRevision(db, p.siteId);
}

/** Adds a patch panel with its ports. Panel names are unique within a site (ignoring case and spaces). */
export function createPanel({ db }: Tx, input: { siteId: string; name: string; portLabels: string[] }): string {
  const p = parseInput(schemas.panel, input, { name: 'Panel name', portLabels: 'Port names' });
  requireSite(db, p.siteId);
  if (db.prepare('SELECT 1 FROM panels WHERE site_id = ? AND lower(trim(name)) = lower(trim(?))').get(p.siteId, p.name)) {
    throw new CanonicalError('NAME_CONFLICT', `This site already has a panel named "${p.name.trim()}"`, 409);
  }
  const panelId = randomUUID();
  db.prepare('INSERT INTO panels (id, site_id, name) VALUES (?, ?, ?)').run(panelId, p.siteId, p.name);
  const insert = db.prepare('INSERT INTO ports VALUES (?, ?, ?)');
  for (const label of p.portLabels) insert.run(randomUUID(), panelId, label);
  return panelId;
}

const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** A site's readable ID, used in URLs; unique ignoring case. */
export function setSiteCode({ db }: Tx, p: { siteId: string; code: string }): void {
  if (!CODE.test(p.code)) throw new CanonicalError('INVALID_INPUT', 'A site ID uses letters, digits, ".", "_" or "-" (up to 64), e.g. ABC-XY1', 400);
  requireSite(db, p.siteId);
  if (db.prepare('SELECT 1 FROM sites WHERE code = ? COLLATE NOCASE AND id != ?').get(p.code, p.siteId)) throw new CanonicalError('NAME_CONFLICT', `Site ID ${p.code} is already used`, 409);
  db.prepare('UPDATE sites SET code = ? WHERE id = ?').run(p.code, p.siteId);
}

/**
 * Sets a panel's ports from its naming: new labels are added, ports no longer named are removed unless a patch or
 * a delivered fiber uses them. Also keeps the panel's rack unit, connector and naming settings.
 */
export function setPanelLayout({ db }: Tx, p: { panelId: string; portLabels: string[]; rackUnit: string | null; connectorType: string | null; naming: Record<string, unknown> }): void {
  if (!db.prepare('SELECT 1 FROM panels WHERE id = ?').get(p.panelId)) throw notFound('panels');
  const ports = db.prepare('SELECT id, label FROM ports WHERE panel_id = ?').all(p.panelId).map(r => ({ id: String(r.id), label: String(r.label) }));
  const wanted = new Set(p.portLabels);
  for (const label of p.portLabels) {
    if (!ports.some(port => port.label === label)) db.prepare('INSERT INTO ports (id, panel_id, label) VALUES (?, ?, ?)').run(randomUUID(), p.panelId, label);
  }
  for (const port of ports) {
    if (wanted.has(port.label)) continue;
    const used = db.prepare('SELECT 1 FROM local_patch_ends WHERE panel_port_id = ? UNION ALL SELECT 1 FROM handoff_ports WHERE port_id = ?').get(port.id, port.id);
    if (!used) db.prepare('DELETE FROM ports WHERE id = ?').run(port.id);
  }
  db.prepare('UPDATE panels SET rack_unit = ?, connector_type = ?, naming = ? WHERE id = ?').run(p.rackUnit, p.connectorType, JSON.stringify(p.naming), p.panelId);
}
