import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CanonicalStore, type Tx } from '../src/canonical/store';
import { createCircuit } from '../src/canonical/circuit-store';
import { createDevice, createPartModel, installDevice, planDeviceInstallation } from '../src/canonical/physical-store';
import { createLocalPatch } from '../src/canonical/local-patch-store';
import { createPanel, createSite } from '../src/canonical/site-store';

/** Runs a domain function as one change (the services do the same for each user action). */
const execute = <I extends object>(store: CanonicalStore, fn: (tx: Tx, input: I) => unknown, input: I) =>
  ({ entityId: String(store.write({ type: fn.name, payload: input as Record<string, unknown> }, tx => fn(tx, input)) ?? '') });

test('canonical snapshot persists distinct devices, placements, ports and explicit Marseille-like local segments', () => {
  const directory = mkdtempSync(join(tmpdir(), 'output-topology-proof-'));
  const filename = join(directory, 'canonical.sqlite');
  let store = new CanonicalStore(filename);

  try {
    const siteId = execute(store, createSite, { name: 'Synthetic Mediterranean POP' }).entityId;
    const panelId = execute(store, createPanel, {
      siteId,
      name: 'Synthetic carrier panel',
      portLabels: ['Carrier handoff'],
    }).entityId;
    const panelPortId = store.snapshot().ports.find(port => port.panelId === panelId)!.id;

    const switchModelId = execute(store, createPartModel, {
      manufacturer: 'Example Networks',
      model: 'Synthetic switch',
      kind: 'switch',
    }).entityId;
    const converterModelId = execute(store, createPartModel, {
      manufacturer: 'Example Optics',
      model: 'Synthetic two-port converter',
      kind: 'converter',
    }).entityId;

    const switchId = execute(store, createDevice, {
      name: 'synthetic-switch-01',
      kind: 'switch',
      profile: 'manual-physical@1',
      partModelId: switchModelId,
      serial: 'SYNTHETIC-SWITCH-SERIAL',
      locationId: null,
      portLabels: ['Ethernet 1'],
      reason: 'synthetic proof fixture',
    }).entityId;
    const converterId = execute(store, createDevice, {
      name: 'synthetic-converter-01',
      kind: 'converter',
      profile: 'generic-converter-2port@1',
      partModelId: converterModelId,
      serial: 'SYNTHETIC-CONVERTER-SERIAL',
      locationId: null,
      portLabels: ['Fiber', 'Copper'],
      reason: 'synthetic proof fixture',
    }).entityId;

    execute(store, installDevice, {
      deviceId: switchId,
      siteId,
      position: 'U20',
      reason: 'synthetic installed placement',
    });
    execute(store, planDeviceInstallation, {
      deviceId: converterId,
      siteId,
      position: 'U19 shelf',
    });

    let snapshot = store.snapshot();
    const installedSwitchId = snapshot.deviceInstallations.find(installation => installation.deviceId === switchId && installation.state === 'installed')!.id;
    const plannedConverterId = snapshot.deviceInstallations.find(installation => installation.deviceId === converterId && installation.state === 'planned')!.id;
    const switchPortId = snapshot.devicePorts.find(port => port.deviceId === switchId)!.id;
    const converterPorts = snapshot.devicePorts
      .filter(port => port.deviceId === converterId)
      .sort((left, right) => left.ordinal - right.ordinal);
    const circuitId = execute(store, createCircuit, {
      type: 'dia',
      name: 'Synthetic carrier service',
      ownedSlot: 'A',
      aSiteId: siteId,
      zSiteId: null,
      externalName: 'Synthetic carrier',
    }).entityId;
    const endpointId = store.snapshot().endpoints.find(endpoint => endpoint.circuitId === circuitId && endpoint.siteId === siteId)!.id;

    const panelToConverterId = execute(store, createLocalPatch, {
      siteId,
      endpointId,
      a: { kind: 'panelPort', portId: panelPortId },
      b: { kind: 'devicePort', portId: converterPorts[0]!.id },
      state: 'planned',
      reason: 'explicit carrier-panel-to-converter segment',
    }).entityId;
    const converterToSwitchId = execute(store, createLocalPatch, {
      siteId,
      endpointId: null,
      a: { kind: 'devicePort', portId: converterPorts[1]!.id },
      b: { kind: 'devicePort', portId: switchPortId },
      state: 'planned',
      reason: 'explicit-converter-to-switch segment',
    }).entityId;

    snapshot = store.snapshot();
    const expected = {
      devices: snapshot.devices.filter(device => device.id === switchId || device.id === converterId),
      ports: snapshot.devicePorts.filter(port => port.deviceId === switchId || port.deviceId === converterId),
      installations: snapshot.deviceInstallations.filter(installation => installation.deviceId === switchId || installation.deviceId === converterId),
      patches: snapshot.localPatches.filter(patch => patch.siteId === siteId),
    };

    assert.deepEqual(expected.devices.map(device => ({
      id: device.id,
      kind: device.kind,
      profile: device.profile,
    })).sort((left, right) => left.kind.localeCompare(right.kind)), [
      { id: converterId, kind: 'converter', profile: 'generic-converter-2port@1' },
      { id: switchId, kind: 'switch', profile: 'manual-physical@1' },
    ]);
    assert.deepEqual(expected.installations.map(installation => ({
      id: installation.id,
      deviceId: installation.deviceId,
      siteId: installation.siteId,
      position: installation.position,
      state: installation.state,
    })).sort((left, right) => left.state.localeCompare(right.state)), [
      { id: installedSwitchId, deviceId: switchId, siteId, position: 'U20', state: 'installed' },
      { id: plannedConverterId, deviceId: converterId, siteId, position: 'U19 shelf', state: 'planned' },
    ]);
    assert.equal(snapshot.assets.find(asset => asset.id === converterId)!.locationId, null, 'a plan must not assert physical location');
    assert.deepEqual(expected.patches.map(patch => ({
      id: patch.id,
      state: patch.state,
      endpointId: patch.endpointId,
      a: patch.a,
      b: patch.b,
    })).sort((left, right) => left.id.localeCompare(right.id)), [
      {
        id: panelToConverterId,
        state: 'planned',
        endpointId,
        a: { kind: 'panelPort', portId: panelPortId },
        b: { kind: 'devicePort', portId: converterPorts[0]!.id },
      },
      {
        id: converterToSwitchId,
        state: 'planned',
        endpointId: null,
        a: { kind: 'devicePort', portId: converterPorts[1]!.id },
        b: { kind: 'devicePort', portId: switchPortId },
      },
    ].sort((left, right) => left.id.localeCompare(right.id)));
    assert.equal(expected.patches.length, 2, 'the store must not infer a converter-internal edge');
    assert.equal(snapshot.endpoints.find(endpoint => endpoint.id === endpointId)!.circuitId, circuitId);

    store.close();
    store = new CanonicalStore(filename);
    const reopened = store.snapshot();
    assert.deepEqual(reopened.devices.filter(device => device.id === switchId || device.id === converterId), expected.devices);
    assert.deepEqual(reopened.devicePorts.filter(port => port.deviceId === switchId || port.deviceId === converterId), expected.ports);
    assert.deepEqual(reopened.deviceInstallations.filter(installation => installation.deviceId === switchId || installation.deviceId === converterId), expected.installations);
    assert.deepEqual(reopened.localPatches.filter(patch => patch.siteId === siteId), expected.patches);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
