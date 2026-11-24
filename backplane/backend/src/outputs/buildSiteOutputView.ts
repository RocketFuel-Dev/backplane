import type { CanonicalStore } from '../canonical/store';
import { deviceSettingsView, organizationView } from '../canonical/output-settings';
import { projectSiteOutputPaths } from '../canonical/output-topology';
import { loadModel } from '../views/model';
import { inventoryItemsAt, siteDevice, siteDevices } from '../views/sites';
import { OUTPUT_VIEW_VERSION } from '../../../shared/outputView';
import type { SiteOutputView, Contact, Circuit, InventoryLine, InventoryItem, SecretRef, SiteEquipment } from '../../../shared/outputView';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {};
const at = (v: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((current, key) => obj(current)[key], v);
const text = (v: unknown): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim();
  return !s || /^(tbd|n\/a|na|none|unknown|-)$/i.test(s) ? null : s;
};
const contact = (v: unknown): Contact | null => {
  if (!v || typeof v !== 'object') return null;
  const c = { name: text(at(v, 'name')), title: text(at(v, 'title')), phone: text(at(v, 'phone')), email: text(at(v, 'email')) };
  return Object.values(c).some(Boolean) ? c : null;
};
const ref = (key: string): SecretRef => ({ kind: 'secret', key });
const nonEmpty = <T>(v: T | null): v is T => v !== null;
/** A value as written (the documents print it so, "TBD" included). */
const written = (v: unknown): string | null => typeof v === 'string' || typeof v === 'number' ? String(v) : null;
const count = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;

/** Build a document-ready, secret-free view from the model. Missing facts stay unknown. */
/** The site's facts for its documents, about one switch: `deviceId`, else the site's switch (installed first). */
export function buildSiteOutputView(store: CanonicalStore, siteId: string, deviceId?: string): SiteOutputView {
  const m = loadModel(store);
  const s = m.s;
  const site = s.sites.find(x => x.id === siteId);
  if (!site) throw new Error(`Site not found: ${siteId}`);
  const details = s.siteDetails.find(d => d.siteId === siteId);
  if (!details) throw new Error(`Site details not found: ${siteId}`);
  const panelRows = s.panels.filter(p => p.siteId === siteId);
  const panelPorts = s.ports.filter(p => panelRows.some(panel => panel.id === p.panelId));
  const panelRow = panelRows[0] ? store.rows('SELECT rack_unit, naming FROM panels WHERE id = ?', panelRows[0].id)[0] : undefined;
  const placed = siteDevices(m, siteId);
  const chosen = deviceId ? placed.find(d => d.device.id === deviceId && d.device.kind === 'switch') : siteDevice(m, siteId);
  if (deviceId && !chosen) throw new Error(`Switch not at this site: ${deviceId}`);
  const installation = chosen?.installation;
  const device = chosen?.device;
  const deviceAsset = s.assets.find(a => a.id === device?.id);
  const model = s.partModels.find(m => m.id === deviceAsset?.partModelId);
  const deviceRow = device ? store.rows('SELECT os_version, eos_image_url, unsupported_transceivers, transceiver_vendor FROM devices WHERE id = ?', device.id)[0] : undefined;
  const contexts = s.networkContexts.filter(c => c.deviceId === device?.id);
  const oobContext = contexts.find(c => c.routeScope.kind === 'vrf' && c.routeScope.vrfName === 'MGMT');
  const managementPath = contexts.flatMap(c => c.managementPaths).find(p => p.intent === 'oob') ?? contexts.flatMap(c => c.managementPaths).find(p => p.intent === 'inband');
  const patches = s.localPatches.filter(p => p.siteId === siteId && (p.state === 'planned' || p.state === 'installed'));
  const inProgress = new Set(store.rows('SELECT id FROM local_patches WHERE site_id = ? AND in_progress = 1', siteId).map(r => String(r.id)));
  // As the screens name them: an out-of-band management circuit is "management_oob" (modelled as DIA), a patch "in-progress".
  const oobCircuits = new Set(s.networkContexts.flatMap(c => c.managementPaths).filter(p => p.intent === 'oob' && p.circuitId).map(p => p.circuitId!));
  const circuitType = (circuitId: string | undefined) => {
    const circuit = s.circuits.find(c => c.id === circuitId);
    return circuit ? oobCircuits.has(circuit.id) ? 'management_oob' : circuit.type : null;
  };
  const projection = projectSiteOutputPaths(s, siteId, {
    statuses: new Map(patches.map(patch => [patch.id, patch.state === 'installed' ? 'installed' : inProgress.has(patch.id) ? 'in-progress' : 'planned'])),
    connectionTypes: new Map(patches.map(patch => [patch.id, circuitType(s.endpoints.find(e => e.id === patch.endpointId)?.circuitId)])),
  });
  const circuitIds = new Set<string>();
  for (const p of patches) {
    const id = s.endpoints.find(e => e.id === p.endpointId)?.circuitId;
    if (id) circuitIds.add(id);
  }
  for (const e of s.endpoints) if (e.siteId === siteId) circuitIds.add(e.circuitId);
  const circuits: Circuit[] = s.circuits.filter(c => circuitIds.has(c.id)).map(c => {
    const circuitDetails = s.circuitDetails.find(d => d.circuitId === c.id);
    if (!circuitDetails) throw new Error(`Circuit details not found: ${c.id}`);
    const ends = s.endpoints.filter(e => e.circuitId === c.id);
    const far = ends.find(e => e.ownership === 'external');
    return {
      circuitId: c.id, code: c.code, type: c.type, name: text(c.name) ?? '',
      legacyType: circuitType(c.id), reference: circuitDetails.reference,
      provider: circuitDetails.provider, providerReference: circuitDetails.providerReference,
      bandwidth: circuitDetails.bandwidth, status: circuitDetails.status,
      installedDate: circuitDetails.installedDate,
      ourRole: c.type === 'wave' ? null : ends.find(e => e.ownership === 'owned')?.slot === 'Z' ? 'z_side' : 'a_side',
      partner: { company: text(far?.externalName), contact: contact({
        name: circuitDetails.partnerContactName, title: circuitDetails.partnerContactTitle,
        phone: circuitDetails.partnerContactPhone, email: circuitDetails.partnerContactEmail,
      }) },
      endpoints: ends.map(e => ({ slot: e.slot, ownership: e.ownership, siteName: text(s.sites.find(x => x.id === e.siteId)?.name), externalName: text(e.externalName) })),
      localEnd: (() => {
        // Our end at this site: as its fiber record described it, at the panel port it's delivered to.
        const end = ends.find(e => e.ownership === 'owned' && e.siteId === siteId);
        if (!end) return null;
        const extra = m.endpoint.get(end.id);
        const handoff = s.handoffs.find(h => h.endpointId === end.id);
        return { location: extra?.location ?? null, datacenter: extra?.datacenter ?? null,
          port: s.ports.find(p => p.id === handoff?.portIds[0])?.label ?? null, cableType: extra?.cableType ?? null };
      })(),
    };
  });
  const locationIds = new Set(s.inventoryLocations.filter(l => l.siteId === siteId).map(l => l.id));
  const inventory: InventoryLine[] = [
    ...s.assets.filter(a => a.locationId !== null && locationIds.has(a.locationId)).map(a => {
      const pm = s.partModels.find(x => x.id === a.partModelId);
      return { kind: 'asset' as const, type: text(m.partModel.get(a.partModelId ?? '')?.category) ?? text(pm?.kind), model: text(pm?.model), serial: text(a.serial), quantity: 1,
        inUse: s.allocations.some(x => x.resource.kind === 'asset' && x.resource.assetId === a.id && x.state === 'inUse') || s.deviceInstallations.some(i => i.deviceId === a.id && i.state === 'installed') ? 1 : 0,
        condition: text(s.inventoryItems.find(i => i.assetId === a.id)?.condition) };
    }),
    ...s.bulkStockBalances.filter(b => locationIds.has(b.locationId)).map(b => {
      const stock = s.bulkStocks.find(x => x.id === b.stockId);
      const pm = s.partModels.find(x => x.id === stock?.partModelId);
      return { kind: 'bulkStock' as const, type: text(m.partModel.get(stock?.partModelId ?? '')?.category), model: text(pm?.model), serial: null, quantity: b.quantity,
        inUse: s.bulkAllocationBalances.find(x => x.stockId === b.stockId && x.locationId === b.locationId)?.inUse ?? 0, condition: null };
    }),
  ];

  // The site's items as the inventory screen lists them, by their code.
  const siteLocation = s.inventoryLocations.find(l => l.siteId === siteId);
  const siteItems: InventoryItem[] = siteLocation ? Object.entries(inventoryItemsAt(m, siteLocation.id)).map(([id, item]) => ({
    id: (id.startsWith('stock:') ? m.stockAt.get(`${id.slice('stock:'.length)}:${siteLocation.id}`)?.code : m.asset.get(id)?.code) ?? id,
    // A switch is named with its manufacturer ("Arista 7280CR3A-32S"), other items by model alone.
    type: written(item.type), model: written(item.type === 'switch' && item.manufacturer ? `${item.manufacturer} ${item.model}` : item.model),
    serialNumber: written(item.serial_number), status: written(item.status),
    notes: written(item.notes), assignedInterface: written(item.assigned_to?.connection_interface), totalQuantity: count(item.total_quantity),
    availableQuantity: count(item.available_quantity), inUseQuantity: count(item.in_use_quantity),
  })) : [];

  const oobIface = oobContext?.interfaces.find(i => i.devicePortId === s.devicePorts.find(p => p.deviceId === device?.id && p.label === 'Management port')?.id) ?? oobContext?.interfaces[0];
  const oobRoute = oobContext?.routes.find(r => r.egressInterfaceId === oobIface?.id && (r.destination === '0.0.0.0/0' || r.destination === '::/0'));
  return {
    version: OUTPUT_VIEW_VERSION,
    source: { siteId },
    organization: organizationView(s),
    site: { name: text(site.name) ?? '', code: site.code, displayName: details.displayName, location: details.location,
      rackLocation: details.rackLocation, rackDimensions: [details.rackHeight, details.rackWidth, details.rackDepth].some(nonEmpty) ? {
        height: details.rackHeight, width: details.rackWidth, depth: details.rackDepth } : null,
      deployedDate: details.deployedDate, status: details.status, template: m.site.get(siteId)?.template ?? null,
      patchPanel: panelRow ? {
        rackUnit: written(panelRow.rack_unit),
        customPorts: (() => {
          const ports = at(typeof panelRow.naming === 'string' ? JSON.parse(panelRow.naming) : null, 'port_naming', 'custom_ports');
          return Array.isArray(ports) && ports.every(port => typeof port === 'string') ? ports as string[] : null;
        })(),
      } : null },
    facility: { provider: details.facilityProvider, facilityId: details.facilityId, address: details.facilityAddress,
      cage: details.cage, cabinet: details.cabinet, demarcPanel: details.demarcPanel },
    power: [details.powerCircuitType, details.powerCircuitSpecification, details.pduModel, details.pduOutletType, details.pduRackPosition].some(nonEmpty) ? {
      circuitType: details.powerCircuitType, circuitSpecification: details.powerCircuitSpecification,
      pduModel: details.pduModel, outletType: details.pduOutletType, pduRackPosition: details.pduRackPosition } : null,
    device: device ? { deviceId: device.id, hostname: text(device.name) ?? '', manufacturer: text(model?.manufacturer), model: text(model?.model),
      serial: text(deviceAsset?.serial), hardwareProfile: text(s.deviceHardwareProfiles.find(h => h.deviceId === device.id)?.profileId),
      position: text(installation?.position), installed: installation?.state === 'installed', osVersion: text(deviceRow?.os_version),
      osImageUrl: text(deviceRow?.eos_image_url),
      unsupportedTransceiver: deviceRow?.unsupported_transceivers === 1 ? {
        vendorName: text(deviceRow.transceiver_vendor), unlockCode: ref(`device:${device.id}:unlock-code`) } : null } : null,
    panels: panelRows.map(p => ({ panelId: p.id, name: text(p.name) ?? '', portLabels: panelPorts.filter(x => x.panelId === p.id).map(x => text(x.label)).filter(nonEmpty) })),
    devices: placed.map(({ device: d, installation: i, asset, partModel }) => ({ deviceId: d.id, name: text(d.name) ?? '', kind: d.kind as SiteEquipment['kind'],
      manufacturer: text(partModel?.manufacturer), model: text(partModel?.model), serial: text(asset?.serial), position: text(i.position),
      installed: i.state === 'installed', ports: s.devicePorts.filter(p => p.deviceId === d.id).sort((a, b) => a.ordinal - b.ordinal).map(p => p.label) })),
    // The document's switch's connections; one ending at another device is in that device's documents.
    connections: projection.connections.filter(c => !device || c.terminal.device.id === device.id), connectionDiagnostics: projection.diagnostics, circuits,
    // A switch without out-of-band management is managed in-band, as the screens show it (views/sites.ts).
    management: { type: managementPath?.intent ?? (device ? 'inband' : 'unknown'),
      routerIp: text((details as { routerIp?: unknown }).routerIp),
      oob: oobContext ? { interface: text(oobIface?.label) ?? 'Management1', address: text(oobIface?.addresses[0]?.cidr),
        gateway: text(oobRoute?.nextHop), vrf: text(oobContext.routeScope.vrfName) ?? 'MGMT' } : null },
    settings: deviceSettingsView(s, device?.id ?? ''), inventory, inventoryItems: siteItems,
  };
}
