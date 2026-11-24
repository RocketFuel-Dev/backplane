import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { hardwareProfileId } from '../src/canonical/hardware-definitions';
import { projectSiteOutputPaths } from '../src/canonical/output-topology';
import { CanonicalStore, type Tx } from '../src/canonical/store';
import { createAsset } from '../src/canonical/inventory-store';
import { createCircuit } from '../src/canonical/circuit-store';
import { createDevice, createInventoryLocation, createPartModel, installDevice } from '../src/canonical/physical-store';
import { createLocalPatch } from '../src/canonical/local-patch-store';
import { createNetworkContext } from '../src/canonical/network-store';
import { createPanel, createSite } from '../src/canonical/site-store';
import { createProfiledDevice } from '../src/canonical/hardware-store';
import { assignInventory } from '../src/canonical/allocation-store';
import { fiber, site, storeWith } from './fixtures/build';
import { loadModel } from '../src/views/model';
import { circuitType } from '../src/views/sites';
import { connectionBlockers, loaBlockers } from '../../shared/outputView';

/** Runs a domain function as one change (the services do the same for each user action). */
const execute = <I extends object>(store: CanonicalStore, fn: (tx: Tx, input: I) => unknown, input: I) =>
  ({ entityId: String(store.write({ type: fn.name, payload: input as Record<string, unknown> }, tx => fn(tx, input)) ?? '') });

function pathFixture(reverse = false) {
  const store = new CanonicalStore(':memory:');
  const siteId = execute(store, createSite, { name: 'Synthetic site' }).entityId;
  const panelId = execute(store, createPanel, { siteId, name: 'Synthetic panel', portLabels: ['P1'] }).entityId;
  const panelPort = store.snapshot().ports.find(port => port.panelId === panelId)!;
  const converterId = execute(store, createDevice, {
    name: 'converter', kind: 'converter', profile: 'generic-converter-2port@1', partModelId: null,
    serial: null, locationId: null, portLabels: ['fiber', 'copper'], reason: 'test',
  }).entityId;
  const switchId = execute(store, createDevice, {
    name: 'switch', kind: 'switch', profile: 'manual-physical@1', partModelId: null,
    serial: null, locationId: null, portLabels: ['Ethernet 7'], reason: 'test',
  }).entityId;
  execute(store, installDevice, {
    deviceId: converterId, siteId, position: null, reason: 'test',
  });
  execute(store, installDevice, {
    deviceId: switchId, siteId, position: null, reason: 'test',
  });
  const snapshot = store.snapshot();
  const converterPorts = snapshot.devicePorts.filter(port => port.deviceId === converterId).sort((a, b) => a.ordinal - b.ordinal);
  const switchPort = snapshot.devicePorts.find(port => port.deviceId === switchId)!;
  const circuitId = execute(store, createCircuit, {
    type: 'dzx', name: 'Synthetic circuit', ownedSlot: 'Z', aSiteId: null, zSiteId: siteId, externalName: 'Partner',
  }).entityId;
  const endpointId = store.snapshot().endpoints.find(endpoint => endpoint.circuitId === circuitId && endpoint.siteId === siteId)!.id;
  const first = { kind: 'panelPort', portId: panelPort.id } as const;
  const second = { kind: 'devicePort', portId: converterPorts[0]!.id } as const;
  const panelPatchId = execute(store, createLocalPatch, {
    siteId, endpointId, a: reverse ? second : first, b: reverse ? first : second,
    state: 'planned', reason: 'panel segment',
  }).entityId;
  const third = { kind: 'devicePort', portId: converterPorts[1]!.id } as const;
  const fourth = { kind: 'devicePort', portId: switchPort.id } as const;
  const terminalPatchId = execute(store, createLocalPatch, {
    siteId, endpointId: null, a: reverse ? fourth : third, b: reverse ? third : fourth,
    state: 'installed', reason: 'terminal segment',
  }).entityId;
  const siteLocationId = execute(store, createInventoryLocation, { kind: 'site', siteId, name: null }).entityId;
  const opticModelId = execute(store, createPartModel, { manufacturer: 'Synthetic', model: 'LR optic', kind: 'other' }).entityId;
  const opticId = execute(store, createAsset, {
    partModelId: opticModelId, serial: 'OPTIC-1', locationId: siteLocationId, reason: 'test', sourceReference: null,
  }).entityId;
  execute(store, assignInventory, { patchId: terminalPatchId, resource: { kind: 'asset', assetId: opticId }, reason: 'test' });
  store.write({ type: 'testFixture', payload: {} }, ({ db }) => {
    db.prepare('UPDATE local_patches SET in_progress=1 WHERE id=?').run(panelPatchId);
    db.prepare('INSERT INTO connection_details (patch_id, description, connector_type, cable_type, media_type, latency_nominal_ms, latency_tolerance_ms, remote_address) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(terminalPatchId, 'terminal description', 'LC', 'LC/LC', 'fiber', '1.5', '0.2', '192.0.2.1');
  });
  const interfaceId = `net-child:${randomUUID()}`;
  execute(store, createNetworkContext, {
    deviceId: switchId, name: 'production', routeScope: { kind: 'default', vrfName: null },
    interfaces: [{ id: interfaceId, label: 'Ethernet7', kind: 'physical', devicePortId: switchPort.id, addresses: [{ family: 'ipv4', cidr: '192.0.2.2/31' }] }],
    routes: [{ id: `net-child:${randomUUID()}`, family: 'ipv4', destination: '0.0.0.0/0', nextHop: '192.0.2.3', egressInterfaceId: interfaceId }],
    managementPaths: [], notes: null,
  });
  return { store, siteId, panelId, panelPort, converterId, converterPorts, switchId, switchPort, interfaceId, circuitId, panelPatchId, terminalPatchId };
}

function addDirectPathForCircuit(f: ReturnType<typeof pathFixture>) {
  const panelId = execute(f.store, createPanel, { siteId: f.siteId, name: 'Second panel', portLabels: ['P2'] }).entityId;
  const panelPort = f.store.snapshot().ports.find(port => port.panelId === panelId)!;
  const switchId = execute(f.store, createDevice, {
    name: 'second switch', kind: 'switch', profile: 'manual-physical@1', partModelId: null,
    serial: null, locationId: null, portLabels: ['Ethernet 8'], reason: 'test',
  }).entityId;
  execute(f.store, installDevice, {
    deviceId: switchId, siteId: f.siteId, position: null, reason: 'test',
  });
  const switchPort = f.store.snapshot().devicePorts.find(port => port.deviceId === switchId)!;
  const endpoint = f.store.snapshot().endpoints.find(item => item.circuitId === f.circuitId && item.siteId === f.siteId)!;
  const patchId = execute(f.store, createLocalPatch, {
    siteId: f.siteId, endpointId: endpoint.id,
    a: { kind: 'panelPort', portId: panelPort.id }, b: { kind: 'devicePort', portId: switchPort.id },
    state: 'installed', reason: 'duplicate circuit path',
  }).entityId;
  execute(f.store, createNetworkContext, {
    deviceId: switchId, name: 'second production', routeScope: { kind: 'default', vrfName: null },
    interfaces: [{ id: `net-child:${randomUUID()}`, label: 'Ethernet8', kind: 'physical', devicePortId: switchPort.id, addresses: [] }],
    routes: [], managementPaths: [], notes: null,
  });
  return { panelId, panelPort, patchId };
}

function addMalformedMultiPanelCandidateForCircuit(f: ReturnType<typeof pathFixture>) {
  const panels = ['Malformed panel A', 'Malformed panel B'].map((name, index) => {
    const panelId = execute(f.store, createPanel, { siteId: f.siteId, name, portLabels: [`M${index + 1}`] }).entityId;
    const panelPort = f.store.snapshot().ports.find(port => port.panelId === panelId)!;
    return { panelId, panelPort };
  });
  const converterId = execute(f.store, createDevice, {
    name: 'malformed converter', kind: 'converter', profile: 'generic-converter-2port@1', partModelId: null,
    serial: null, locationId: null, portLabels: ['left', 'right'], reason: 'test',
  }).entityId;
  execute(f.store, installDevice, {
    deviceId: converterId, siteId: f.siteId, position: null, reason: 'test',
  });
  const converterPorts = f.store.snapshot().devicePorts.filter(port => port.deviceId === converterId).sort((a, b) => a.ordinal - b.ordinal);
  const endpoint = f.store.snapshot().endpoints.find(item => item.circuitId === f.circuitId && item.siteId === f.siteId)!;
  const patchIds = panels.map(({ panelPort }, index) => execute(f.store, createLocalPatch, {
    siteId: f.siteId, endpointId: endpoint.id,
    a: { kind: 'panelPort', portId: panelPort.id }, b: { kind: 'devicePort', portId: converterPorts[index]!.id },
    state: 'planned', reason: 'malformed duplicate circuit candidate',
  }).entityId);
  return { panels, patchIds };
}

function directPathWithoutNetworkFixture() {
  const store = new CanonicalStore(':memory:');
  const siteId = execute(store, createSite, { name: 'Physical-only site' }).entityId;
  const panelId = execute(store, createPanel, { siteId, name: 'Physical-only panel', portLabels: ['P1'] }).entityId;
  const panelPort = store.snapshot().ports.find(port => port.panelId === panelId)!;
  const switchId = execute(store, createDevice, {
    name: 'physical-only switch', kind: 'switch', profile: 'manual-physical@1', partModelId: null,
    serial: null, locationId: null, portLabels: ['Ethernet 9'], reason: 'test',
  }).entityId;
  execute(store, installDevice, {
    deviceId: switchId, siteId, position: null, reason: 'test',
  });
  const switchPort = store.snapshot().devicePorts.find(port => port.deviceId === switchId)!;
  const circuitId = execute(store, createCircuit, {
    type: 'dzx', name: 'Physical-only circuit', ownedSlot: 'Z', aSiteId: null, zSiteId: siteId, externalName: 'Partner',
  }).entityId;
  const endpoint = store.snapshot().endpoints.find(item => item.circuitId === circuitId && item.siteId === siteId)!;
  const patchId = execute(store, createLocalPatch, {
    siteId, endpointId: endpoint.id,
    a: { kind: 'panelPort', portId: panelPort.id }, b: { kind: 'devicePort', portId: switchPort.id },
    state: 'planned', reason: 'physical path before network configuration',
  }).entityId;
  return { store, siteId, panelPort, switchId, switchPort, circuitId, patchId };
}

function profiledPathWithoutNetworkFixture(portLabel = 'Port 9') {
  const store = new CanonicalStore(':memory:');
  const siteId = execute(store, createSite, { name: 'Profiled physical-only site' }).entityId;
  const panelId = execute(store, createPanel, { siteId, name: 'Profiled panel', portLabels: ['P1'] }).entityId;
  const panelPort = store.snapshot().ports.find(port => port.panelId === panelId)!;
  const switchId = execute(store, createProfiledDevice, {
    name: 'profiled switch', partModelId: null, serial: null, locationId: null,
    hardwareProfileId, reason: 'test',
  }).entityId;
  execute(store, installDevice, {
    deviceId: switchId, siteId, position: null, reason: 'test',
  });
  const switchPort = store.snapshot().devicePorts.find(port => port.deviceId === switchId && port.label === portLabel)!;
  const circuitId = execute(store, createCircuit, {
    type: 'dzx', name: 'Profiled circuit', ownedSlot: 'Z', aSiteId: null, zSiteId: siteId, externalName: 'Partner',
  }).entityId;
  const endpoint = store.snapshot().endpoints.find(item => item.circuitId === circuitId && item.siteId === siteId)!;
  const patchId = execute(store, createLocalPatch, {
    siteId, endpointId: endpoint.id,
    a: { kind: 'panelPort', portId: panelPort.id }, b: { kind: 'devicePort', portId: switchPort.id },
    state: 'planned', reason: 'profiled path before network configuration',
  }).entityId;
  return { store, siteId, panelPort, switchId, switchPort, circuitId, patchId };
}

test('builds a stable panel-to-switch path through two distinct converter ports independent of recorded A/B', () => {
  for (const reverse of [false, true]) {
    const f = pathFixture(reverse);
    try {
      const result = projectSiteOutputPaths(f.store.snapshot(), f.siteId, {
        statuses: new Map([[f.panelPatchId, 'in-progress'], [f.terminalPatchId, 'connected']]),
      });
      assert.equal(result.diagnostics.length, 0);
      assert.equal(result.connections.length, 1);
      const connection = result.connections[0]!;
      assert.equal(connection.id, `${f.panelPort.id}:${f.panelPatchId}:${f.terminalPatchId}`);
      assert.equal(connection.state, 'planned');
      assert.deepEqual(connection.panel, {
        kind: 'panelPort', panel: { id: f.panelId, name: 'Synthetic panel' },
        port: { id: f.panelPort.id, label: f.panelPort.label },
      });
      assert.deepEqual(connection.terminal, {
        kind: 'devicePort', device: { id: f.switchId, name: 'switch' },
        port: { id: f.switchPort.id, label: f.switchPort.label },
      });
      assert.equal(connection.circuitId, f.circuitId);
      assert.equal(connection.connectionType, null);
      assert.deepEqual(connection.segments.map(segment => segment.patchId), [f.panelPatchId, f.terminalPatchId]);
      assert.deepEqual(connection.segments.map(segment => [segment.inProgress, segment.legacyStatus]), [[true, 'in-progress'], [false, 'connected']]);
      assert.deepEqual(connection.segments[1]!.latency, { nominalMs: 1.5, toleranceMs: 0.2 });
      assert.deepEqual(
        [connection.segments[1]!.connectorType, connection.segments[1]!.cableType, connection.segments[1]!.mediaType],
        ['LC', 'LC/LC', 'fiber'],
      );
      assert.deepEqual(connection.segments[1]!.assignedItems, [{ kind: 'asset', model: 'LR optic', serial: 'OPTIC-1', quantity: 1 }]);
      assert.equal(connection.terminal.port.id, f.switchPort.id);
      assert.deepEqual(
        connection.segments
          .flatMap(segment => [segment.a, segment.b])
          .flatMap(end => end.kind === 'devicePort' ? [end.device] : [])
          .sort((left, right) => left.id.localeCompare(right.id)),
        [
          { id: f.converterId, name: 'converter' },
          { id: f.converterId, name: 'converter' },
          { id: f.switchId, name: 'switch' },
        ].sort((left, right) => left.id.localeCompare(right.id)),
      );
      assert.equal(connection.switchInterface, 'Ethernet7');
      assert.equal(connection.ip?.address, '192.0.2.2/31');
      assert.equal(connection.ip?.gateway, '192.0.2.3');
      assert.equal(connection.description, 'terminal description');
    } finally { f.store.close(); }
  }
});

test('keeps a complete physical path usable when no terminal network context is recorded', () => {
  const f = directPathWithoutNetworkFixture();
  try {
    const result = projectSiteOutputPaths(f.store.snapshot(), f.siteId);
    assert.equal(result.diagnostics.length, 0);
    assert.equal(result.connections.length, 1);
    assert.equal(result.connections[0]!.switchInterface, null);
    assert.equal(result.connections[0]!.ip, null);
    assert.equal(result.connections[0]!.state, 'planned');
    assert.deepEqual(result.connections[0]!.panel, {
      kind: 'panelPort', panel: { id: f.panelPort.panelId, name: 'Physical-only panel' },
      port: { id: f.panelPort.id, label: f.panelPort.label },
    });
    assert.deepEqual(result.connections[0]!.terminal, {
      kind: 'devicePort', device: { id: f.switchId, name: 'physical-only switch' },
      port: { id: f.switchPort.id, label: f.switchPort.label },
    });
    assert.deepEqual(result.connections[0]!.segments.map(segment => segment.patchId), [f.patchId]);
  } finally { f.store.close(); }
});

test('marks a path installed only when every ordered segment is installed', () => {
  const f = pathFixture();
  try {
    const mixed = projectSiteOutputPaths(f.store.snapshot(), f.siteId).connections[0]!;
    assert.equal(mixed.state, 'planned');
    assert.deepEqual(mixed.segments.map(segment => segment.state), ['planned', 'installed']);

    const snapshot = f.store.snapshot();
    snapshot.localPatches.find(patch => patch.id === f.panelPatchId)!.state = 'installed';
    const installed = projectSiteOutputPaths(snapshot, f.siteId).connections[0]!;
    assert.equal(installed.state, 'installed');
    assert.deepEqual(installed.segments.map(segment => segment.state), ['installed', 'installed']);
  } finally { f.store.close(); }
});

test('derives a no-IP DZX interface on a 32S from its port profile', () => {
  const store = storeWith({
    sites: [site('DZX-1', 'DZX site', { ports: 1, devices: [{ kind: 'switch', hostname: 'SW-DZX', serial: 'SN-DZX', model: 'Arista 7280CR3A-32S' }] })],
    fibers: [fiber('DZX-1', 'dzx', ['DZX-1'], { metadata: { name: 'DZX', provider: 'Carrier' }, connection_relationship: { our_role: 'z_side', partner_company: 'Partner' } })],
    connections: [{ site: 'DZX-1', fiber: 'DZX-1', port: 'Port 1', iface: 'Ethernet 9/1', status: 'installed' }],
  });
  try {
    const model = loadModel(store);
    const siteId = model.s.sites.find(candidate => candidate.name === 'DZX site')!.id;
    const patch = model.s.localPatches.find(candidate => candidate.siteId === siteId)!;
    const type = circuitType(model, model.s.endpoints.find(endpoint => endpoint.id === patch.endpointId)!.circuitId);
    const result = projectSiteOutputPaths(model.s, siteId, { connectionTypes: new Map([[patch.id, type]]) });
    assert.equal(result.diagnostics.length, 0);
    assert.equal(result.connections[0]!.switchInterface, 'Ethernet 9/1');
    assert.equal(result.connections[0]!.ip, null);
    assert.deepEqual(connectionBlockers(result, result.connections[0]!.id, 'configuration'), []);
  } finally { store.close(); }
});

test('derives a UI-created profiled no-IP DZX interface while preserving recorded-label precedence', () => {
  const f = profiledPathWithoutNetworkFixture();
  try {
    let result = projectSiteOutputPaths(f.store.snapshot(), f.siteId, {
      connectionTypes: new Map([[f.patchId, 'dzx']]),
    });
    assert.equal(result.connections[0]!.switchInterface, 'Ethernet 9/1');
    assert.deepEqual(connectionBlockers(result, result.connections[0]!.id, 'configuration'), []);

    execute(f.store, createNetworkContext, {
      deviceId: f.switchId, name: 'recorded', routeScope: { kind: 'default', vrfName: null },
      interfaces: [{ id: `net-child:${randomUUID()}`, label: 'Recorded-Ethernet9', kind: 'physical', devicePortId: f.switchPort.id, addresses: [] }],
      routes: [], managementPaths: [], notes: null,
    });
    result = projectSiteOutputPaths(f.store.snapshot(), f.siteId, {
      connectionTypes: new Map([[f.patchId, 'dzx']]),
    });
    assert.equal(result.connections[0]!.switchInterface, 'Recorded-Ethernet9');
  } finally { f.store.close(); }
});

test('maps the profiled management port and leaves unsupported terminal labels unnamed', () => {
  const management = profiledPathWithoutNetworkFixture('Management port');
  const unsupported = directPathWithoutNetworkFixture();
  try {
    assert.equal(projectSiteOutputPaths(management.store.snapshot(), management.siteId).connections[0]!.switchInterface, 'Management1');
    assert.equal(projectSiteOutputPaths(unsupported.store.snapshot(), unsupported.siteId).connections[0]!.switchInterface, null);
  } finally {
    management.store.close();
    unsupported.store.close();
  }
});

test('fails closed for an unknown selected connection ID', () => {
  const projection = { connections: [], diagnostics: [] };
  const blockers = ['Selected connection is no longer available'];
  assert.deepEqual(connectionBlockers(projection, 'unknown-connection', 'physical'), blockers);
  assert.deepEqual(connectionBlockers(projection, 'unknown-connection', 'configuration'), blockers);
});

test('requires an interface for every selected configuration and an IP only for wave or DIA', () => {
  for (const [connectionType, expected] of [
    ['wave', ['Terminal IP address is missing']],
    ['dia', ['Terminal IP address is missing']],
    ['dzx', []],
    ['management_oob', []],
  ] as const) {
    const f = profiledPathWithoutNetworkFixture();
    try {
      const result = projectSiteOutputPaths(f.store.snapshot(), f.siteId, {
        connectionTypes: new Map([[f.patchId, connectionType]]),
      });
      const connectionId = result.connections[0]!.id;
      assert.deepEqual(connectionBlockers(result, connectionId, 'physical'), []);
      assert.deepEqual(connectionBlockers(result, connectionId, 'configuration'), expected, connectionType);
    } finally { f.store.close(); }
  }

  const unsupported = directPathWithoutNetworkFixture();
  try {
    const result = projectSiteOutputPaths(unsupported.store.snapshot(), unsupported.siteId, {
      connectionTypes: new Map([[unsupported.patchId, 'dzx']]),
    });
    assert.deepEqual(connectionBlockers(result, result.connections[0]!.id, 'configuration'), ['Switch interface is missing']);
  } finally { unsupported.store.close(); }
});

test('does not let an unrelated diagnostic block a selected usable connection', () => {
  const f = pathFixture();
  try {
    const snapshot = f.store.snapshot();
    const serverId = execute(f.store, createDevice, {
      name: 'unrelated server', kind: 'server', profile: 'manual-physical@1', partModelId: null,
      serial: null, locationId: null, portLabels: ['eth0', 'eth1'], reason: 'test',
    }).entityId;
    const current = f.store.snapshot();
    const serverPorts = current.devicePorts.filter(port => port.deviceId === serverId);
    const orphanId = randomUUID();
    snapshot.devices = current.devices;
    snapshot.assets = current.assets;
    snapshot.devicePorts = current.devicePorts;
    snapshot.localPatches.push({
      ...snapshot.localPatches[0]!, id: orphanId, endpointId: null,
      a: { kind: 'devicePort', portId: serverPorts[0]!.id }, b: { kind: 'devicePort', portId: serverPorts[1]!.id },
    });
    snapshot.connectionDetails.push({ ...snapshot.connectionDetails[0]!, patchId: orphanId });
    const result = projectSiteOutputPaths(snapshot, f.siteId);
    assert.equal(result.connections.length, 1);
    assert.equal(result.diagnostics.length, 1);
    assert.deepEqual(connectionBlockers(result, result.connections[0]!.id, 'configuration'), []);
  } finally { f.store.close(); }
});

test('rejects duplicate circuit annotations across disconnected components and blocks LOA deterministically', () => {
  const f = pathFixture();
  try {
    const duplicate = addDirectPathForCircuit(f);
    const first = projectSiteOutputPaths(f.store.snapshot(), f.siteId);
    const second = projectSiteOutputPaths(f.store.snapshot(), f.siteId);
    assert.deepEqual(second, first);
    assert.equal(first.connections.length, 0);
    assert.equal(first.diagnostics.length, 2);
    assert.ok(first.diagnostics.every(candidate => candidate.reasons.includes('duplicate-circuit')));
    assert.deepEqual(first.diagnostics.flatMap(candidate => candidate.patchIds).sort(), [f.panelPatchId, f.terminalPatchId, duplicate.patchId].sort());
    assert.deepEqual(first.diagnostics.flatMap(candidate => candidate.panels.map(panel => panel.id)).sort(), [f.panelId, duplicate.panelId].sort());
    const view = {
      circuits: [{ circuitId: f.circuitId, type: 'dzx', ourRole: 'z_side', partner: { company: 'Partner' } }],
      connections: first.connections, connectionDiagnostics: first.diagnostics,
    } as never;
    assert.deepEqual(loaBlockers(view, f.circuitId), ['Panel circuit identity is duplicated']);
  } finally { f.store.close(); }
});

test('retains every panel annotation when a malformed multi-panel candidate duplicates a usable circuit', () => {
  const f = pathFixture();
  try {
    const malformed = addMalformedMultiPanelCandidateForCircuit(f);
    const result = projectSiteOutputPaths(f.store.snapshot(), f.siteId);
    assert.equal(result.connections.length, 0);
    assert.equal(result.diagnostics.length, 2);
    assert.ok(result.diagnostics.every(candidate => candidate.reasons.includes('duplicate-circuit')));
    assert.deepEqual(
      result.diagnostics.flatMap(candidate => candidate.patchIds).sort(),
      [f.panelPatchId, f.terminalPatchId, ...malformed.patchIds].sort(),
    );
    const malformedDiagnostic = result.diagnostics.find(candidate => malformed.patchIds.every(patchId => candidate.patchIds.includes(patchId)))!;
    assert.deepEqual(
      malformedDiagnostic.panels.map(panel => ({ patchId: panel.patchId, panelId: panel.id, portId: panel.port.id, circuitId: panel.circuitId })),
      malformed.panels
        .map(({ panelId, panelPort }, index) => ({ patchId: malformed.patchIds[index]!, panelId, portId: panelPort.id, circuitId: f.circuitId }))
        .sort((left, right) => left.portId.localeCompare(right.portId)),
    );
    const view = {
      circuits: [{ circuitId: f.circuitId, type: 'dzx', ourRole: 'z_side', partner: { company: 'Partner' } }],
      connections: result.connections, connectionDiagnostics: result.diagnostics,
    } as never;
    assert.deepEqual(loaBlockers(view, f.circuitId), ['Panel circuit identity is duplicated']);
  } finally { f.store.close(); }
});

test('projects a DIA the switch\'s out-of-band management names as management_oob', () => {
  const store = storeWith({
    sites: [site('OOB-1', 'OOB site', { ports: 1, devices: [{ kind: 'switch', hostname: 'SW-OOB', serial: 'SN-OOB', model: 'Arista 7280CR3A-32S',
      management: { type: 'oob_dedicated', oob_ip: '192.0.2.2/30', oob_gateway: '192.0.2.1', oob_interface: 'Management1' } }] })],
    fibers: [fiber('MGMT-1', 'dia', ['OOB-1'], { metadata: { name: 'OOB line', type: 'management_oob', provider: 'Provider' } })],
    connections: [{ site: 'OOB-1', fiber: 'MGMT-1', port: 'Port 1', iface: 'Management1', status: 'installed' }],
  });
  try {
    const model = loadModel(store);
    const circuit = model.s.circuits.find(candidate => candidate.name === 'OOB line')!;
    const siteId = model.s.sites.find(candidate => candidate.name === 'OOB site')!.id;
    const patch = model.s.localPatches.find(candidate => candidate.siteId === siteId)!;
    const type = circuitType(model, circuit.id);
    assert.equal(circuit.type, 'dia');
    assert.equal(type, 'management_oob');
    const result = projectSiteOutputPaths(model.s, siteId, { connectionTypes: new Map([[patch.id, type]]) });
    assert.equal(result.diagnostics.length, 0);
    assert.equal(result.connections[0]!.connectionType, 'management_oob');
  } finally { store.close(); }
});

test('diagnoses conflicting non-null segment connection types instead of selecting one', () => {
  const f = pathFixture();
  try {
    const result = projectSiteOutputPaths(f.store.snapshot(), f.siteId, {
      connectionTypes: new Map([[f.panelPatchId, 'dzx'], [f.terminalPatchId, 'management_oob']]),
    });
    assert.equal(result.connections.length, 0);
    assert.deepEqual(result.diagnostics[0]!.reasons, ['conflicting-connection-type']);
    assert.deepEqual(result.diagnostics[0]!.patchIds.sort(), [f.panelPatchId, f.terminalPatchId].sort());
  } finally { f.store.close(); }
});

test('persists the v17 in-progress flag in the canonical snapshot', () => {
  const f = pathFixture();
  try {
    const patch = f.store.snapshot().localPatches.find(candidate => candidate.id === f.panelPatchId)!;
    assert.equal(patch.inProgress, true);
  } finally { f.store.close(); }
});

test('accounts for every active patch exactly once across usable paths and deterministic diagnostics', () => {
  const f = pathFixture();
  try {
    const serverId = execute(f.store, createDevice, {
      name: 'server', kind: 'server', profile: 'manual-physical@1', partModelId: null,
      serial: null, locationId: null, portLabels: ['eth0', 'eth1'], reason: 'test',
    }).entityId;
    const serverPorts = f.store.snapshot().devicePorts.filter(port => port.deviceId === serverId);
    const orphanId = randomUUID();
    const snapshot = f.store.snapshot();
    snapshot.localPatches.push({
      ...snapshot.localPatches[0]!, id: orphanId, endpointId: null,
      a: { kind: 'devicePort', portId: serverPorts[0]!.id }, b: { kind: 'devicePort', portId: serverPorts[1]!.id },
    });
    snapshot.connectionDetails.push({ ...snapshot.connectionDetails[0]!, patchId: orphanId });
    const result = projectSiteOutputPaths(snapshot, f.siteId);
    assert.equal(result.connections.length, 1);
    assert.deepEqual(
      [...result.connections.flatMap(item => item.segments.map(segment => segment.patchId)), ...result.diagnostics.flatMap(item => item.patchIds)].sort(),
      [f.panelPatchId, f.terminalPatchId, orphanId].sort(),
    );
    assert.ok(result.diagnostics.some(item => item.reasons.includes('orphan')));
    assert.deepEqual(result.diagnostics.map(item => item.id), [...result.diagnostics.map(item => item.id)].sort());
  } finally { f.store.close(); }
});

test('types duplicate, orphan, disconnected and unsupported candidates without losing segment IDs', () => {
  const scenarios = [
    ['duplicate', (snapshot: ReturnType<CanonicalStore['snapshot']>, f: ReturnType<typeof pathFixture>) => {
      const duplicateId = randomUUID();
      snapshot.localPatches.push({ ...snapshot.localPatches.find(patch => patch.id === f.panelPatchId)!, id: duplicateId });
      snapshot.connectionDetails.push({ ...snapshot.connectionDetails.find(details => details.patchId === f.panelPatchId)!, patchId: duplicateId });
    }],
    ['orphan', (snapshot: ReturnType<CanonicalStore['snapshot']>) => {
      const panelPatch = snapshot.localPatches.find(patch => patch.a.kind === 'panelPort' || patch.b.kind === 'panelPort')!;
      snapshot.localPatches = snapshot.localPatches.filter(patch => patch.id !== panelPatch.id);
      snapshot.connectionDetails = snapshot.connectionDetails.filter(details => details.patchId !== panelPatch.id);
    }],
    ['disconnected', (snapshot: ReturnType<CanonicalStore['snapshot']>, f: ReturnType<typeof pathFixture>) => {
      snapshot.localPatches = snapshot.localPatches.filter(patch => patch.id === f.panelPatchId);
      snapshot.connectionDetails = snapshot.connectionDetails.filter(details => details.patchId === f.panelPatchId);
    }],
    ['unsupported-device', (snapshot: ReturnType<CanonicalStore['snapshot']>, f: ReturnType<typeof pathFixture>) => {
      snapshot.devices.find(device => device.id === f.converterId)!.kind = 'server';
    }],
  ] as const;
  for (const [reason, mutate] of scenarios) {
    const f = pathFixture();
    try {
      const snapshot = f.store.snapshot();
      mutate(snapshot, f);
      const result = projectSiteOutputPaths(snapshot, f.siteId);
      assert.ok(result.diagnostics.some(candidate => candidate.reasons.includes(reason)), reason);
      assert.deepEqual(
        result.diagnostics.flatMap(candidate => candidate.segments.map(item => item.patchId)).sort(),
        snapshot.localPatches.map(patch => patch.id).sort(),
      );
    } finally { f.store.close(); }
  }
});

test('reports conflicting panel circuit, terminal details and terminal network facts instead of choosing arbitrarily', () => {
  const f = pathFixture();
  try {
    const otherCircuitId = execute(f.store, createCircuit, {
      type: 'dia', name: 'Other', ownedSlot: 'A', aSiteId: f.siteId, zSiteId: null, externalName: 'Other partner',
    }).entityId;
    const otherEndpointId = f.store.snapshot().endpoints.find(endpoint => endpoint.circuitId === otherCircuitId && endpoint.siteId === f.siteId)!.id;
    f.store.write({ type: 'testFixture', payload: {} }, ({ db }) => {
      db.prepare('UPDATE local_patches SET endpoint_id=? WHERE id=?').run(otherEndpointId, f.terminalPatchId);
      db.prepare('INSERT INTO connection_details (patch_id, description) VALUES (?, ?)').run(f.panelPatchId, 'conflicting description');
    });
    execute(f.store, createNetworkContext, {
      deviceId: f.switchId, name: 'ambiguous', routeScope: { kind: 'default', vrfName: null },
      interfaces: [{ id: `net-child:${randomUUID()}`, label: 'duplicate', kind: 'physical', devicePortId: f.switchPort.id, addresses: [{ family: 'ipv4', cidr: '198.51.100.2/31' }] }],
      routes: [], managementPaths: [], notes: null,
    });
    const result = projectSiteOutputPaths(f.store.snapshot(), f.siteId);
    assert.equal(result.connections.length, 0);
    assert.deepEqual(result.diagnostics[0]!.reasons.sort(), ['ambiguous-terminal-network', 'conflicting-circuit', 'conflicting-details']);
    const view = {
      circuits: [{ circuitId: f.circuitId, type: 'dzx', ourRole: 'z_side', partner: { company: 'Partner' } }],
      connections: [], connectionDiagnostics: result.diagnostics,
    } as never;
    assert.deepEqual(loaBlockers(view, f.circuitId), ['Panel circuit identity conflicts']);
  } finally { f.store.close(); }
});

test('rejects ambiguous routes on the exact terminal interface instead of choosing one', () => {
  const f = pathFixture();
  try {
    const snapshot = f.store.snapshot();
    const context = snapshot.networkContexts.find(candidate => candidate.deviceId === f.switchId)!;
    const route = context.routes[0]!;
    context.routes.push({ ...route, id: `net-child:${randomUUID()}`, nextHop: '192.0.2.4' });
    const result = projectSiteOutputPaths(snapshot, f.siteId);
    assert.equal(result.connections.length, 0);
    assert.deepEqual(result.diagnostics[0]!.reasons, ['ambiguous-terminal-network']);
  } finally { f.store.close(); }
});

test('keeps panel-only LOA eligibility and scopes blockers to the selected output candidate', () => {
  const f = pathFixture();
  try {
    const snapshot = f.store.snapshot();
    snapshot.localPatches = snapshot.localPatches.filter(patch => patch.id === f.panelPatchId);
    snapshot.connectionDetails = snapshot.connectionDetails.filter(details => details.patchId === f.panelPatchId);
    const result = projectSiteOutputPaths(snapshot, f.siteId);
    assert.equal(result.connections.length, 0);
    assert.equal(result.diagnostics.length, 1);
    const candidate = result.diagnostics[0]!;
    assert.ok(candidate.reasons.includes('disconnected'));
    assert.deepEqual(connectionBlockers(result, candidate.id), ['disconnected']);
    const view = {
      circuits: [{ circuitId: f.circuitId, type: 'dzx', ourRole: 'z_side', partner: { company: 'Partner' } }],
      connections: [],
      connectionDiagnostics: result.diagnostics,
    } as never;
    assert.deepEqual(loaBlockers(view, f.circuitId), []);
  } finally { f.store.close(); }
});