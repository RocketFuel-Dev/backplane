import type {
  Connection, ConnectionDiagnostic, ConnectionDiagnosticReason, ConnectionIp, ConnectionProjection,
  ConnectionSegment, TopologyPatchEnd,
} from '../../../shared/outputView';
import type { CanonicalStore } from './store';
import { profileInterfaceName } from './hardware-definitions';

type Snapshot = ReturnType<CanonicalStore['snapshot']>;

function requireRecord<T>(record: T | undefined, description: string): T {
  if (record === undefined) throw new Error(`Canonical topology is inconsistent: ${description}`);
  return record;
}

function outputEnd(snapshot: Snapshot, end: { kind: 'panelPort' | 'devicePort'; portId: string }): TopologyPatchEnd {
  if (end.kind === 'panelPort') {
    const port = requireRecord(snapshot.ports.find(candidate => candidate.id === end.portId), `patch references missing panel port ${end.portId}`);
    const panel = requireRecord(snapshot.panels.find(candidate => candidate.id === port.panelId), `panel port ${port.id} references missing panel ${port.panelId}`);
    return { kind: 'panelPort', panel: { id: panel.id, name: panel.name }, port: { id: port.id, label: port.label } };
  }
  const port = requireRecord(snapshot.devicePorts.find(candidate => candidate.id === end.portId), `patch references missing device port ${end.portId}`);
  const device = requireRecord(snapshot.devices.find(candidate => candidate.id === port.deviceId), `device port ${port.id} references missing device ${port.deviceId}`);
  return { kind: 'devicePort', device: { id: device.id, name: device.name }, port: { id: port.id, label: port.label } };
}

type Patch = Snapshot['localPatches'][number];
type Details = Snapshot['connectionDetails'][number];
type ProjectionOptions = {
  /** The patch status ("in-progress" is a planned patch with the in-progress flag) and connection type. */
  statuses?: ReadonlyMap<string, string>;
  connectionTypes?: ReadonlyMap<string, string | null>;
};

const compare = (left: string, right: string) => left.localeCompare(right);
const nonempty = (value: unknown) => value !== null && value !== undefined && value !== '';
const detailKeys = ['description', 'remoteAddress', 'circuitName', 'provider', 'providerCircuitId', 'accessControl'] as const;

function configDetailsConflict(candidate: Details, terminal: Details): boolean {
  return detailKeys.some(key => nonempty(candidate[key]) && candidate[key] !== terminal[key])
    || (candidate.dnsServers.length > 0 && JSON.stringify(candidate.dnsServers) !== JSON.stringify(terminal.dnsServers))
    || (candidate.extraPrefixes.length > 0 && JSON.stringify(candidate.extraPrefixes) !== JSON.stringify(terminal.extraPrefixes));
}

function endKey(end: Patch['a']): string { return `${end.kind}:${end.portId}`; }

function legacyConnectionType(options: ProjectionOptions, patchId: string): Connection['connectionType'] {
  const value = options.connectionTypes?.get(patchId) ?? null;
  return value === 'wave' || value === 'dia' || value === 'dzx' || value === 'management_oob' ? value : null;
}

function endpointCircuit(snapshot: Snapshot, patch: Patch): string | null {
  if (patch.endpointId === null) return null;
  return requireRecord(snapshot.endpoints.find(endpoint => endpoint.id === patch.endpointId), `patch ${patch.id} references missing endpoint ${patch.endpointId}`).circuitId;
}

function assignedItems(snapshot: Snapshot, patchId: string): ConnectionSegment['assignedItems'] {
  return snapshot.allocations
    .filter(allocation => allocation.target.kind === 'localPatch' && allocation.target.id === patchId && allocation.state !== 'released')
    .map(allocation => {
      if (allocation.resource.kind === 'asset') {
        const asset = requireRecord(snapshot.assets.find(candidate => candidate.id === allocation.resource.assetId), `allocation references missing asset ${allocation.resource.assetId}`);
        const model = asset.partModelId === null ? null : requireRecord(snapshot.partModels.find(candidate => candidate.id === asset.partModelId), `asset references missing part model ${asset.partModelId}`).model;
        return { kind: 'asset' as const, model, serial: asset.serial, quantity: 1 };
      }
      const stock = requireRecord(snapshot.bulkStocks.find(candidate => candidate.id === allocation.resource.stockId), `allocation references missing stock ${allocation.resource.stockId}`);
      const model = requireRecord(snapshot.partModels.find(candidate => candidate.id === stock.partModelId), `stock references missing part model ${stock.partModelId}`).model;
      return { kind: 'bulkStock' as const, model, serial: null, quantity: allocation.quantity };
    })
    .sort((left, right) => left.kind.localeCompare(right.kind) || (left.model ?? '').localeCompare(right.model ?? '') || (left.serial ?? '').localeCompare(right.serial ?? ''));
}

function segment(snapshot: Snapshot, patch: Patch, details: Details, options: ProjectionOptions): ConnectionSegment {
  const nominal = details.latencyNominalMs === null ? null : Number(details.latencyNominalMs);
  const tolerance = details.latencyToleranceMs === null ? null : Number(details.latencyToleranceMs);
  return {
    patchId: patch.id,
    state: patch.state as 'planned' | 'installed',
    inProgress: patch.inProgress,
    legacyStatus: options.statuses?.get(patch.id) ?? null,
    a: outputEnd(snapshot, patch.a), b: outputEnd(snapshot, patch.b),
    connectorType: details.connectorType, cableType: details.cableType, mediaType: details.mediaType,
    latency: nominal === null && tolerance === null ? null : { nominalMs: nominal, toleranceMs: tolerance },
    assignedItems: assignedItems(snapshot, patch.id),
  };
}

function componentKey(snapshot: Snapshot, patch: Patch): string[] {
  const keys = [endKey(patch.a), endKey(patch.b)];
  for (const end of [patch.a, patch.b]) {
    if (end.kind !== 'devicePort') continue;
    const port = snapshot.devicePorts.find(candidate => candidate.id === end.portId);
    const device = port && snapshot.devices.find(candidate => candidate.id === port.deviceId);
    if (device?.kind === 'converter') keys.push(`converter:${device.id}`);
  }
  return keys;
}

/** Projects active local patches into deterministic, complete paths or explicit diagnostic candidates. */
export function projectSiteOutputPaths(snapshot: Snapshot, siteId: string, options: ProjectionOptions = {}): ConnectionProjection {
  const active = snapshot.localPatches.filter(patch => patch.siteId === siteId && (patch.state === 'planned' || patch.state === 'installed'));
  const remaining = new Set(active.map(patch => patch.id));
  const components: Patch[][] = [];
  while (remaining.size) {
    const first = [...remaining].sort(compare)[0]!;
    const ids = new Set([first]);
    const keys = new Set<string>();
    let changed = true;
    while (changed) {
      changed = false;
      for (const patch of active) {
        if (ids.has(patch.id)) componentKey(snapshot, patch).forEach(key => keys.add(key));
      }
      for (const patch of active) {
        if (!ids.has(patch.id) && componentKey(snapshot, patch).some(key => keys.has(key))) { ids.add(patch.id); changed = true; }
      }
    }
    ids.forEach(id => remaining.delete(id));
    components.push(active.filter(patch => ids.has(patch.id)).sort((a, b) => compare(a.id, b.id)));
  }

  const connections: Connection[] = [];
  const diagnostics: ConnectionDiagnostic[] = [];
  for (const patches of components) {
    const patchById = new Map(patches.map(patch => [patch.id, patch]));
    const detailsById = new Map(snapshot.connectionDetails.filter(item => patchById.has(item.patchId)).map(item => [item.patchId, item]));
    const allSegments = patches.map(patch => segment(snapshot, patch, requireRecord(detailsById.get(patch.id), `missing details projection for patch ${patch.id}`), options));
    const panelEnds = patches.flatMap(patch => [patch.a, patch.b].filter(end => end.kind === 'panelPort').map(end => ({ patch, end })));
    const panels = panelEnds.map(({ patch, end }) => {
      const projected = outputEnd(snapshot, end);
      if (projected.kind !== 'panelPort') throw new Error('unreachable');
      return { patchId: patch.id, id: projected.panel.id, name: projected.panel.name, port: projected.port, circuitId: endpointCircuit(snapshot, patch) };
    }).sort((left, right) => compare(left.port.id, right.port.id) || compare(left.patchId, right.patchId));
    const panelInfo = panels.length === 1 ? panels[0]! : null;
    const patchIds = patches.map(patch => patch.id).sort(compare);
    const panelPortIds = panelEnds.map(({ end }) => end.portId).sort(compare);
    const id = panelInfo === null ? `panels:${panelPortIds.join(':')}:patches:${patchIds.join(':')}` : `${panelInfo.port.id}:${patchIds.join(':')}`;
    const reasons = new Set<ConnectionDiagnosticReason>();
    if (panelEnds.length === 0) reasons.add('orphan');
    if (panelEnds.length > 1) reasons.add('duplicate');
    const panelCircuit = panelInfo?.circuitId ?? null;
    const annotated = patches.map(patch => endpointCircuit(snapshot, patch)).filter(nonempty);
    if (new Set(annotated).size > 1) reasons.add('conflicting-circuit');
    // The fiber's type, from whichever patch carries it (through a converter, the panel's; they can't conflict).
    const connectionTypes = patches.map(patch => legacyConnectionType(options, patch.id)).filter(nonempty);
    if (new Set(connectionTypes).size > 1) reasons.add('conflicting-connection-type');
    const incidence = new Map<string, number>();
    patches.flatMap(patch => [patch.a, patch.b]).forEach(end => incidence.set(endKey(end), (incidence.get(endKey(end)) ?? 0) + 1));
    if ([...incidence.values()].some(count => count > 1)) reasons.add('branched');
    const pairKeys = patches.map(patch => [endKey(patch.a), endKey(patch.b)].sort(compare).join('|'));
    if (new Set(pairKeys).size !== pairKeys.length) reasons.add('duplicate');

    let ordered: Patch[] = [];
    let terminal: Extract<TopologyPatchEnd, { kind: 'devicePort' }> | null = null;
    if (panelEnds.length === 1 && !reasons.has('branched')) {
      let current = panelEnds[0]!.end;
      const used = new Set<string>();
      while (true) {
        const next = patches.filter(patch => !used.has(patch.id) && [patch.a, patch.b].some(end => endKey(end) === endKey(current)));
        if (next.length !== 1) { reasons.add('disconnected'); break; }
        const patch = next[0]!; used.add(patch.id); ordered.push(patch);
        const other = endKey(patch.a) === endKey(current) ? patch.b : patch.a;
        if (other.kind !== 'devicePort') { reasons.add('branched'); break; }
        const port = requireRecord(snapshot.devicePorts.find(candidate => candidate.id === other.portId), `missing device port ${other.portId}`);
        const device = requireRecord(snapshot.devices.find(candidate => candidate.id === port.deviceId), `missing device ${port.deviceId}`);
        // A path ends at the first device that isn't a converter (a switch, server or other equipment); it can't pass
        // through one, so a patch from such a device on to another one leaves the path unsupported. A patch from a
        // converter into this device is another path's last hop, not a continuation.
        if (device.kind !== 'converter') {
          const deviceOf = (end: Patch['a']) => end.kind === 'devicePort' ? snapshot.devicePorts.find(candidate => candidate.id === end.portId)?.deviceId : undefined;
          const onward = active.some(patch => {
            if (used.has(patch.id) || patch.a.kind !== 'devicePort' || patch.b.kind !== 'devicePort') return false;
            const [here, there] = deviceOf(patch.a) === device.id ? [patch.a, patch.b] : [patch.b, patch.a];
            if (deviceOf(here) !== device.id) return false;
            return snapshot.devices.find(candidate => candidate.id === deviceOf(there))?.kind !== 'converter';
          });
          if (onward) { reasons.add('unsupported-device'); break; }
          const projected = outputEnd(snapshot, other);
          if (projected.kind !== 'devicePort') throw new Error('unreachable');
          terminal = projected;
          if (used.size !== patches.length) reasons.add('branched');
          break;
        }
        if (device.profile !== 'generic-converter-2port@1') { reasons.add('unsupported-device'); break; }
        const converterPorts = snapshot.devicePorts.filter(candidate => candidate.deviceId === device.id).sort((a, b) => a.ordinal - b.ordinal || compare(a.id, b.id));
        if (converterPorts.length !== 2 || converterPorts[0]!.id === converterPorts[1]!.id) { reasons.add('unsupported-device'); break; }
        const otherPort = converterPorts.find(candidate => candidate.id !== port.id)!;
        current = { kind: 'devicePort', portId: otherPort.id };
      }
    }
    if (terminal === null && reasons.size === 0) reasons.add('disconnected');

    if (terminal !== null && ordered.length === patches.length) {
      const terminalPatch = ordered[ordered.length - 1]!;
      const terminalDetails = requireRecord(detailsById.get(terminalPatch.id), `missing terminal details ${terminalPatch.id}`);
      if (ordered.slice(0, -1).some(patch => {
        const details = requireRecord(detailsById.get(patch.id), `missing details ${patch.id}`);
        return configDetailsConflict(details, terminalDetails);
      })) reasons.add('conflicting-details');
      const interfaces = snapshot.networkContexts.flatMap(context => context.interfaces.map(networkInterface => ({ context, networkInterface })))
        .filter(item => item.networkInterface.devicePortId === terminal!.port.id);
      const network = interfaces.length === 1 ? interfaces[0]! : null;
      if (interfaces.length > 1 || (network !== null && network.networkInterface.addresses.length > 1)) reasons.add('ambiguous-terminal-network');

      if (reasons.size === 0) {
        const routes = network === null ? [] : network.context.routes.filter(route => route.egressInterfaceId === network.networkInterface.id && (route.destination === null || route.destination === '0.0.0.0/0' || route.destination === '::/0'));
        if (routes.length > 1) reasons.add('ambiguous-terminal-network');
        if (reasons.size === 0) {
          const address = network?.networkInterface.addresses[0]?.cidr ?? null;
          const ip: ConnectionIp | null = network === null || (address === null && !detailKeys.some(key => nonempty(terminalDetails[key])) && terminalDetails.dnsServers.length === 0 && terminalDetails.extraPrefixes.length === 0) ? null : {
            address, remoteAddress: terminalDetails.remoteAddress, gateway: routes[0]?.nextHop ?? null,
            provider: terminalDetails.provider, providerCircuitId: terminalDetails.providerCircuitId,
            circuitName: terminalDetails.circuitName, accessControl: terminalDetails.accessControl === null ? null : terminalDetails.accessControl === 'yes',
            dnsServers: terminalDetails.dnsServers, extraPrefixes: terminalDetails.extraPrefixes,
          };
          connections.push({
            id: `${panelInfo!.port.id}:${ordered.map(patch => patch.id).join(':')}`,
            panel: outputEnd(snapshot, panelEnds[0]!.end) as Extract<TopologyPatchEnd, { kind: 'panelPort' }>, terminal,
            state: ordered.every(patch => patch.state === 'installed') ? 'installed' : 'planned',
            segments: ordered.map(patch => segment(snapshot, patch, requireRecord(detailsById.get(patch.id), `missing details ${patch.id}`), options)),
            switchInterface: network?.networkInterface.label ?? profileInterfaceName(terminal.port.label), circuitId: panelCircuit,
            connectionType: connectionTypes[0] ?? null, description: terminalDetails.description, ip,
          });
          continue;
        }
      }
    }
    diagnostics.push({ id, patchIds, segments: allSegments, reasons: [...reasons].sort(compare), panels });
  }
  const annotated = new Map<string, Array<{ connection?: Connection; diagnostic?: ConnectionDiagnostic }>>();
  for (const connection of connections) {
    if (connection.circuitId !== null) annotated.set(connection.circuitId, [...(annotated.get(connection.circuitId) ?? []), { connection }]);
  }
  for (const diagnostic of diagnostics) {
    for (const panel of diagnostic.panels) {
      if (panel.circuitId) annotated.set(panel.circuitId, [...(annotated.get(panel.circuitId) ?? []), { diagnostic }]);
    }
  }
  const duplicateConnections = new Set<Connection>();
  for (const candidates of annotated.values()) {
    if (candidates.length < 2) continue;
    for (const candidate of candidates) {
      if (candidate.diagnostic) {
        candidate.diagnostic.reasons = [...new Set([...candidate.diagnostic.reasons, 'duplicate-circuit' as const])].sort(compare);
      }
      if (candidate.connection) {
        duplicateConnections.add(candidate.connection);
        diagnostics.push({
          id: candidate.connection.id,
          patchIds: candidate.connection.segments.map(segment => segment.patchId).sort(compare),
          segments: candidate.connection.segments,
          reasons: ['duplicate-circuit'],
          panels: [{
            patchId: candidate.connection.segments.find(segment => [segment.a, segment.b]
              .some(end => end.kind === 'panelPort' && end.port.id === candidate.connection!.panel.port.id))!.patchId,
            id: candidate.connection.panel.panel.id,
            name: candidate.connection.panel.panel.name,
            port: candidate.connection.panel.port,
            circuitId: candidate.connection.circuitId,
          }],
        });
      }
    }
  }
  if (duplicateConnections.size > 0) {
    const usable = connections.filter(connection => !duplicateConnections.has(connection));
    connections.length = 0;
    connections.push(...usable);
  }
  connections.sort((a, b) => compare(a.id, b.id)); diagnostics.sort((a, b) => compare(a.id, b.id));
  return { connections, diagnostics };
}
