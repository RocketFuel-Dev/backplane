import { randomUUID } from 'node:crypto';
import type { CanonicalStore, Tx } from '../canonical/store';
import { profilePortLabel } from '../canonical/hardware-definitions';
import { recordHandoff, updateEndpoint } from '../canonical/circuit-store';
import { createLocalPatch, reassignLocalPatch, setLocalPatchState, setPatchDecommissioned, setPatchInProgress } from '../canonical/local-patch-store';
import { setConnectionDnsServers, setConnectionExtraPrefixes, updateConnectionDetails } from '../canonical/connection-store';
import { createNetworkContext, updateNetworkContext } from '../canonical/network-store';
import { assignInventory as assignAllocation } from '../canonical/allocation-store';
import { AppError } from '../middleware/errorHandlers';
import { circuitId as resolveCircuit, loadModel, type Model } from '../views/model';
import { connectionPath, decommissionedPatches, interfaceName, siteDevice, siteDevices, sitePatches } from '../views/sites';
import { linkOobLine } from './devices';

/**
 * The patch matrix on the model. A row is a circuit delivered at a panel port (the handoff) and patched from
 * there to a switch interface (the local patch). Assigning records both; unassigning cancels a planned patch or
 * removes an installed one, releasing its inventory. "In progress" is a flag on a planned patch.
 */

type Raw = Record<string, any>;
type Patch = Model['s']['localPatches'][number];
const v = (x: unknown) => (x == null || String(x).trim() === '' ? null : String(x).trim());
const REASON = 'Changed in the patch matrix';

function requireCircuitAt(m: Model, code: string) {
  const id = resolveCircuit(m, code);
  if (!id) throw new AppError(`Fiber ${code} does not exist`, 404);
  return id;
}

function panelPortId(m: Model, siteId: string, label: string): string {
  const panels = m.s.panels.filter(p => p.siteId === siteId).map(p => p.id);
  const port = m.s.ports.find(p => panels.includes(p.panelId) && p.label === label);
  if (!port) throw new AppError(`Port "${label}" is not on this site's patch panel`, 400);
  return port.id;
}

/**
 * The device port for an interface name ("Ethernet 5/1" → "Port 5", "Management1" → "Management port"), on the
 * given device at the site, or the site's switch.
 */
function devicePortId(m: Model, siteId: string, name: string, deviceId: string | null = null): string {
  const device = deviceId ? siteDevices(m, siteId).find(d => d.device.id === deviceId)?.device : siteDevice(m, siteId).device;
  if (!device) throw new AppError(deviceId ? 'That device is not at this site' : 'This site has no switch yet; add it on the Devices tab', 400);
  if (device.kind === 'converter') throw new AppError('A converter sits between the panel and a device; choose it under "Via"', 400);
  const ports = m.s.devicePorts.filter(p => p.deviceId === device.id);
  const byInterface = m.s.networkContexts.filter(c => c.deviceId === device.id).flatMap(c => c.interfaces).find(i => i.label === name && i.devicePortId);
  const profileLabel = profilePortLabel(name);
  const port = (byInterface && ports.find(p => p.id === byInterface.devicePortId))
    ?? ports.find(p => p.label === name)
    ?? (profileLabel ? ports.find(p => p.label === profileLabel) : undefined);
  if (!port) throw new AppError(`Interface "${name}" is not on ${device.name}`, 400);
  return port.id;
}

// A patch's panel port, and its device port: the far one (b) when both ends are on devices (converter → device).
const ends = (p: Patch) => ({ panel: [p.a, p.b].find(e => e.kind === 'panelPort')?.portId, device: p.b.kind === 'devicePort' ? p.b.portId : p.a.kind === 'devicePort' ? p.a.portId : undefined });
/** The connection a patch is part of, from the panel to its device (through a converter: two patches). */
const pathAt = (m: Model, p: Patch) => connectionPath(m, p, p.state === 'planned' || p.state === 'installed' ? sitePatches(m, p.siteId) : decommissionedPatches(m, p.siteId));
/** The fiber of the connection a patch is part of. */
const fiberOf = (m: Model, p: Patch) => m.circuitCode.get(m.s.endpoints.find(x => x.id === pathAt(m, p)[0]!.endpointId)?.circuitId ?? '');

/** A converter at the site, and its two ports: the one facing the panel, then the one facing the device. */
function converterAt(m: Model, siteId: string, deviceId: string): [string, string] {
  const entry = siteDevices(m, siteId).find(d => d.device.id === deviceId);
  if (!entry || entry.device.kind !== 'converter') throw new AppError('"Via" is a media converter at this site', 400);
  const ports = m.s.devicePorts.filter(x => x.deviceId === deviceId).sort((a, b) => a.ordinal - b.ordinal);
  return [ports[0]!.id, ports[1]!.id];
}

/** Refuses a converter another connection already runs through, naming it. */
function requireConverterFree(m: Model, siteId: string, deviceId: string, except: ReadonlySet<string>): void {
  const ports = new Set(converterAt(m, siteId, deviceId));
  const other = sitePatches(m, siteId).find(p => !except.has(p.id) && (ports.has(p.a.portId) || ports.has(p.b.portId)));
  if (other) throw new AppError(`${m.s.devices.find(d => d.id === deviceId)!.name} is already used by ${fiberOf(m, other) ?? 'another connection'}`, 409);
}

/** Where a connection runs: panel port, device port, and the converter in between, if any. */
type Route = { panelPort: string; devicePort: string; via: string | null };
function routeOf(m: Model, path: Patch[]): Route {
  const head = path[0]!, terminal = path[path.length - 1]!;
  return { panelPort: ends(head).panel!, devicePort: ends(terminal).device!, via: path.length > 1 ? m.s.devicePorts.find(x => x.id === ends(head).device)!.deviceId : null };
}

/** Plans a connection's patches along a route: one patch, or two through a converter. Returns the device's patch. */
function planRoute(m: Model, tx: Tx, siteId: string, endpointId: string | null, route: Route): string {
  if (!route.via) return createPatch(tx, siteId, endpointId, route.panelPort, route.devicePort);
  const [inPort, outPort] = converterAt(m, siteId, route.via);
  createPatch(tx, siteId, endpointId, route.panelPort, inPort);
  return createLocalPatch(tx, { siteId, endpointId: null, a: { kind: 'devicePort', portId: outPort }, b: { kind: 'devicePort', portId: route.devicePort }, state: 'planned', reason: REASON });
}

/** Copies a patch's connection details (description, cabling, IP details, DNS servers, extra prefixes) to another. */
function copyDetails(store: CanonicalStore, tx: Tx, fromPatchId: string, toPatchId: string): void {
  const details = loadModel(store).s.connectionDetails.find(d => d.patchId === fromPatchId);
  if (!details) return;
  const { patchId: _p, revision: _r, dnsServers, extraPrefixes, ...rest } = details as Raw;
  saveDetails(tx, toPatchId, rest);
  if (dnsServers?.length) setConnectionDnsServers(tx, { patchId: toPatchId, servers: dnsServers });
  if (extraPrefixes?.length) setConnectionExtraPrefixes(tx, { patchId: toPatchId, prefixes: extraPrefixes });
}

/**
 * Lays a connection out again along a new route: its patches end (releasing their inventory) and new ones are planned,
 * with the details and fiber carried over. One that was installed or under way is in progress on the new route.
 */
function rebuild(store: CanonicalStore, tx: Tx, siteId: string, path: Patch[], route: Route, reason: string): string {
  const m = loadModel(store);
  const head = path[0]!, terminal = path[path.length - 1]!;
  const live = path.some(p => p.state === 'installed' || m.inProgress.has(p.id));
  if (head.endpointId && route.panelPort !== ends(head).panel) handoffAt(store, tx, head.endpointId, route.panelPort);
  for (const p of path) endPatch(tx, p, reason);
  const next = planRoute(loadModel(store), tx, siteId, head.endpointId, route);
  copyDetails(store, tx, terminal.id, next);
  const after = loadModel(store);
  const nextPath = pathAt(after, after.s.localPatches.find(x => x.id === next)!);
  // Still through a converter: the panel side keeps its own cabling.
  if (path.length > 1 && nextPath.length > 1) copyDetails(store, tx, head.id, nextPath[0]!.id);
  if (live) for (const p of nextPath) setPatchInProgress(tx, { patchId: p.id, inProgress: true });
  return next;
}

/** Refuses a panel port or switch interface that another connection at the site already uses, naming it. */
function requireFree(m: Model, siteId: string, panelPort: string, devicePort: string, except: string | ReadonlySet<string> | null): void {
  for (const p of sitePatches(m, siteId)) {
    if (typeof except === 'string' ? p.id === except : except?.has(p.id)) continue;
    const e = ends(p);
    const fiber = fiberOf(m, p) ?? 'another connection';
    if (e.panel === panelPort) throw new AppError(`Port ${m.s.ports.find(x => x.id === panelPort)?.label} is already used by ${fiber}`, 409);
    if (e.device === devicePort) throw new AppError(`Interface ${interfaceName(m, devicePort)} is already used by ${fiber}`, 409);
  }
}

/** Refuses a panel port where another fiber is delivered (its handoff), naming that fiber. */
function requireNotDelivered(m: Model, panelPort: string, circuitId: string | undefined): void {
  const other = m.s.handoffs.map(h => ({ h, circuit: m.s.endpoints.find(e => e.id === h.endpointId)?.circuitId }))
    .find(({ h, circuit }) => h.portIds.includes(panelPort) && circuit !== circuitId);
  if (other) {
    const label = m.s.ports.find(x => x.id === panelPort)?.label;
    // The words of the patch matrix's disconnect dialog, whose option releases the port.
    throw new AppError(`${label} is where ${m.circuitCode.get(other.circuit ?? '') ?? 'another fiber'} is delivered. To free it, disconnect that fiber with "Also remove fiber connection from this site" ticked`, 409);
  }
}

/** The patch where the fiber arrives at the panel (the start of its connection). */
function activePatchForCircuit(m: Model, siteId: string, circuitId: string): Patch | undefined {
  return sitePatches(m, siteId).find(p => ends(p).panel && m.s.endpoints.find(e => e.id === p.endpointId)?.circuitId === circuitId);
}

/** A patch ending on the interface, on the given device if one is named. */
const onInterface = (m: Model, iface: string, deviceId: string | null = null) => (p: Patch) =>
  interfaceName(m, ends(p).device) === iface && (!deviceId || m.s.devicePorts.find(x => x.id === ends(p).device)?.deviceId === deviceId);

/** The connection on an interface. Without a device, a name used on two devices is refused rather than guessed. */
export function activePatchForInterface(m: Model, siteId: string, iface: string, deviceId: string | null = null): Patch {
  const matches = sitePatches(m, siteId).filter(onInterface(m, iface, deviceId));
  if (matches.length > 1) throw new AppError(`Several devices have a connection on ${iface}; say which device`, 409);
  const patch = matches[0];
  if (patch) return patch;
  if (decommissionedPatches(m, siteId).some(onInterface(m, iface))) {
    throw new AppError(`The connection on ${iface} is decommissioned; set it back to planned or installed to change it`, 409);
  }
  throw new AppError(`Connection with interface ${iface} not found`, 404);
}

/** The patch at the device end of the fiber's connection (its IP settings and details are there). */
export function patchForCircuit(m: Model, siteId: string, circuitCode: string): Patch {
  const circuitId = requireCircuitAt(m, circuitCode);
  const patch = activePatchForCircuit(m, siteId, circuitId);
  if (!patch) throw new AppError(`Fiber ${circuitCode} is not assigned in this site's patch matrix`, 404);
  return pathAt(m, patch).at(-1)!;
}

/** Our side of the fiber at this site, moving a side that's at no site here if needed. */
function endpointAt(store: CanonicalStore, tx: Tx, circuitId: string, siteId: string) {
  const owned = loadModel(store).s.endpoints.filter(e => e.circuitId === circuitId && e.ownership === 'owned');
  const here = owned.find(e => e.siteId === siteId);
  if (here) return here;
  const free = owned.find(e => !e.siteId);
  if (!free) throw new AppError('This fiber has no side at this site; set its sites in the fiber form first', 400);
  updateEndpoint(tx, { endpointId: free.id, siteId });
  return free;
}

/** Moves the fiber's delivery (handoff) to the panel port if it's elsewhere. */
function handoffAt(store: CanonicalStore, tx: Tx, endpointId: string, portId: string): void {
  const current = loadModel(store).s.handoffs.find(h => h.endpointId === endpointId);
  if (current && current.portIds.length === 1 && current.portIds[0] === portId) return;
  recordHandoff(tx, { endpointId, portIds: [portId] });
}

function saveDetails(tx: Tx, patchId: string, details: Raw): void {
  const clean = Object.fromEntries(Object.entries(details).filter(([, x]) => x !== undefined));
  if (Object.keys(clean).length) updateConnectionDetails(tx, { patchId, details: clean });
}

function createPatch(tx: Tx, siteId: string, endpointId: string | null, panelPort: string, devicePort: string): string {
  return createLocalPatch(tx, { siteId, endpointId, a: { kind: 'panelPort', portId: panelPort }, b: { kind: 'devicePort', portId: devicePort }, state: 'planned', reason: REASON });
}

/** Plans a new patch on the same ports and fiber as an ended one, keeping its connection details. */
function replan(store: CanonicalStore, tx: Tx, siteId: string, ended: Patch): string {
  const next = createLocalPatch(tx, { siteId, endpointId: ended.endpointId, a: { kind: ended.a.kind, portId: ended.a.portId }, b: { kind: ended.b.kind, portId: ended.b.portId }, state: 'planned', reason: REASON });
  copyDetails(store, tx, ended.id, next);
  return next;
}

/** Ends a patch: an installed one is removed, a planned one cancelled. Its inventory is released. */
function endPatch(tx: Tx, patch: Patch, reason: string): void {
  setLocalPatchState(tx, { patchId: patch.id, state: patch.state === 'installed' ? 'removed' : 'cancelled', reason });
}

/** Assigns a fiber to a panel port and switch interface at the site, moving its existing connection there. */
/** The DNS servers a newly assigned DIA starts with. */
const DEFAULT_DIA_DNS = [{ ip: '8.8.8.8', hostname: 'dns.google' }, { ip: '1.1.1.1', hostname: 'cloudflare-dns.com' }];

export function assignPort(store: CanonicalStore, siteId: string, body: Raw): string {
  const label = v(typeof body.patchPanelPort === 'number' ? `Port ${body.patchPanelPort}` : body.patchPanelPort);
  const iface = v(body.switchInterface);
  const change = { type: 'assignPort', payload: { siteId, fiber: String(body.fiberId ?? ''), panelPort: label, switchInterface: iface } };
  return store.write(change, tx => {
    const m = loadModel(store);
    const circuitId = requireCircuitAt(m, String(body.fiberId ?? ''));
    if (!label || !iface) throw new AppError('Choose a panel port and a switch interface', 400);
    const panelPort = panelPortId(m, siteId, label);
    const devicePort = devicePortId(m, siteId, iface, v(body.deviceId));
    const via = v(body.viaDeviceId);
    const current = activePatchForCircuit(m, siteId, circuitId);
    const except = new Set(current ? pathAt(m, current).map(p => p.id) : []);
    requireFree(m, siteId, panelPort, devicePort, except);
    if (via) requireConverterFree(m, siteId, via, except);
    requireNotDelivered(m, panelPort, circuitId);
    const endpoint = endpointAt(store, tx, circuitId, siteId);
    handoffAt(store, tx, endpoint.id, panelPort);
    const existing = activePatchForCircuit(loadModel(store), siteId, circuitId);
    const existingPath = existing ? pathAt(loadModel(store), existing) : [];
    let patchId: string;
    if (!existing) patchId = planRoute(loadModel(store), tx, siteId, endpoint.id, { panelPort, devicePort, via });
    else if (existingPath.length > 1 || via) {
      // Through a converter (now or before): the same route stays, another is laid out again.
      const before = routeOf(loadModel(store), existingPath);
      patchId = before.panelPort === panelPort && before.devicePort === devicePort && before.via === via
        ? existingPath.at(-1)!.id : rebuild(store, tx, siteId, existingPath, { panelPort, devicePort, via }, 'Assigned again in the patch matrix');
    } else {
      patchId = existing.id;
      const before = ends(existing);
      if (before.panel !== panelPort || before.device !== devicePort) {
        reassignLocalPatch(tx, { patchId, endpointId: endpoint.id, a: { kind: 'panelPort', portId: panelPort }, b: { kind: 'devicePort', portId: devicePort }, reason: REASON });
      }
    }
    const circuit = m.s.circuits.find(c => c.id === circuitId)!;
    const cd = m.s.circuitDetails.find(d => d.circuitId === circuitId);
    const type = String(body.connectionType ?? circuit.type);
    saveDetails(tx, patchId, {
      connectorType: v(body.connectorType ?? body.connector) ?? 'QSFP-100G-LR4',
      cableType: v(body.cableType) ?? 'LC/LC',
      description: v(body.description) ?? `${type.toUpperCase()} connection - ${circuit.name}`,
      mediaType: 'Single-Mode Fiber',
      ...(circuit.type === 'dia' ? { provider: cd?.provider ?? undefined, providerCircuitId: cd?.reference ?? undefined } : {}),
      // A new DIA starts with access control on. Its address and gateway stay empty (the legacy app wrote "TBD").
      ...(circuit.type === 'dia' && !existing ? { accessControl: 'yes' } : {}),
    });
    if (circuit.type === 'dia' && !existing) setConnectionDnsServers(tx, { patchId, servers: DEFAULT_DIA_DNS });
    // A DIA on a switch's management port is that switch's out-of-band line (when it's managed out-of-band).
    const port = m.s.devicePorts.find(p => p.id === devicePort);
    if (circuit.type === 'dia' && port?.label === 'Management port') linkOobLine(store, tx, circuitId, siteId, port.deviceId);
    return patchId;
  });
}

/**
 * Takes a fiber off the patch matrix: its connection ends (or, if decommissioned, leaves the matrix). With
 * `removeReference` the fiber also leaves the site, unless its delivery at the panel is recorded.
 */
export function unassignPort(store: CanonicalStore, siteId: string, circuitCode: string, removeReference: boolean): string {
  return store.write({ type: 'unassignPort', payload: { siteId, fiber: circuitCode, removeReference } }, tx => {
    const m = loadModel(store);
    const circuitId = requireCircuitAt(m, circuitCode);
    const patch = activePatchForCircuit(m, siteId, circuitId);
    const decommissioned = decommissionedPatches(m, siteId).find(p => m.s.endpoints.find(e => e.id === p.endpointId)?.circuitId === circuitId);
    // Every segment of the connection (through a converter, both).
    if (patch) for (const p of pathAt(m, patch)) endPatch(tx, p, 'Unassigned in the patch matrix');
    // A decommissioned row has already ended; unassigning just takes it off the matrix.
    else if (decommissioned) for (const p of pathAt(m, decommissioned)) setPatchDecommissioned(tx, { patchId: p.id, decommissioned: false, reason: 'Unassigned in the patch matrix' });
    else throw new AppError(`No connection found for fiber ${circuitCode}`, 404);
    if (!removeReference) return 'Patch matrix connection removed (fiber still connected to site)';
    const after = loadModel(store);
    const endpoint = after.s.endpoints.find(e => e.circuitId === circuitId && e.ownership === 'owned' && e.siteId === siteId);
    if (endpoint && !after.s.handoffs.some(h => h.endpointId === endpoint.id)) {
      updateEndpoint(tx, { endpointId: endpoint.id, siteId: null });
      return 'Fiber completely disconnected from site';
    }
    return 'Patch matrix connection removed; the fiber stays connected to the site because its delivery at the panel is recorded';
  });
}

/**
 * Moves a connection to another panel port or switch interface, and saves its cabling details. An installed connection
 * whose ports, connector, cable or media type change is no longer as installed: it goes back to In progress, keeping
 * its inventory except what no longer fits (the cable after a cable or media type change, the optics after a
 * connector type change), until it's set Installed again. "Via" (`viaDeviceId`: a converter, or '' for none) routes it
 * through a media converter; a connection through one, or one whose converter changes, is laid out again (rebuild).
 */
export function editConnection(store: CanonicalStore, siteId: string, iface: string, body: Raw): string {
  const details = {
    connectorType: body.connectorType !== undefined ? v(body.connectorType) : undefined,
    cableType: body.cableType !== undefined ? v(body.cableType) : undefined,
    description: body.description !== undefined ? v(body.description) : undefined,
    mediaType: body.mediaType !== undefined ? v(body.mediaType) : undefined,
  };
  const change = { type: 'editConnection', payload: { siteId, switchInterface: iface, panelPort: v(body.patchPanelPort), newSwitchInterface: v(body.newSwitchInterface), via: body.viaDeviceId, details, panel: { connectorType: body.panelConnectorType, cableType: body.panelCableType } } };
  return store.write(change, tx => {
    const m = loadModel(store);
    const patch = activePatchForInterface(m, siteId, iface, v(body.deviceId));
    const path = pathAt(m, patch);
    const via = body.viaDeviceId === undefined ? routeOf(m, path).via : v(body.viaDeviceId);
    // The panel side of a path through a converter has its own connector and cable.
    const panelDetails = {
      connectorType: body.panelConnectorType !== undefined ? v(body.panelConnectorType) : undefined,
      cableType: body.panelCableType !== undefined ? v(body.panelCableType) : undefined,
    };
    if (path.length > 1 || via) return editPath(store, tx, siteId, path, body, details, panelDetails, via);
    const before = ends(patch);
    const panelPort = v(body.patchPanelPort) ? panelPortId(m, siteId, v(body.patchPanelPort)!) : before.panel!;
    // Another interface, on the same device unless another is named.
    const sameDevice = m.s.devicePorts.find(x => x.id === before.device)?.deviceId ?? null;
    const devicePort = v(body.newSwitchInterface) ? devicePortId(m, siteId, v(body.newSwitchInterface)!, v(body.newDeviceId) ?? sameDevice) : before.device!;
    requireFree(m, siteId, panelPort, devicePort, patch.id);
    if (panelPort !== before.panel) requireNotDelivered(m, panelPort, m.s.endpoints.find(e => e.id === patch.endpointId)?.circuitId);
    const moved = panelPort !== before.panel || devicePort !== before.device;
    const current = m.s.connectionDetails.find(d => d.patchId === patch.id) as Raw | undefined;
    // A recorded value replaced by another; filling in one never recorded describes what's there.
    const changed = (key: 'connectorType' | 'cableType' | 'mediaType') => details[key] !== undefined && current?.[key] != null && details[key] !== current[key];
    if (moved) {
      if (patch.endpointId && panelPort !== before.panel) handoffAt(store, tx, patch.endpointId, panelPort);
      reassignLocalPatch(tx, { patchId: patch.id, endpointId: patch.endpointId, a: { kind: 'panelPort', portId: panelPort }, b: { kind: 'devicePort', portId: devicePort }, reason: REASON });
    }
    saveDetails(tx, patch.id, details);
    if (patch.state !== 'installed' || !(moved || changed('connectorType') || changed('cableType') || changed('mediaType'))) return patch.id;
    return reopen(store, tx, siteId, patch.id, { cable: changed('cableType') || changed('mediaType'), optics: changed('connectorType') });
  });
}

/** What a change replaced on a patch: its cable (cable or media type), its optics (connector type). */
type Replaced = { cable: boolean; optics: boolean };
const replacedOn = (current: Raw | undefined, details: Raw): Replaced => {
  const changed = (key: string) => details[key] !== undefined && current?.[key] != null && details[key] !== current[key];
  return { cable: changed('cableType') || changed('mediaType'), optics: changed('connectorType') };
};

/**
 * Puts a patch in progress after a change. An installed one is ended and planned again on the same ports, with its
 * details and the inventory that still fits (not the cable or optics the change replaced). Returns the live patch.
 */
function reopen(store: CanonicalStore, tx: Tx, siteId: string, patchId: string, replaced: Replaced): string {
  const m = loadModel(store);
  const patch = m.s.localPatches.find(p => p.id === patchId)!;
  if (patch.state !== 'installed') { setPatchInProgress(tx, { patchId, inProgress: true }); return patchId; }
  const keep = m.s.allocations.filter(a => a.target.kind === 'localPatch' && a.target.id === patchId && a.state !== 'released')
    .filter(a => a.resource.kind === 'bulkStock' ? !replaced.cable : !replaced.optics);
  endPatch(tx, patch, 'Changed after installation (patch matrix)');
  const next = replan(store, tx, siteId, loadModel(store).s.localPatches.find(p => p.id === patchId)!);
  setPatchInProgress(tx, { patchId: next, inProgress: true });
  for (const a of keep) {
    assignAllocation(tx, { patchId: next, reason: 'Kept after the connection changed (patch matrix)',
      resource: a.resource.kind === 'asset' ? a.resource : { kind: 'bulkStock', stockId: a.resource.stockId, locationId: a.locationId, quantity: a.quantity } });
  }
  return next;
}

/**
 * Edits a connection through a converter (or one getting one). The same route keeps its patches, and a replaced
 * connector, cable or media type on an installed path sets it in progress, keeping the inventory that still fits on
 * each side. Another route (ports or converter) is laid out again (rebuild), releasing the inventory.
 */
function editPath(store: CanonicalStore, tx: Tx, siteId: string, path: Patch[], body: Raw, details: Raw, panelDetails: Raw, via: string | null): string {
  const m = loadModel(store);
  const before = routeOf(m, path);
  const terminal = path.at(-1)!;
  const sameDevice = m.s.devicePorts.find(x => x.id === before.devicePort)?.deviceId ?? null;
  const route: Route = {
    panelPort: v(body.patchPanelPort) ? panelPortId(m, siteId, v(body.patchPanelPort)!) : before.panelPort,
    devicePort: v(body.newSwitchInterface) ? devicePortId(m, siteId, v(body.newSwitchInterface)!, v(body.newDeviceId) ?? sameDevice) : before.devicePort,
    via,
  };
  const except = new Set(path.map(p => p.id));
  requireFree(m, siteId, route.panelPort, route.devicePort, except);
  if (via) requireConverterFree(m, siteId, via, except);
  const head = path[0]!;
  if (route.panelPort !== before.panelPort) requireNotDelivered(m, route.panelPort, m.s.endpoints.find(e => e.id === head.endpointId)?.circuitId);
  const moved = route.panelPort !== before.panelPort || route.devicePort !== before.devicePort || route.via !== before.via;
  if (moved) {
    // Changed after installation, or laid out differently: in progress again on the new route (item 24).
    const next = rebuild(store, tx, siteId, path, route, 'Changed in the patch matrix');
    saveDetails(tx, next, details);
    const after = loadModel(store);
    const nextPath = pathAt(after, after.s.localPatches.find(x => x.id === next)!);
    if (nextPath.length > 1) saveDetails(tx, nextPath[0]!.id, panelDetails);
    return next;
  }
  const detailsOf = (id: string) => m.s.connectionDetails.find(d => d.patchId === id) as Raw | undefined;
  const replaced = new Map(path.map(p => [p.id, replacedOn(detailsOf(p.id), p.id === head.id ? panelDetails : p.id === terminal.id ? details : {})]));
  saveDetails(tx, terminal.id, details);
  saveDetails(tx, head.id, panelDetails);
  if (!path.some(p => p.state === 'installed') || ![...replaced.values()].some(r => r.cable || r.optics)) return terminal.id;
  // The whole path goes back to In progress; each side releases only what its change replaced.
  return path.map(p => reopen(store, tx, siteId, p.id, replaced.get(p.id)!)).at(-1)!;
}

/** The patch statuses: planned, in-progress, installed, decommissioned. */
export function setConnectionStatus(store: CanonicalStore, siteId: string, iface: string, status: string, deviceId: string | null = null): void {
  if (!['planned', 'in-progress', 'installed', 'decommissioned'].includes(status)) {
    throw new AppError('Invalid status. Must be one of: planned, installed, in-progress, decommissioned', 400);
  }
  store.write({ type: 'setConnectionStatus', payload: { siteId, switchInterface: iface, status } }, tx => {
    let m = loadModel(store);
    const matches = sitePatches(m, siteId).filter(onInterface(m, iface, deviceId));
    if (matches.length > 1) throw new AppError(`Several devices have a connection on ${iface}; say which device`, 409);
    const current = matches[0];
    // The whole connection changes status: through a converter, every segment.
    let path: Patch[];
    if (current) path = pathAt(m, current);
    else {
      const ended = decommissionedPatches(m, siteId).find(onInterface(m, iface, deviceId));
      if (!ended) throw new AppError(`Connection with interface ${iface} not found`, 404);
      if (status === 'decommissioned') return;
      // Set back from decommissioned: planned again on the same ports, keeping its details, then as asked below.
      // The fiber is delivered at that port again, so it must still be at this site and the port free of others.
      const endedPath = pathAt(m, ended);
      const head = endedPath[0]!;
      const endpoint = m.s.endpoints.find(e => e.id === head.endpointId);
      if (head.endpointId && endpoint?.siteId !== siteId) throw new AppError('This fiber is no longer at this site; assign it again from its fiber page or the patch matrix', 409);
      requireNotDelivered(m, ends(head).panel!, endpoint?.circuitId);
      if (endpoint) handoffAt(store, tx, endpoint.id, ends(head).panel!);
      const replanned = endedPath.map(p => replan(store, tx, siteId, p));
      m = loadModel(store);
      path = replanned.map(id => m.s.localPatches.find(p => p.id === id)!);
    }

    for (const patch of path) {
      if (status === 'decommissioned') { setPatchDecommissioned(tx, { patchId: patch.id, decommissioned: true, reason: 'Decommissioned in the patch matrix' }); continue; }
      if (status === 'installed') {
        if (patch.state === 'installed') continue;
        setPatchInProgress(tx, { patchId: patch.id, inProgress: false });
        setLocalPatchState(tx, { patchId: patch.id, state: 'installed', reason: 'Installed (patch matrix)' });
        continue;
      }
      // Planned or in progress.
      if (patch.state === 'planned') { setPatchInProgress(tx, { patchId: patch.id, inProgress: status === 'in-progress' }); continue; }
      // An installed patch can't go back to planned: it's removed (its inventory released) and
      // planned again on the same ports, keeping its details.
      endPatch(tx, patch, `Set back to ${status} in the patch matrix`);
      const next = replan(store, tx, siteId, patch);
      if (status === 'in-progress') setPatchInProgress(tx, { patchId: next, inProgress: true });
    }
  });
}

const newChild = () => `net-child:${randomUUID()}`;
const CIDR = /^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/;
const IP = /^(\d{1,3}\.){3}\d{1,3}$/;

/**
 * A connection's IP settings (ip_config): the switch interface's address and default route in the
 * switch's default network setup, and the provider details, DNS servers and extra prefixes on the connection.
 */
export function setIpConfig(store: CanonicalStore, siteId: string, patchId: string, ip: Raw): void {
  const address = v(ip.ip_address);
  const gateway = v(ip.gateway);
  if (address && !CIDR.test(address)) throw new AppError('The IP address needs a prefix length, e.g. 192.0.2.10/31', 400);
  if (gateway && !IP.test(gateway)) throw new AppError('The gateway is an IPv4 address, e.g. 192.0.2.9', 400);
  const sent = (k: string) => ip[k] !== undefined;
  const details = {
    remoteAddress: sent('remote_ip') ? v(ip.remote_ip) : undefined,
    circuitName: sent('circuit_name') ? v(ip.circuit_name) : undefined,
    provider: sent('provider') ? v(ip.provider) : undefined,
    providerCircuitId: sent('circuit_id') ? v(ip.circuit_id) : undefined,
    accessControl: ip.access_control === undefined ? undefined : ip.access_control ? 'yes' : 'no',
  };
  const servers = Array.isArray(ip.dns_servers) ? ip.dns_servers.map((d: Raw) => ({ ip: String(d.ip ?? '').trim(), hostname: v(d.hostname) })) : undefined;
  const prefixes = Array.isArray(ip.extra_prefixes)
    ? ip.extra_prefixes.map((x: Raw) => ({ prefix: String(x.prefix ?? '').trim(), nextHop: String(x.next_hop ?? '').trim(), description: v(x.description), vlan: x.vlan == null || x.vlan === '' ? null : Number(x.vlan) }))
    : undefined;
  const change = { type: 'setIpConfig', payload: { siteId, patchId, address: sent('ip_address') ? address : undefined, gateway: sent('gateway') ? gateway : undefined, details, servers, prefixes } };
  store.write(change, tx => {
    const m = loadModel(store);
    const patch = m.s.localPatches.find(p => p.id === patchId)!;
    const devicePort = ends(patch).device!;
    const deviceId = m.s.devicePorts.find(p => p.id === devicePort)!.deviceId;
    if (sent('ip_address') || sent('gateway')) {
      const contexts = m.s.networkContexts.filter(c => c.deviceId === deviceId);
      const ctx = contexts.find(c => c.interfaces.some(i => i.devicePortId === devicePort)) ?? contexts.find(c => c.routeScope.kind === 'default');
      const iface = ctx?.interfaces.find(i => i.devicePortId === devicePort);
      const ifaceId = iface?.id ?? newChild();
      const interfaces = (ctx?.interfaces ?? []).filter(i => i.id !== ifaceId);
      interfaces.push({ id: ifaceId, label: iface?.label ?? interfaceName(m, devicePort), kind: 'physical', devicePortId: devicePort,
        addresses: sent('ip_address') ? (address ? [{ family: 'ipv4', cidr: address }] : []) : iface?.addresses ?? [] });
      const prior = ctx?.routes.find(r => r.egressInterfaceId === ifaceId && r.destination === '0.0.0.0/0');
      let routes = (ctx?.routes ?? []).filter(r => r !== prior);
      if (!sent('gateway') && prior) routes.push(prior);
      else if (gateway) {
        const other = routes.find(r => r.destination === '0.0.0.0/0');
        if (other) throw new AppError(`This switch already has its default route via ${ctx!.interfaces.find(i => i.id === other.egressInterfaceId)?.label ?? 'another interface'}`, 409);
        routes = [...routes, { id: prior?.id ?? newChild(), family: 'ipv4', destination: '0.0.0.0/0', nextHop: gateway, egressInterfaceId: ifaceId }];
      }
      const facts = {
        name: ctx?.name ?? 'Default', routeScope: ctx?.routeScope ?? { kind: 'default', vrfName: null }, interfaces, routes,
        managementPaths: ctx?.managementPaths ?? [], notes: (ctx as Raw | undefined)?.notes ?? null,
      };
      if (ctx) updateNetworkContext(tx, { contextId: ctx.id, ...facts });
      else createNetworkContext(tx, { deviceId, ...facts });
    }
    saveDetails(tx, patchId, details);
    if (servers) setConnectionDnsServers(tx, { patchId, servers });
    if (prefixes) setConnectionExtraPrefixes(tx, { patchId, prefixes });
  });
}

/** The out-of-band line's provider details and DNS servers, on its connection (part of saving the OOB settings). */
export function saveOobLineDetails(tx: Tx, patchId: string, body: Raw): void {
  const text = (x: unknown) => (x == null || String(x).trim() === '' ? undefined : String(x).trim());
  saveDetails(tx, patchId, {
    provider: text(body.provider),
    providerCircuitId: text(body.circuit_id),
    accessControl: body.access_control === undefined ? undefined : body.access_control ? 'yes' : 'no',
  });
  if (Array.isArray(body.dns_servers)) setConnectionDnsServers(tx, { patchId, servers: body.dns_servers.map((d: Raw) => ({ ip: String(d.ip ?? ''), hostname: d.hostname ? String(d.hostname) : null })) });
}
