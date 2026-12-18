import { randomUUID } from 'node:crypto';
import type { CanonicalStore, Tx } from '../canonical/store';
import { createDevice, createPartModel, deviceFromAsset, endDeviceInstallation, installDevice, planDeviceInstallation, renameDevice, updateDevice } from '../canonical/physical-store';
import { createProfiledDevice, PROFILE_PORT_LABELS, profileDevice } from '../canonical/hardware-store';
import { createNetworkContext, updateNetworkContext } from '../canonical/network-store';
import { AppError } from '../middleware/errorHandlers';
import { ARISTA_32S, PROFILE_32S, splitModel } from '../canonical/part-models';
import { loadModel, type Model } from '../views/model';
import { siteDevices } from '../views/sites';
import { setUnlockCode } from './secrets';

/**
 * A site's devices (the Devices tab): adding one, new or from the inventory, editing its details and management,
 * installing it and removing it from the site. Switches, servers and other equipment have management; a converter is
 * a two-port device without it, and only the 32S gets a production config.
 */

type Raw = Record<string, any>;
const has = (o: unknown, k: string) => !!o && typeof o === 'object' && (o as Raw)[k] !== undefined;
const v = (x: unknown) => (x == null || String(x).trim() === '' ? null : String(x).trim());
const position = (unit: unknown) => { const u = v(unit); return u && /^\d+$/.test(u) ? `U${u}` : u; };
const KINDS = ['switch', 'converter', 'server', 'other'] as const;
type Kind = typeof KINDS[number];
/** A converter's two ports unless named: the fiber side and the copper side of a media converter. */
const CONVERTER_PORTS = ['Fiber', 'Copper'];

function partModelFor(store: CanonicalStore, tx: Tx, model: string, kind: Kind): { id: string; is32S: boolean } {
  const split = splitModel(null, model, kind === 'switch' ? 'Unknown switch' : 'Unknown device');
  const found = loadModel(store).s.partModels.find(p => p.kind === kind && p.model === split.model && (p.manufacturer ?? null) === split.manufacturer);
  const id = found?.id ?? createPartModel(tx, { manufacturer: split.manufacturer, model: split.model, kind });
  return { id, is32S: kind === 'switch' && split.manufacturer === ARISTA_32S.manufacturer && split.model === ARISTA_32S.model };
}

/** The device at the site, or a 404. */
function deviceAt(m: Model, siteId: string, deviceId: string) {
  const entry = siteDevices(m, siteId).find(d => d.device.id === deviceId);
  if (!entry) throw new AppError('This device is not at this site', 404);
  return entry;
}

export function addDevice(store: CanonicalStore, siteId: string, body: Raw): string {
  return store.write({ type: 'addDevice', payload: { siteId, ...summary(body) } }, tx => addDeviceIn(store, tx, siteId, body).deviceId);
}

const summary = (body: Raw) => ({ inventoryItemId: v(body.inventory_item_id), kind: v(body.kind), hostname: v(body.hostname), model: v(body.model), serial: v(body.serial), rackUnit: v(body.rack_unit) });

/**
 * Adds a device to the site: an item from the site's or the warehouse's stock (it keeps its identity and serial), or
 * a new one. It's installed when asked, or when the site is active; planned otherwise.
 */
export function addDeviceIn(store: CanonicalStore, tx: Tx, siteId: string, body: Raw): Raw {
  const name = v(body.hostname);
  if (!name) throw new AppError('A device needs a name', 400);
  const m = loadModel(store);
  const reason = 'Added on the Devices tab';
  let deviceId: string;
  let kind: Kind;
  const itemId = v(body.inventory_item_id);
  if (itemId) {
    const asset = m.s.assets.find(a => a.id === itemId);
    if (!asset) throw new AppError('That item is not in the inventory', 404);
    const existing = m.s.devices.find(d => d.id === itemId);
    if (existing) {
      // A device taken off a site comes back as it was; one placed elsewhere has to be removed there first.
      if (m.s.deviceInstallations.some(i => i.deviceId === itemId && (i.state === 'planned' || i.state === 'installed'))) throw new AppError('That device is already placed at a site', 409);
      if (name !== existing.name) renameDevice(tx, { deviceId: itemId, name });
      return place(store, tx, siteId, itemId, existing.kind as Kind, body, reason, true);
    }
    const location = m.s.inventoryLocations.find(l => l.id === asset.locationId);
    if (!location || (location.kind === 'site' && location.siteId !== siteId)) throw new AppError('That item is at another site; move it here first', 409);
    if (m.s.allocations.some(a => a.resource.kind === 'asset' && a.resource.assetId === itemId && a.state !== 'released')) throw new AppError('That item is assigned to a connection', 409);
    const pm = m.s.partModels.find(p => p.id === asset.partModelId);
    if (!pm || pm.kind === 'other') throw new AppError('That item is not a switch, converter or server', 400);
    kind = pm.kind as Kind;
    const is32S = kind === 'switch' && pm.manufacturer === ARISTA_32S.manufacturer && pm.model === ARISTA_32S.model;
    deviceFromAsset(tx, { assetId: itemId, name, kind, profile: kind === 'converter' ? 'generic-converter-2port@1' : 'manual-physical@1',
      portLabels: is32S ? PROFILE_PORT_LABELS : ports(kind, body.ports) });
    if (is32S) profileDevice(tx, itemId);
    deviceId = itemId;
  } else {
    kind = (KINDS as readonly string[]).includes(String(body.kind ?? 'switch')) ? (body.kind ?? 'switch') : (() => { throw new AppError('A device is a switch, converter, server or other', 400); })();
    const pm = partModelFor(store, tx, v(body.model) ?? (kind === 'converter' ? 'Media converter' : kind === 'switch' ? 'Unknown switch' : 'Unknown device'), kind);
    deviceId = pm.is32S
      ? createProfiledDevice(tx, { name, partModelId: pm.id, serial: v(body.serial), locationId: null, hardwareProfileId: PROFILE_32S, reason })
      : createDevice(tx, { name, kind, partModelId: pm.id, serial: v(body.serial), locationId: null,
        profile: kind === 'converter' ? 'generic-converter-2port@1' : 'manual-physical@1', portLabels: ports(kind, body.ports), reason });
  }
  return place(store, tx, siteId, deviceId, kind, body, reason, !!itemId);
}

/** Plans or installs the device at the site (installed when asked, or when the site is active), then saves its details. */
function place(store: CanonicalStore, tx: Tx, siteId: string, deviceId: string, kind: Kind, body: Raw, reason: string, fromStock: boolean): Raw {
  const install = body.status ? body.status === 'installed' : loadModel(store).s.siteDetails.find(d => d.siteId === siteId)?.status === 'active';
  if (install) installDevice(tx, { deviceId, siteId, position: position(body.rack_unit), reason });
  else planDeviceInstallation(tx, { deviceId, siteId, position: position(body.rack_unit) });
  const saved = saveDeviceIn(store, tx, siteId, deviceId, { ...body, hostname: undefined, model: undefined, serial: fromStock ? undefined : body.serial, rack_unit: undefined });
  return { deviceId, kind, installed: install, ...saved };
}

/** A device's ports as named in the form; a converter has two, others any number (none until described). */
function ports(kind: Kind, labels: unknown): string[] {
  const named = Array.isArray(labels) ? labels.map(v).filter((x): x is string => !!x) : [];
  if (kind !== 'converter') return named;
  if (named.length && named.length !== 2) throw new AppError('A converter has exactly two ports', 400);
  return named.length ? named : CONVERTER_PORTS;
}

/** The device's details from its card: name, model, serial, OS, image, rack unit and unsupported optics. */
export function updateSiteDevice(store: CanonicalStore, siteId: string, deviceId: string, body: Raw): void {
  store.write({ type: 'updateDevice', payload: { siteId, deviceId } }, tx => {
    deviceAt(loadModel(store), siteId, deviceId);
    saveDeviceIn(store, tx, siteId, deviceId, body);
  });
}

function saveDeviceIn(store: CanonicalStore, tx: Tx, siteId: string, deviceId: string, d: Raw): Raw {
  const m = loadModel(store);
  const { device, asset, installation, partModel } = deviceAt(m, siteId, deviceId);
  const hostname = v(d.hostname);
  if (hostname && hostname !== device.name) renameDevice(tx, { deviceId, name: hostname });

  let partModelId: string | undefined;
  if (has(d, 'model') && v(d.model)) {
    const currentName = partModel ? [partModel.manufacturer, partModel.model].filter(Boolean).join(' ') : null;
    if (v(d.model) !== currentName) {
      const pm = partModelFor(store, tx, v(d.model)!, device.kind as Kind);
      if (m.s.deviceHardwareProfiles.some(p => p.deviceId === deviceId) && !pm.is32S) {
        throw new AppError(`This switch is recorded with the ${ARISTA_32S.model} port layout; it can't be changed to ${v(d.model)}`, 400);
      }
      partModelId = pm.id;
    }
  }
  const unlock = d.unsupported_transceiver ?? {};
  // The unlock code is stored separately (encrypted, logged by name); it is never part of the change.
  const fields = {
    deviceId, partModelId,
    serial: has(d, 'serial') && v(d.serial) !== (asset?.serial ?? null) ? v(d.serial) : undefined,
    osVersion: has(d, 'os_version') ? v(d.os_version) : undefined,
    eosImageUrl: has(d, 'eos_image_url') ? v(d.eos_image_url) : undefined,
    unsupportedTransceivers: has(unlock, 'enabled') ? Boolean(unlock.enabled) : undefined,
    transceiverVendor: has(unlock, 'vendor_name') ? v(unlock.vendor_name) : undefined,
    rackUnit: has(d, 'rack_unit') && position(d.rack_unit) !== installation.position ? position(d.rack_unit) : undefined,
  };
  updateDevice(tx, fields);
  if (unlock.enabled && v(unlock.unlock_code)) setUnlockCode(store, deviceId, v(unlock.unlock_code)!);
  if (d.management) saveManagementIn(store, tx, deviceId, d.management);
  return { hostname, ...fields };
}

/** Installs a planned device at its planned position. */
export function installSiteDevice(store: CanonicalStore, siteId: string, deviceId: string): void {
  store.write({ type: 'installDevice', payload: { siteId, deviceId } }, tx => {
    const { installation } = deviceAt(loadModel(store), siteId, deviceId);
    installDevice(tx, { deviceId, siteId, position: installation.position, reason: 'Installed on the Devices tab' });
  });
}

/** Takes a device off the site (it stays in the site's stock); refused while connections use it. */
export function removeSiteDevice(store: CanonicalStore, siteId: string, deviceId: string): void {
  store.write({ type: 'removeDevice', payload: { siteId, deviceId } }, tx => {
    deviceAt(loadModel(store), siteId, deviceId);
    endDeviceInstallation(tx, { deviceId, siteId, reason: 'Removed on the Devices tab' });
  });
}

const newChild = () => `net-child:${randomUUID()}`;
const CIDR4 = /^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/;
const IP4 = /^(\d{1,3}\.){3}\d{1,3}$/;

/** A device's management (the network.management shape), saved with its other details. */
function saveManagementIn(store: CanonicalStore, tx: Tx, deviceId: string, mgmt: Raw): Raw {
  const m = loadModel(store);
  if (m.s.devices.find(d => d.id === deviceId)?.kind === 'converter') throw new AppError('A converter has no management settings', 400);
  const oob = oobContext(m, deviceId);
  if (mgmt.type === 'oob_dedicated') {
    const input = { address: v(mgmt.oob_ip), gateway: v(mgmt.oob_gateway), interfaceName: v(mgmt.oob_interface) };
    if (input.address || input.gateway) applyOob(store, tx, deviceId, input);
    return { type: mgmt.type, ...input };
  }
  if (oob) throw new AppError('Changing a device from out-of-band to in-band management is not supported yet', 400);
  // In-band management is a single IP with no VRF or loopback on every site; the app doesn't offer the others.
  const changed = (mgmt.type ?? 'inband_single_ip') !== 'inband_single_ip' || v(mgmt.vrf_name) !== null || v(mgmt.loopback_ip) !== null;
  if (changed) throw new AppError('Changing the in-band management type, VRF or loopback is not supported yet', 400);
  return { type: mgmt.type ?? 'inband_single_ip' };
}

function oobContext(m: Model, deviceId: string) {
  return m.s.networkContexts.find(c => c.deviceId === deviceId && c.routeScope.kind === 'vrf' && c.routeScope.vrfName === 'MGMT');
}

/** Creates or updates a device's out-of-band management (VRF MGMT, Management1, default route via the gateway). */
export function applyOob(store: CanonicalStore, tx: Tx, deviceId: string, input: { address: string | null; gateway: string | null; interfaceName: string | null }): void {
  if (input.address && !CIDR4.test(input.address)) throw new AppError('The management address needs a prefix length, e.g. 192.0.2.10/30', 400);
  if (input.gateway && !IP4.test(input.gateway)) throw new AppError('The management gateway is an IPv4 address, e.g. 192.0.2.9', 400);
  const m = loadModel(store);
  const ctx = oobContext(m, deviceId);
  const label = input.interfaceName ?? ctx?.interfaces[0]?.label ?? 'Management1';
  const port = m.s.devicePorts.find(p => p.deviceId === deviceId && (p.label === 'Management port' || p.label === label));
  const iface = ctx?.interfaces[0];
  const ifaceId = iface?.id ?? newChild();
  const devicePortId = iface?.devicePortId ?? port?.id ?? null;
  const address = input.address ?? iface?.addresses[0]?.cidr ?? null;
  const route = ctx?.routes.find(r => r.destination === '0.0.0.0/0');
  const gateway = input.gateway ?? route?.nextHop ?? null;
  const facts = {
    name: ctx?.name ?? 'Out-of-band management',
    routeScope: { kind: 'vrf' as const, vrfName: 'MGMT' },
    // A device without a port of that name (one described by hand) gets the interface by name only.
    interfaces: [{ id: ifaceId, label, kind: devicePortId ? 'physical' as const : 'unresolved' as const, devicePortId, addresses: address ? [{ family: 'ipv4' as const, cidr: address }] : [] }],
    routes: gateway ? [{ id: route?.id ?? newChild(), family: 'ipv4' as const, destination: '0.0.0.0/0', nextHop: gateway, egressInterfaceId: ifaceId }] : [],
    managementPaths: ctx?.managementPaths.length ? ctx.managementPaths : [{ id: newChild(), name: 'Out-of-band management', intent: 'oob' as const, interfaceIds: [ifaceId], circuitId: null }],
    notes: (ctx as Raw | undefined)?.notes ?? null,
  };
  if (ctx) updateNetworkContext(tx, { contextId: ctx.id, ...facts });
  else createNetworkContext(tx, { deviceId, ...facts });
}

/**
 * Makes a DIA circuit the out-of-band line of a switch at the site: `deviceId`'s when given (replacing its line, as
 * patching to its management port does), else a switch there with out-of-band management and no line yet. The line is
 * recorded on the switch's management (its MGMT setup's management path), which is what makes the circuit show as
 * management_oob. A circuit is one switch's line, and a switch has one line. Returns false when no switch there has
 * out-of-band management; without `deviceId`, refuses when every one already has its line.
 */
export function linkOobLine(store: CanonicalStore, tx: Tx, circuitId: string, siteId: string, deviceId: string | null = null): boolean {
  const m = loadModel(store);
  const candidates = siteDevices(m, siteId).filter(d => d.device.kind === 'switch' && (!deviceId || d.device.id === deviceId))
    .map(d => oobContext(m, d.device.id)).filter((c): c is NonNullable<typeof c> => !!c && c.managementPaths.some(p => p.intent === 'oob'));
  if (candidates.length === 0) return false;
  const chosen = candidates.find(c => c.managementPaths.some(p => p.intent === 'oob' && p.circuitId === circuitId))
    ?? candidates.find(c => c.managementPaths.every(p => p.intent !== 'oob' || !p.circuitId))
    ?? (deviceId ? candidates[0] : undefined);
  if (!chosen) {
    const lines = candidates.map(c => {
      const line = c.managementPaths.find(p => p.intent === 'oob' && p.circuitId)!.circuitId!;
      return `${m.s.devices.find(d => d.id === c.deviceId)?.name ?? 'a switch'} has ${m.circuitCode.get(line) ?? line}`;
    });
    throw new AppError(`Every switch here with out-of-band management already has its line (${lines.join('; ')}). To replace one, `
      + 'patch the new line to that switch\'s management port in the patch matrix, or save the current line as a DIA first.', 409);
  }
  for (const ctx of m.s.networkContexts) {
    const paths = ctx.managementPaths.map(p => p.intent !== 'oob' ? p
      : ctx.id === chosen.id ? { ...p, circuitId } : p.circuitId === circuitId ? { ...p, circuitId: null } : p);
    if (paths.every((p, i) => p.circuitId === ctx.managementPaths[i]!.circuitId)) continue;
    updateNetworkContext(tx, { contextId: ctx.id, name: ctx.name, routeScope: ctx.routeScope, interfaces: ctx.interfaces, routes: ctx.routes,
      managementPaths: paths, notes: (ctx as Raw).notes ?? null });
  }
  return true;
}

/** Takes the circuit off any switch's management: it's an ordinary DIA again. */
export function unlinkOobLine(store: CanonicalStore, tx: Tx, circuitId: string): void {
  for (const ctx of loadModel(store).s.networkContexts) {
    if (!ctx.managementPaths.some(p => p.intent === 'oob' && p.circuitId === circuitId)) continue;
    updateNetworkContext(tx, { contextId: ctx.id, name: ctx.name, routeScope: ctx.routeScope, interfaces: ctx.interfaces, routes: ctx.routes,
      managementPaths: ctx.managementPaths.map(p => p.intent === 'oob' && p.circuitId === circuitId ? { ...p, circuitId: null } : p), notes: (ctx as Raw).notes ?? null });
  }
}
