import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectSiteOutputPaths } from '../src/canonical/output-topology';
import { CanonicalStore, type Tx } from '../src/canonical/store';
import { createCircuit } from '../src/canonical/circuit-store';
import { createDevice, createPartModel, installDevice, planDeviceInstallation } from '../src/canonical/physical-store';
import { createLocalPatch } from '../src/canonical/local-patch-store';
import { createPanel, createSite } from '../src/canonical/site-store';

/** Runs a domain function as one change (the services do the same for each user action). */
const execute = <I extends object>(store: CanonicalStore, fn: (tx: Tx, input: I) => unknown, input: I) =>
  ({ entityId: String(store.write({ type: fn.name, payload: input as Record<string, unknown> }, tx => fn(tx, input)) ?? '') });

test('projects recorded A/B segments through a planned converter without inferring wiring', () => {
  const store = new CanonicalStore(':memory:');
  try {
    const siteId = execute(store, createSite, { name: 'Synthetic Mediterranean POP' }).entityId;
    const panelId = execute(store, createPanel, {
      siteId,
      name: 'Synthetic carrier panel',
      portLabels: ['Carrier handoff'],
    }).entityId;
    const panelPortId = store.snapshot().ports.find(port => port.panelId === panelId)!.id;
    const switchModelId = execute(store, createPartModel, {
      manufacturer: 'Example Networks', model: 'Synthetic switch', kind: 'switch',
    }).entityId;
    const converterModelId = execute(store, createPartModel, {
      manufacturer: 'Example Optics', model: 'Synthetic converter catalog entry', kind: 'converter',
    }).entityId;
    const switchId = execute(store, createDevice, {
      name: 'synthetic-switch-01', kind: 'switch', profile: 'manual-physical@1',
      partModelId: switchModelId, serial: 'SW-SYNTHETIC', locationId: null,
      portLabels: ['Ethernet 1'], reason: 'synthetic fixture',
    }).entityId;
    const converterId = execute(store, createDevice, {
      name: 'synthetic-converter-01', kind: 'converter', profile: 'generic-converter-2port@1',
      partModelId: converterModelId, serial: 'CONVERTER-SYNTHETIC', locationId: null,
      portLabels: ['Fiber', 'Copper'], reason: 'synthetic fixture',
    }).entityId;
    execute(store, installDevice, {
      deviceId: switchId, siteId, position: 'U20', reason: 'synthetic installed placement',
    });
    execute(store, planDeviceInstallation, {
      deviceId: converterId, siteId, position: 'U19 shelf',
    });

    const ports = store.snapshot().devicePorts;
    const switchPort = ports.find(port => port.deviceId === switchId)!;
    const converterPorts = ports.filter(port => port.deviceId === converterId).sort((left, right) => left.ordinal - right.ordinal);
    const circuitId = execute(store, createCircuit, {
      type: 'dia', name: 'Synthetic service', ownedSlot: 'A', aSiteId: siteId,
      zSiteId: null, externalName: 'Synthetic carrier',
    }).entityId;
    const endpointId = store.snapshot().endpoints.find(endpoint => endpoint.circuitId === circuitId && endpoint.siteId === siteId)!.id;
    const firstPatchId = execute(store, createLocalPatch, {
      siteId, endpointId,
      a: { kind: 'panelPort', portId: panelPortId },
      b: { kind: 'devicePort', portId: converterPorts[0]!.id },
      state: 'planned', reason: 'panel to converter',
    }).entityId;
    const secondPatchId = execute(store, createLocalPatch, {
      siteId, endpointId: null,
      a: { kind: 'devicePort', portId: converterPorts[1]!.id },
      b: { kind: 'devicePort', portId: switchPort.id },
      state: 'planned', reason: 'converter to switch',
    }).entityId;

    const snapshot = store.snapshot();
    assert.deepEqual([firstPatchId, secondPatchId].sort(), snapshot.localPatches.map(patch => patch.id).sort());

    const connection = projectSiteOutputPaths(snapshot, siteId).connections[0]!;
    assert.equal(connection.state, 'planned');
    assert.deepEqual(connection.panel, {
      kind: 'panelPort', panel: { id: panelId, name: 'Synthetic carrier panel' },
      port: { id: panelPortId, label: 'Carrier handoff' },
    });
    assert.deepEqual(connection.terminal, {
      kind: 'devicePort', device: { id: switchId, name: 'synthetic-switch-01' },
      port: { id: switchPort.id, label: 'Ethernet 1' },
    });
    assert.deepEqual(connection.segments.map(segment => ({ a: segment.a, b: segment.b })), [
      {
        a: { kind: 'panelPort', panel: { id: panelId, name: 'Synthetic carrier panel' }, port: { id: panelPortId, label: 'Carrier handoff' } },
        b: { kind: 'devicePort', device: { id: converterId, name: 'synthetic-converter-01' }, port: { id: converterPorts[0]!.id, label: 'Fiber' } },
      },
      {
        a: { kind: 'devicePort', device: { id: converterId, name: 'synthetic-converter-01' }, port: { id: converterPorts[1]!.id, label: 'Copper' } },
        b: { kind: 'devicePort', device: { id: switchId, name: 'synthetic-switch-01' }, port: { id: switchPort.id, label: 'Ethernet 1' } },
      },
    ]);
  } finally {
    store.close();
  }
});
