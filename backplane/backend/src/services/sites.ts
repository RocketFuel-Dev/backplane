import type { CanonicalStore, Tx } from '../canonical/store';
import { bumpSiteRevision, createPanel, createSite as createSiteRecord, renameSite, setPanelLayout, setSiteCode, updateSiteDetails } from '../canonical/site-store';
import { installDevice } from '../canonical/physical-store';
import { AppError } from '../middleware/errorHandlers';
import { generateSitePortNames } from '../../../shared/portUtils';
import { loadModel } from '../views/model';
import { siteConnections, siteDevice, siteDevices } from '../views/sites';
import { addDeviceIn, applyOob } from './devices';
import { saveOobLineDetails } from './patchMatrix';

/**
 * The site form (create and edit): site name and code, rackspace details and the patch panel's naming and ports.
 * Creating a site may add its first devices (services/devices.ts); devices and their management are edited on the
 * Devices tab. Only the parts present in the body change. The form sends the revision it loaded; a save over someone
 * else's newer edit is refused.
 */

type Raw = Record<string, any>;
const has = (o: unknown, k: string) => !!o && typeof o === 'object' && (o as Raw)[k] !== undefined;
/** Form text to a detail value: blank means unknown. */
const v = (x: unknown) => (x == null || String(x).trim() === '' ? null : String(x).trim());

/** What a form save changed, for the change log (built while saving; never the unlock code). */
type Saved = Record<string, unknown>;

export function createSite(store: CanonicalStore, body: Raw): string {
  const code = v(body.id);
  const name = v(body.metadata?.name);
  if (!code || !name) throw new AppError('A site needs an ID and a name', 400);
  const saved: Saved = { code, name };
  return store.write({ type: 'createSite', payload: saved }, tx => {
    if (store.rows('SELECT 1 FROM sites WHERE code = ? COLLATE NOCASE', code).length) throw new AppError(`Site ID ${code} is already used`, 409);
    const siteId = createSiteRecord(tx, { name });
    setSiteCode(tx, { siteId, code });
    saveForm(store, tx, siteId, body, saved);
    return siteId;
  });
}

export function updateSite(store: CanonicalStore, siteId: string, body: Raw): void {
  const saved: Saved = { siteId };
  store.write({ type: 'updateSite', payload: saved }, tx => {
    const site = loadModel(store).s.sites.find(s => s.id === siteId)!;
    if (body.revision !== undefined && body.revision !== site.revision) throw new AppError('This site was changed by someone else since you opened it; reload and try again', 409);
    const meta = body.metadata ?? {};
    if (v(body.id) && v(body.id) !== loadModel(store).siteCode.get(siteId)) setSiteCode(tx, { siteId, code: (saved.code = v(body.id)!) });
    if (v(meta.name) && v(meta.name) !== site.name) renameSite(tx, { siteId, name: (saved.name = v(meta.name)!) });
    saveForm(store, tx, siteId, body, saved);
    // Every save counts, whichever part changed, so a form opened before it is refused.
    bumpSiteRevision(tx.db, siteId);
  });
}

function saveForm(store: CanonicalStore, tx: Tx, siteId: string, body: Raw, saved: Saved): void {
  const meta = body.metadata ?? {};
  const details: Raw = {};
  const map = (source: Raw | undefined, pairs: [string, string][]) => {
    for (const [from, to] of pairs) if (has(source, from)) details[to] = v(source![from]);
  };
  map(meta, [['site_name', 'displayName'], ['location', 'location'], ['rack_location', 'rackLocation'], ['deployed_date', 'deployedDate'], ['status', 'status']]);
  map(meta.rack_dimensions, [['height', 'rackHeight'], ['width', 'rackWidth'], ['depth', 'rackDepth']]);
  map(body.facility, [['provider', 'facilityProvider'], ['facility_id', 'facilityId'], ['address', 'facilityAddress']]);
  map(body.facility?.cage_info, [['cage_number', 'cage'], ['cabinet_number', 'cabinet'], ['demarc_panel', 'demarcPanel']]);
  map(body.power_management?.power_circuit, [['specification', 'powerCircuitSpecification'], ['type', 'powerCircuitType']]);
  map(body.power_management?.pdu, [['model_description', 'pduModel'], ['outlet_type', 'pduOutletType'], ['rack_position', 'pduRackPosition']]);
  map(body.network, [['router_ip', 'routerIp']]);
  if (Object.keys(details).length) { updateSiteDetails(tx, { siteId, details }); saved.details = details; }
  // Kept as the form sends them, as the form does (its create page writes "Patch matrix for <name> DZD").
  for (const [value, column] of [[meta.template, 'template'], [body.patch_matrix?.description, 'patch_matrix_description']] as const) {
    if (typeof value !== 'string') continue;
    tx.db.prepare(`INSERT INTO site_details (site_id, ${column}) VALUES (?, ?) ON CONFLICT(site_id) DO UPDATE SET ${column} = excluded.${column}`).run(siteId, value);
    saved[column] = value;
  }

  if (meta.patch_panel) saved.panel = savePanel(store, tx, siteId, meta.patch_panel, v(body.facility?.cage_info?.demarc_panel));
  // Devices are added and edited on the site's Devices tab; the create form may add the first switch with the site.
  if (Array.isArray(body.devices)) saved.devices = body.devices.map((device: Raw) => addDeviceIn(store, tx, siteId, device));
  // An active site's devices are installed, as one added to an active site is; without this, a site that started as
  // pending could never have a connection installed.
  if (v(meta.status) === 'active') {
    for (const { device, installation } of siteDevices(loadModel(store), siteId)) {
      if (installation.state !== 'planned') continue;
      installDevice(tx, { deviceId: device.id, siteId, position: installation.position, reason: 'Site set to active' });
      saved.devicesInstalled = [...(saved.devicesInstalled as string[] ?? []), device.id];
    }
  }
}

/** The panel's ports follow its naming: new labels are added; ports no longer named are removed unless in use. */
function savePanel(store: CanonicalStore, tx: Tx, siteId: string, panel: Raw, demarc: string | null): Saved {
  let labels: string[];
  try { labels = generateSitePortNames(panel); }
  catch (error) { throw new AppError(`Patch panel port naming: ${error instanceof Error ? error.message : 'not valid'}`, 400); }
  if (!labels.length) throw new AppError('The patch panel needs at least one port', 400);
  const { rack_unit, connector_type, ...naming } = panel;
  const existing = loadModel(store).s.panels.find(p => p.siteId === siteId);
  const panelId = existing?.id ?? createPanel(tx, { siteId, name: demarc ?? 'Patch panel', portLabels: labels });
  setPanelLayout(tx, { panelId, portLabels: labels, rackUnit: v(rack_unit), connectorType: v(connector_type), naming });
  // The naming object comes straight from the form, so the log gets the port labels it produced, not the object.
  return { portLabels: labels, rackUnit: v(rack_unit), connectorType: v(connector_type) };
}

/** The OOB settings: the switch's management address and gateway, and the OOB line's provider details. */
export function saveOobConfig(store: CanonicalStore, siteId: string, body: Raw): void {
  const text = (x: unknown) => (x == null || String(x).trim() === '' ? null : String(x).trim());
  const input = { address: text(body.ip_address) ?? text(body.oob_ip), gateway: text(body.gateway) ?? text(body.oob_gateway), interfaceName: text(body.oob_interface) };
  store.write({ type: 'saveOobConfig', payload: { siteId, ...input, provider: text(body.provider), circuitId: text(body.circuit_id) } }, tx => {
    const { device } = siteDevice(loadModel(store), siteId);
    if (!device) throw new AppError('Add the site\'s switch before its management settings', 400);
    applyOob(store, tx, device.id, input);
    const line = siteConnections(loadModel(store), siteId).find(c => c.connection_type === 'management_oob' && c.status !== 'decommissioned');
    if (line) saveOobLineDetails(tx, String(line.patch_id), body);
  });
}
