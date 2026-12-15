import { inCircuitOrder, type Model } from './model';
import { profileInterfaceName } from '../canonical/hardware-definitions';

/** The site shapes (shared/types.ts SiteDeployment, SiteListItem, Connection), built from the database. */

type Raw = Record<string, any>;
const s0 = (v: string | null | undefined) => v ?? '';
const naturalSort = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** The switch at a site: installed first, else planned. */
export function siteDevice(m: Model, siteId: string) {
  return siteDevices(m, siteId).find(d => d.device.kind === 'switch') ?? { installation: undefined, device: undefined, asset: undefined, partModel: undefined };
}

/** The devices planned or installed at a site: switches first, then in the order they were added. */
export function siteDevices(m: Model, siteId: string) {
  const installs = m.s.deviceInstallations.filter(i => i.siteId === siteId && (i.state === 'installed' || i.state === 'planned'))
    // A device's installation counts over a leftover plan.
    .filter((i, _, all) => i.state === 'installed' || !all.some(j => j.deviceId === i.deviceId && j.state === 'installed'));
  return installs.flatMap(installation => {
    const device = m.s.devices.find(d => d.id === installation.deviceId);
    if (!device) return [];
    const asset = m.s.assets.find(a => a.id === device.id);
    const partModel = asset ? m.s.partModels.find(p => p.id === asset.partModelId) : undefined;
    return [{ installation, device, asset, partModel }];
  }).sort((a, b) => Number(b.device.kind === 'switch') - Number(a.device.kind === 'switch')
    || (b.installation.state === 'installed' ? 1 : 0) - (a.installation.state === 'installed' ? 1 : 0)
    || a.installation.createdAt.localeCompare(b.installation.createdAt));
}

/** A device at a site in the screens' device shape, with what tells several apart: its ID, kind, status and ports. */
export function deviceRecord(m: Model, entry: ReturnType<typeof siteDevices>[number]): Raw {
  const { installation, device, asset, partModel } = entry;
  const extra = m.device.get(device.id);
  const profiled = m.s.deviceHardwareProfiles.some(p => p.deviceId === device.id);
  const record: Raw = {
    id: device.id,
    kind: device.kind,
    status: installation.state,
    hostname: device.name,
    serial: asset?.serial ?? '',
    model: partModel ? [partModel.manufacturer, partModel.model].filter(Boolean).join(' ') : undefined,
    os_version: s0(extra?.osVersion),
    eos_image_url: extra?.eosImageUrl ?? undefined,
    rack_unit: installation.position?.replace(/^U/i, '') ?? '',
    ...(extra && (extra.unsupportedTransceivers || extra.transceiverVendor) ? {
      // The unlock code is stored encrypted and never returned.
      unsupported_transceiver: { enabled: extra.unsupportedTransceivers, vendor_name: s0(extra.transceiverVendor), unlock_code: '' },
    } : {}),
  };
  // A profiled switch's ports follow its model (generateSwitchInterfaces); others list their own.
  if (!profiled) record.ports = m.s.devicePorts.filter(p => p.deviceId === device.id).sort((a, b) => a.ordinal - b.ordinal).map(p => ({ id: p.id, label: p.label }));
  if (device.kind !== 'converter') record.management = deviceManagement(m, device.id);
  return record;
}

/** A device's management in the screens' shape (network.management): out-of-band on the MGMT VRF, else in-band. */
function deviceManagement(m: Model, deviceId: string): Raw {
  const oob = m.s.networkContexts.find(c => c.deviceId === deviceId && c.routeScope.kind === 'vrf' && c.routeScope.vrfName === 'MGMT');
  const oobIface = oob?.interfaces[0];
  return oob ? {
    type: 'oob_dedicated',
    // No site uses a management VRF or loopback, and the app doesn't offer them (services/devices.ts).
    vrf_name: '',
    loopback_ip: '',
    oob_ip: oobIface?.addresses[0]?.cidr ?? '',
    oob_gateway: oob.routes.find(r => r.destination === '0.0.0.0/0')?.nextHop ?? '',
    oob_interface: oobIface?.label ?? 'Management1',
  } : {
    type: 'inband_single_ip',
    vrf_name: '',
    loopback_ip: '',
    oob_ip: '', oob_gateway: '', oob_interface: '',
  };
}

/** The interface name for a device port: the network interface's name if recorded, else the profile's name for the port. */
export function interfaceName(m: Model, devicePortId: string | undefined): string {
  if (!devicePortId) return '';
  const iface = m.s.networkContexts.flatMap(c => c.interfaces).find(i => i.devicePortId === devicePortId);
  if (iface) return iface.label;
  const label = m.s.devicePorts.find(p => p.id === devicePortId)?.label ?? '';
  return profileInterfaceName(label) ?? label;
}

/** Circuits with a side at the site (owned endpoint), plus any patched at the site. */
export function siteCircuitIds(m: Model, siteId: string): string[] {
  const ids = new Set<string>();
  for (const e of m.s.endpoints) if (e.siteId === siteId) ids.add(e.circuitId);
  for (const p of m.s.localPatches) {
    if (p.siteId !== siteId || (p.state !== 'planned' && p.state !== 'installed')) continue;
    const circuitId = m.s.endpoints.find(e => e.id === p.endpointId)?.circuitId;
    if (circuitId) ids.add(circuitId);
  }
  return inCircuitOrder(m, [...ids].filter(id => !m.archived.has(id)));
}

/** The fiber type the screens show: DIA circuits used as a site's out-of-band management line show as management_oob. */
export function circuitType(m: Model, circuitId: string): string {
  const circuit = m.s.circuits.find(c => c.id === circuitId);
  const oob = m.s.networkContexts.some(c => c.managementPaths.some(p => p.intent === 'oob' && p.circuitId === circuitId));
  return oob ? 'management_oob' : circuit?.type ?? 'dia';
}

export function sitePatches(m: Model, siteId: string) {
  return m.s.localPatches.filter(p => p.siteId === siteId && (p.state === 'planned' || p.state === 'installed'));
}


/**
 * Decommissioned connections still listed: those that are still the newest patch at the site for
 * their fiber and their ports. A later patch there (set back, or a new assignment) replaces the row.
 */
export function decommissionedPatches(m: Model, siteId: string) {
  const circuitOf = (p: { endpointId: string | null }) => m.s.endpoints.find(e => e.id === p.endpointId)?.circuitId ?? null;
  const here = m.s.localPatches.filter(p => p.siteId === siteId);
  const order = (p: { id: string }) => m.patchOrder.get(p.id) ?? 0;
  return here.filter(p => p.decommissioned && !here.some(q =>
    order(q) > order(p) && ((circuitOf(p) !== null && circuitOf(q) === circuitOf(p))
      || [q.a.portId, q.b.portId].some(port => port === p.a.portId || port === p.b.portId))));
}

type Patch = Model['s']['localPatches'][number];
const panelEndOf = (p: Patch) => [p.a, p.b].find(e => e.kind === 'panelPort');
/** A converter's other port, if the port is on a converter. */
function passthrough(m: Model, portId: string): string | undefined {
  const port = m.s.devicePorts.find(x => x.id === portId);
  const device = m.s.devices.find(d => d.id === port?.deviceId);
  if (device?.kind !== 'converter') return undefined;
  return m.s.devicePorts.find(x => x.deviceId === device.id && x.id !== portId)?.id;
}

/**
 * A connection's patches, from the one at the panel to the one at its device, through a converter if it has one
 * (panel port → converter → device port: two patches). Found from either patch, among `pool` (the site's live
 * patches, or its decommissioned ones).
 */
export function connectionPath(m: Model, patch: Patch, pool: readonly Patch[]): Patch[] {
  const touches = (p: Patch, portId: string) => p.a.portId === portId || p.b.portId === portId;
  let head = patch;
  if (!panelEndOf(patch)) {
    const through = [patch.a, patch.b].map(e => passthrough(m, e.portId)).find(Boolean);
    const found = through ? pool.find(p => p.id !== patch.id && touches(p, through) && panelEndOf(p)) : undefined;
    if (!found) return [patch];
    head = found;
  }
  const deviceEnd = [head.a, head.b].find(e => e.kind === 'devicePort');
  const through = deviceEnd ? passthrough(m, deviceEnd.portId) : undefined;
  const next = through ? pool.find(p => p.id !== head.id && touches(p, through)) : undefined;
  return next ? [head, next] : [head];
}

/** The status the patch matrix shows for a patch. */
const patchStatus = (m: Model, p: Patch) =>
  p.state === 'installed' ? 'installed' : p.state !== 'planned' ? 'decommissioned' : m.inProgress.has(p.id) ? 'in-progress' : 'planned';

/** The patch's live or decommissioned companions at its site, where its path is found. */
const poolFor = (m: Model, p: Patch) => p.state === 'planned' || p.state === 'installed' ? sitePatches(m, p.siteId) : decommissionedPatches(m, p.siteId);

/**
 * One patch-matrix row in the screens' shape, for a connection (given by any of its patches). Through a converter, the
 * row is the whole path: the panel port and fiber from the panel's patch, the interface and details from the
 * device's (as the documents read it), `via` naming the converter, and its segments for inventory.
 */
export function connection(m: Model, patchId: string): Raw {
  const given = m.s.localPatches.find(x => x.id === patchId)!;
  const path = connectionPath(m, given, poolFor(m, given));
  const head = path[0]!;
  const p = path[path.length - 1]!;
  const details = m.s.connectionDetails.find(d => d.patchId === p.id);
  const panelEnd = panelEndOf(head);
  const deviceEnd = [p.a, p.b].find(e => e.kind === 'devicePort' && !passthrough(m, e.portId)) ?? [p.a, p.b].find(e => e.kind === 'devicePort');
  const panelPort = m.s.ports.find(x => x.id === panelEnd?.portId);
  const device = m.s.devices.find(d => d.id === m.s.devicePorts.find(x => x.id === deviceEnd?.portId)?.deviceId);
  const circuitId = m.s.endpoints.find(e => e.id === head.endpointId)?.circuitId;
  const type = circuitId ? circuitType(m, circuitId) : 'dia';
  const extra = m.connection.get(p.id);
  const statuses = path.map(x => patchStatus(m, x));

  const row: Raw = {
    patch_id: p.id,
    patch_panel_port: panelPort?.label ?? '',
    switch_interface: interfaceName(m, deviceEnd?.portId),
    // Which of the site's devices the interface is on.
    ...(device ? { device_id: device.id, device_name: device.name } : {}),
    connector_type: s0(details?.connectorType),
    cable_type: s0(details?.cableType),
    fiber_ref: circuitId ? m.circuitCode.get(circuitId) ?? '' : '',
    connection_type: type,
    // A path is installed when every segment is; partly installed or under way is in progress.
    status: statuses.every(x => x === statuses[0]) ? statuses[0] : statuses.includes('decommissioned') ? 'decommissioned' : 'in-progress',
    description: s0(details?.description),
  };
  if (details?.mediaType) row.media_type = details.mediaType;
  if (extra?.fiberCount != null) row.fiber_count = extra.fiberCount;
  if (extra?.breakoutNotes) row.breakout_notes = extra.breakoutNotes;
  if (details?.latencyNominalMs) row.latency_nominal_ms = Number(details.latencyNominalMs);
  if (details?.latencyToleranceMs) row.latency_tolerance_ms = Number(details.latencyToleranceMs);

  const ip = ipConfig(m, p.id, deviceEnd?.portId);
  if (ip) row.ip_config = ip;

  const assigned = assignedOn(m, p.id);
  if (Object.keys(assigned).length) row.assigned_inventory = assigned;
  if (path.length > 1) {
    const converterPort = [head.a, head.b].find(e => e.kind === 'devicePort')!;
    const converter = m.s.devices.find(d => d.id === m.s.devicePorts.find(x => x.id === converterPort.portId)?.deviceId)!;
    const label = (portId: string) => m.s.devicePorts.find(x => x.id === portId)?.label ?? '';
    const inPort = converterPort.portId;
    row.via = { device_id: converter.id, device_name: converter.name, in_port: label(inPort), out_port: label(passthrough(m, inPort)!) };
    // Each hop, for its own cable and optics.
    row.segments = path.map((x, i) => {
      const own = m.s.connectionDetails.find(d => d.patchId === x.id);
      return {
      patch_id: x.id,
      from: i === 0 ? panelPort?.label ?? '' : `${converter.name} ${row.via.out_port}`,
      to: i === 0 ? `${converter.name} ${row.via.in_port}` : `${device?.name ?? ''} ${row.switch_interface}`,
      status: patchStatus(m, x),
      // Each hop's cabling: the panel side's own, the device side's the connection's.
      connector_type: s0(own?.connectorType),
      cable_type: s0(own?.cableType),
      assigned_inventory: assignedOn(m, x.id),
    }; });
  }
  return row;
}

/** What's assigned to one patch, in the assigned_inventory shape (as a row shows it). */
function assignedOn(m: Model, patchId: string): Raw {
  const assigned: Raw = {};
  for (const a of m.s.allocations) {
    if (a.target.kind !== 'localPatch' || a.target.id !== patchId || a.state === 'released') continue;
    if (a.resource.kind === 'asset') {
      const assetId = a.resource.assetId;
      const asset = m.s.assets.find(x => x.id === assetId);
      if ((asset ? m.partModel.get(asset.partModelId ?? '')?.category : null) === 'adapter') assigned.adapter_id = assetId; else assigned.transceiver_id = assetId;
    } else {
      const stockId = a.resource.stockId;
      const model = m.s.partModels.find(x => x.id === m.s.bulkStocks.find(st => st.id === stockId)?.partModelId)?.model;
      if (model) assigned.cable_model = model;
    }
  }
  return assigned;
}

function ipConfig(m: Model, patchId: string, devicePortId: string | undefined): Raw | null {
  const details = m.s.connectionDetails.find(d => d.patchId === patchId);
  const contexts = m.s.networkContexts;
  const iface = devicePortId ? contexts.flatMap(c => c.interfaces).find(i => i.devicePortId === devicePortId) : undefined;
  const context = iface ? contexts.find(c => c.interfaces.some(i => i.id === iface.id)) : undefined;
  const route = context?.routes.find(r => r.egressInterfaceId === iface?.id && (r.destination === '0.0.0.0/0' || r.destination === '::/0'));
  const hasDetails = details && ([details.remoteAddress, details.circuitName, details.provider, details.providerCircuitId, details.accessControl]
    .some(v => v != null) || details.dnsServers.length > 0 || details.extraPrefixes.length > 0);
  if (!iface && !hasDetails) return null;
  const ip: Raw = { ip_address: iface?.addresses[0]?.cidr ?? '' };
  if (route?.nextHop) ip.gateway = route.nextHop;
  if (details?.remoteAddress) ip.remote_ip = details.remoteAddress;
  if (details?.circuitName) ip.circuit_name = details.circuitName;
  if (details?.provider) ip.provider = details.provider;
  if (details?.providerCircuitId) ip.circuit_id = details.providerCircuitId;
  if (details?.accessControl) ip.access_control = details.accessControl === 'yes';
  if (details?.dnsServers.length) ip.dns_servers = details.dnsServers.map(d => ({ ip: d.ip, hostname: d.hostname ?? '' }));
  if (details?.extraPrefixes.length) {
    ip.extra_prefixes = details.extraPrefixes.map(x => ({ prefix: x.prefix, next_hop: x.nextHop, description: x.description ?? '', vlan: x.vlan }));
  }
  return ip;
}

export function siteConnections(m: Model, siteId: string): Raw[] {
  // One row per connection: a patch that doesn't start at the panel is the far end of a path through a converter.
  return [...sitePatches(m, siteId), ...decommissionedPatches(m, siteId)].filter(p => panelEndOf(p)).map(p => connection(m, p.id))
    .sort((a, b) => naturalSort(String(a.patch_panel_port), String(b.patch_panel_port)));
}

export function siteDeployment(m: Model, siteId: string): Raw {
  const site = m.s.sites.find(x => x.id === siteId)!;
  const d = m.s.siteDetails.find(x => x.siteId === siteId);
  const extra = m.site.get(siteId);
  const panels = m.s.panels.filter(p => p.siteId === siteId);
  const panel = panels[0];
  const panelExtra = panel ? m.panel.get(panel.id) : undefined;
  const portCount = panel ? m.s.ports.filter(p => p.panelId === panel.id).length : 0;

  const result: Raw = {
    id: m.siteCode.get(siteId),
    revision: site.revision,
    metadata: {
      name: site.name,
      site_name: s0(d?.displayName),
      location: s0(d?.location),
      rack_location: s0(d?.rackLocation),
      rack_dimensions: { height: s0(d?.rackHeight), depth: s0(d?.rackDepth), width: s0(d?.rackWidth) },
      patch_panel: {
        ...(panelExtra?.naming ?? {}),
        max_ports: typeof panelExtra?.naming?.max_ports === 'number' ? panelExtra.naming.max_ports : portCount,
        rack_unit: panelExtra?.rackUnit ?? '',
        ...(panelExtra?.connectorType ? { connector_type: panelExtra.connectorType } : {}),
      },
      deployed_date: s0(d?.deployedDate),
      status: d?.status ?? 'pending',
      template: extra?.template ?? 'backbone-100g',
    },
    devices: siteDevices(m, siteId).map(entry => deviceRecord(m, entry)),
    facility: {
      provider: s0(d?.facilityProvider),
      facility_id: s0(d?.facilityId),
      address: s0(d?.facilityAddress),
      cage_info: { cage_number: s0(d?.cage), cabinet_number: s0(d?.cabinet), demarc_panel: s0(d?.demarcPanel) },
    },
    power_management: {
      power_circuit: { specification: s0(d?.powerCircuitSpecification), type: d?.powerCircuitType ?? 'single' },
      pdu: { model_description: s0(d?.pduModel), outlet_type: s0(d?.pduOutletType), rack_position: s0(d?.pduRackPosition) },
    },
    patch_matrix: {
      description: extra?.patchMatrixDescription ?? 'Patch panel port to switch interface mappings with connector specifications',
      connections: siteConnections(m, siteId),
    },
    // Management belongs to each device (devices[].management); the router IP is the site's.
    network: { router_ip: s0((d as Raw | undefined)?.routerIp) },
    fiber_connections: siteCircuitIds(m, siteId).map(id => m.circuitCode.get(id)!).filter(Boolean),
    inventory: { items: siteInventoryItems(m, siteId) },
  };
  if (panels.length > 1) result.panels = panels.map(p => ({ id: p.id, name: p.name }));
  if (m.archived.has(siteId)) result.archived = true;
  return result;
}

export function siteListItem(m: Model, siteId: string): Raw {
  const site = m.s.sites.find(x => x.id === siteId)!;
  const d = m.s.siteDetails.find(x => x.siteId === siteId);
  const { partModel } = siteDevice(m, siteId);
  const item: Raw = {
    id: m.siteCode.get(siteId),
    name: site.name,
    location: s0(d?.location),
    status: d?.status ?? 'pending',
    // One per connection: the far patch of a path through a converter isn't counted again.
    connectionCount: [...sitePatches(m, siteId), ...decommissionedPatches(m, siteId)].filter(p => panelEndOf(p)).length,
    lastModified: s0(d?.deployedDate),
  };
  if (partModel) item.deviceModel = [partModel.manufacturer, partModel.model].filter(Boolean).join(' ');
  return item;
}

/** Items at the site's inventory location, in the InventoryItem shape (keyed by item ID). */
export function siteInventoryItems(m: Model, siteId: string): Record<string, Raw> {
  const location = m.s.inventoryLocations.find(l => l.kind === 'site' && l.siteId === siteId);
  return location ? inventoryItemsAt(m, location.id) : {};
}

/**
 * A location's items are listed in the order they arrived there: items carried over from the earlier JSON-file tool
 * in its order, then later arrivals by time. Returns a sort key: [0, list position] or [1, 0, arrival time].
 */
type Arrival = [number, number, string];
function arrival(importPosition: number | null | undefined, arrivedAt: string | undefined): Arrival {
  if (arrivedAt !== undefined) return [1, 0, arrivedAt];
  return importPosition != null ? [0, importPosition, ''] : [1, 0, ''];
}
const byArrival = (a: Arrival, b: Arrival) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]);
const imported = (changeId: string) => changeId.startsWith('legacy:');

export function inventoryItemsAt(m: Model, locationId: string): Record<string, Raw> {
  const entries: [Arrival, string, Raw][] = [];
  for (const asset of m.s.assets) {
    if (asset.locationId !== locationId) continue;
    const isDevice = m.s.devices.some(d => d.id === asset.id);
    const installed = isDevice && m.s.deviceInstallations.some(i => i.deviceId === asset.id && i.state === 'installed');
    const pm = m.s.partModels.find(p => p.id === asset.partModelId);
    const extra = m.partModel.get(asset.partModelId ?? "");
    const item = m.s.inventoryItems.find(i => i.assetId === asset.id);
    const allocation = m.s.allocations.find(a => a.resource.kind === 'asset' && a.resource.assetId === asset.id && a.state !== 'released');
    const condition = item?.condition?.toLowerCase() ?? '';
    const status = condition.startsWith('retired') ? 'retired' : condition.startsWith('damaged') ? 'damaged'
      : allocation?.state === 'inUse' || installed ? 'in-use' : 'available';
    // A device added in the app has no category of its own: a switch, or (converter, server) a "device".
    const category = extra?.category ?? (pm?.kind === 'switch' ? 'switch' : isDevice || pm?.kind === 'converter' || pm?.kind === 'server' ? 'device' : 'transceiver');
    const entry: Raw = {
      id: asset.id,
      type: category,
      model: pm?.model ?? '',
      ...(pm?.manufacturer ? { manufacturer: pm.manufacturer } : {}),
      ...(asset.serial ? { serial_number: asset.serial } : {}),
      ...(asset.partNumber ? { part_number: asset.partNumber } : {}),
      status,
    };
    if (extra?.specs) entry[`${category === 'switch' || category === 'device' ? 'device' : category}_specs`] = extra.specs;
    if (allocation && allocation.target.kind === 'localPatch') {
      const patchId = allocation.target.id;
      const patch = m.s.localPatches.find(p => p.id === patchId);
      const deviceEnd = patch ? [patch.a, patch.b].find(e => e.kind === 'devicePort') : undefined;
      // Carried-over assignments keep their original date (the allocation's own is when they were carried over).
      entry.assigned_to = { connection_interface: interfaceName(m, deviceEnd?.portId), assigned_date: m.assignedDate.get(allocation.id) ?? allocation.createdAt };
    }
    // Carried-over notes as written; otherwise the condition recorded when an item was marked damaged or retired.
    const notes = m.asset.get(asset.id)?.notes;
    if (notes) entry.notes = notes;
    else if (item?.condition && status !== 'available') entry.notes = item.condition;
    // An item moved here since arrived with its latest move.
    const moved = m.s.inventoryMovements.filter(mv => mv.assetId === asset.id && mv.toLocationId === locationId && !imported(mv.changeId))
      .map(mv => mv.createdAt).sort().at(-1);
    entries.push([arrival(m.asset.get(asset.id)?.importPosition, moved), asset.id, entry]);
  }
  for (const balance of m.s.bulkStockBalances) {
    // A cable model with none left here (all moved away) isn't listed.
    if (balance.locationId !== locationId || balance.quantity === 0) continue;
    const stock = m.s.bulkStocks.find(x => x.id === balance.stockId);
    const pm = m.s.partModels.find(p => p.id === stock?.partModelId);
    const extra = stock ? m.partModel.get(stock.partModelId) : undefined;
    const claims = m.s.bulkAllocationBalances.find(b => b.stockId === balance.stockId && b.locationId === locationId);
    const id = `stock:${balance.stockId}`;
    // One row per cable model at a location, where it was first added.
    const added = m.s.bulkStockMovements.filter(mv => mv.stockId === balance.stockId && mv.toLocationId === locationId && !imported(mv.changeId))
      .map(mv => mv.createdAt).sort()[0];
    const imports = arrival(m.stockAt.get(`${balance.stockId}:${locationId}`)?.importPosition, undefined);
    entries.push([imports[0] === 0 ? imports : [1, 0, added ?? ''], id, {
      id,
      revision: stock?.revision,
      type: extra?.category ?? 'cable',
      model: pm?.model ?? '',
      ...(pm?.manufacturer ? { manufacturer: pm.manufacturer } : {}),
      ...(stock?.partNumber ? { part_number: stock.partNumber } : {}),
      ...(extra?.specs ? { cable_specs: extra.specs } : {}),
      total_quantity: balance.quantity,
      available_quantity: claims?.unclaimed ?? balance.quantity,
      in_use_quantity: claims ? claims.inUse : 0,
    }]);
  }
  return Object.fromEntries(entries.sort((a, b) => byArrival(a[0], b[0])).map(([, id, entry]) => [id, entry]));
}
