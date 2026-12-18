import type { CanonicalStore, Tx } from '../canonical/store';
import { bumpCircuitRevision, createCircuit, setCircuitCode, setCircuitOurSide, updateCircuit, updateCircuitDetails, updateEndpoint } from '../canonical/circuit-store';
import { archiveCircuit } from '../canonical/archive-store';
import { AppError } from '../middleware/errorHandlers';
import { loadModel, siteId as resolveSite } from '../views/model';
import { linkOobLine, unlinkOobLine } from './devices';

/**
 * The fiber form: the circuit (name, type, readable ID), its details and partner, and which sites its sides
 * are at. Panel ports and switch interfaces are set in the site's patch matrix, not here. The form sends the
 * revision it loaded; a save over someone else's newer edit is refused.
 */

type Raw = Record<string, any>;
const v = (x: unknown) => (x == null || String(x).trim() === '' ? null : String(x).trim());
const has = (o: unknown, k: string) => !!o && typeof o === 'object' && (o as Raw)[k] !== undefined;
/** management_oob is a DIA line used for out-of-band management: stored as DIA, recorded as the line of a switch's management. */
const modelType = (t: unknown) => (t === 'management_oob' || t === 'backbone' ? 'dia' : t === 'wave' || t === 'dzx' || t === 'dia' ? t : null);
type Saved = Record<string, unknown>;

/** The sites of the form's endpoints; more than the type has sides at our sites is refused, not dropped. */
function endpointSites(store: CanonicalStore, body: Raw, type: 'wave' | 'dia' | 'dzx'): (string | null)[] {
  const m = loadModel(store);
  const sites = (Array.isArray(body.endpoints) ? body.endpoints : []).map((e: Raw) => {
    const code = v(e?.site_id);
    if (!code) return null;
    const id = resolveSite(m, code);
    if (!id) throw new AppError(`Site ${code} does not exist`, 400);
    return id;
  });
  if (sites.filter(Boolean).length > (type === 'wave' ? 2 : 1)) {
    throw new AppError(type === 'wave' ? 'A WAVE fiber has at most two endpoints' : 'A DIA or DZX fiber has one endpoint, at our site', 400);
  }
  return sites;
}

export function createFiber(store: CanonicalStore, body: Raw): string {
  const meta = body.metadata ?? {};
  const type = modelType(meta.type);
  const name = v(meta.name);
  if (!type || !name) throw new AppError('A fiber needs a name and a type (WAVE, DIA or DZX)', 400);
  const code = v(body.id) ?? v(body.circuit?.circuit_id)?.replace(/[^A-Za-z0-9._-]+/g, '-') ?? null;
  if (!code) throw new AppError('A fiber needs a circuit ID', 400);
  const saved: Saved = { code, name, type };
  return store.write({ type: 'createFiber', payload: saved }, tx => {
    if (store.rows('SELECT 1 FROM circuits WHERE code = ? COLLATE NOCASE', code).length) throw new AppError(`Fiber ID ${code} is already used`, 409);
    const sites = endpointSites(store, body, type);
    const ourSlot = body.connection_relationship?.our_role === 'z_side' ? 'Z' : 'A';
    const partner = v(body.connection_relationship?.partner_company);   // as the form sends it (the form pre-fills a DIA's)
    const circuitId = createCircuit(tx, type === 'wave'
      ? { type, name, ownedSlot: 'A', aSiteId: sites[0] ?? null, zSiteId: sites[1] ?? null, externalName: null }
      : { type, name, ownedSlot: ourSlot, aSiteId: ourSlot === 'A' ? sites[0] ?? null : null, zSiteId: ourSlot === 'Z' ? sites[0] ?? null : null, externalName: partner });
    Object.assign(saved, { sites, ourSlot, partner });
    setCircuitCode(tx, { circuitId, code });
    saveForm(store, tx, circuitId, { ...body, endpoints: undefined, connection_relationship: { ...body.connection_relationship, partner_company: type === 'wave' ? body.connection_relationship?.partner_company : undefined, our_role: undefined } }, saved);
    return circuitId;
  });
}

export function updateFiber(store: CanonicalStore, circuitId: string, body: Raw): void {
  const saved: Saved = { circuitId };
  store.write({ type: 'updateFiber', payload: saved }, tx => {
    const circuit = loadModel(store).s.circuits.find(c => c.id === circuitId)!;
    if (body.revision !== undefined && body.revision !== circuit.revision) throw new AppError('This fiber was changed by someone else since you opened it; reload and try again', 409);
    saveForm(store, tx, circuitId, body, saved);
    // Every save counts, whichever part changed, so a form opened before it is refused.
    bumpCircuitRevision(tx.db, circuitId);
  });
}

function saveForm(store: CanonicalStore, tx: Tx, circuitId: string, body: Raw, saved: Saved): void {
  const meta = body.metadata ?? {};
  const m = loadModel(store);
  const circuit = m.s.circuits.find(c => c.id === circuitId)!;
  if (v(body.id) && v(body.id) !== m.circuitCode.get(circuitId)) setCircuitCode(tx, { circuitId, code: (saved.code = v(body.id)!) });

  const type = has(meta, 'type') ? modelType(meta.type) : null;
  const name = v(meta.name);
  if ((type && type !== circuit.type) || (name && name !== circuit.name)) {
    updateCircuit(tx, { circuitId, name: name ?? circuit.name, type: type ?? circuit.type });
    Object.assign(saved, { name: name ?? circuit.name, type: type ?? circuit.type });
  }

  const details: Raw = {};
  const map = (source: Raw | undefined, pairs: [string, string][]) => { for (const [from, to] of pairs) if (has(source, from)) details[to] = v(source![from]); };
  map(meta, [['provider', 'provider'], ['bandwidth', 'bandwidth'], ['status', 'status'], ['installed_date', 'installedDate']]);
  map(body.circuit, [['circuit_id', 'reference'], ['provider_reference', 'providerReference'], ['diversity', 'diversity'], ['protection', 'protection']]);
  map(body.connection_relationship?.partner_contact, [['name', 'partnerContactName'], ['title', 'partnerContactTitle'], ['phone', 'partnerContactPhone'], ['email', 'partnerContactEmail']]);
  if (Object.keys(details).length) { updateCircuitDetails(tx, { circuitId, details }); saved.details = details; }

  const rel = body.connection_relationship ?? {};
  const ends = () => loadModel(store).s.endpoints.filter(e => e.circuitId === circuitId);
  const external = ends().find(e => e.ownership === 'external');
  if (external && rel.our_role) {
    const want = rel.our_role === 'z_side' ? 'Z' : 'A';
    if (ends().find(e => e.ownership === 'owned')!.slot !== want) { setCircuitOurSide(tx, { circuitId, ourSlot: want }); saved.ourSlot = want; }
  }
  if (external && has(rel, 'partner_company')) {
    const partner = v(rel.partner_company);
    const current = ends().find(e => e.ownership === 'external')!;
    if (partner !== current.externalName) { updateEndpoint(tx, { endpointId: current.id, externalName: partner }); saved.partner = partner; }
  } else if (!external && has(rel, 'partner_company')) {
    // A wave has no partner end: its partner company (the carrier's name) is kept with its details.
    const partner = v(rel.partner_company);
    tx.db.prepare('INSERT INTO circuit_details (circuit_id, partner_company) VALUES (?, ?) ON CONFLICT(circuit_id) DO UPDATE SET partner_company = excluded.partner_company').run(circuitId, partner);
    saved.partner = partner;
  }

  if (Array.isArray(body.endpoints)) {
    const sites = endpointSites(store, body, type ?? circuit.type);
    const owned = ends().filter(e => e.ownership === 'owned').sort((a, b) => a.slot.localeCompare(b.slot));
    const wanted = sites.filter((s): s is string => !!s);
    const kept = new Set(owned.filter(e => e.siteId && wanted.includes(e.siteId)).map(e => e.siteId));
    const incoming = wanted.filter(s => !kept.has(s));
    for (const e of owned) {
      if (e.siteId && kept.has(e.siteId)) continue;
      const want = incoming.shift() ?? null;
      if (want !== e.siteId) updateEndpoint(tx, { endpointId: e.id, siteId: want });
    }
    saved.sites = sites;
  }

  // An out-of-band line is recorded on the management of the switch at its site; another type takes it off.
  if (has(meta, 'type')) {
    if (meta.type === 'management_oob') {
      const site = ends().find(e => e.ownership === 'owned' && e.siteId)?.siteId;
      if (!site) throw new AppError('An out-of-band line needs its site', 400);
      if (!linkOobLine(store, tx, circuitId, site)) throw new AppError('No switch at this site has out-of-band management; set it on the site\'s Devices tab first', 400);
    } else unlinkOobLine(store, tx, circuitId);
  }
}

/** Archives a fiber (the screen's delete): hidden from lists, kept with its history. */
export function archiveFiber(store: CanonicalStore, circuitId: string, reason: string | null): void {
  const why = reason ?? 'Archived from the fiber page';
  store.write({ type: 'archiveFiber', payload: { circuitId, reason: why } }, tx => archiveCircuit(tx, { circuitId, reason: why }), { archiving: true });
}
