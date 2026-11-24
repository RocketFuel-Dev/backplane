import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createLocalPatch, reassignLocalPatch, setLocalPatchState } from '../src/canonical/local-patch-store';
import { createNetworkContext, updateNetworkContext } from '../src/canonical/network-store';
import { moveBulkStock, registerBulkStock } from '../src/canonical/bulk-stock-store';
import { createDevice, createPartModel, installDevice } from '../src/canonical/physical-store';
import { createAsset } from '../src/canonical/inventory-store';
import { change } from './fixtures/model';
import { withWorld, type World } from './fixtures/world';

/** The model's own rules, below the screens: what the domain functions refuse whoever calls them. */

const port = (w: World, site: string, label: string) => {
  const m = w.m();
  const panels = m.s.panels.filter(p => p.siteId === w.site(site)).map(p => p.id);
  return { kind: 'panelPort' as const, portId: m.s.ports.find(p => panels.includes(p.panelId) && p.label === label)!.id };
};
const switchPort = (w: World, site: string, label: string) => {
  const m = w.m();
  const install = m.s.deviceInstallations.find(i => i.siteId === w.site(site))!;
  return { kind: 'devicePort' as const, portId: m.s.devicePorts.find(p => p.deviceId === install.deviceId && p.label === label)!.id };
};
const endpoint = (w: World, fiber: string, site: string) => w.m().s.endpoints.find(e => e.circuitId === w.circuit(fiber) && e.siteId === w.site(site))!.id;

test('a connection joins two different ports at its site, with our side of a fiber at that site', () => withWorld(w => {
  const base = { siteId: w.site('AAA-1'), endpointId: null, state: 'planned' as const, reason: 'test' };
  assert.throws(() => change(w.store, createLocalPatch, { ...base, a: port(w, 'AAA-1', 'Port 2'), b: port(w, 'AAA-1', 'Port 2') }), /needs two different ports/);
  assert.throws(() => change(w.store, createLocalPatch, { ...base, a: switchPort(w, 'AAA-1', 'Port 2'), b: switchPort(w, 'AAA-1', 'Port 3') }), /two ports of the same device/);
  assert.throws(() => change(w.store, createLocalPatch, { ...base, a: port(w, 'BBB-2', 'Port 1'), b: switchPort(w, 'AAA-1', 'Port 2') }), /panel port is not at this site/);
  assert.throws(() => change(w.store, createLocalPatch, { ...base, endpointId: endpoint(w, 'WAVE-1', 'BBB-2'), a: port(w, 'AAA-1', 'Port 2'), b: switchPort(w, 'AAA-1', 'Port 2') }), /fiber side is not at this site/);
  const partner = w.m().s.endpoints.find(e => e.circuitId === w.circuit('DIA-1') && e.ownership === 'external')!.id;
  assert.throws(() => change(w.store, createLocalPatch, { ...base, endpointId: partner, a: port(w, 'AAA-1', 'Port 2'), b: switchPort(w, 'AAA-1', 'Port 2') }), /Only our side of a fiber can be patched/);
}));

test('an installed connection holds its ports; ended ones can\'t be moved or brought back', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  assert.throws(() => change(w.store, createLocalPatch, { siteId: aaa, endpointId: null, a: port(w, 'AAA-1', 'Port 1'), b: switchPort(w, 'AAA-1', 'Port 3'), state: 'installed', reason: 'test' }),
    /already used by another installed connection/);
  const planned = change(w.store, createLocalPatch, { siteId: aaa, endpointId: null, a: port(w, 'AAA-1', 'Port 1'), b: switchPort(w, 'AAA-1', 'Port 3'), state: 'planned', reason: 'a planned one may share a port' });
  assert.throws(() => change(w.store, setLocalPatchState, { patchId: planned, state: 'installed', reason: 'test' }), /already used by another installed connection/);
  change(w.store, setLocalPatchState, { patchId: planned, state: 'cancelled', reason: 'test' });
  assert.throws(() => change(w.store, setLocalPatchState, { patchId: planned, state: 'installed', reason: 'test' }), /A cancelled connection can't become installed/);
  assert.throws(() => change(w.store, reassignLocalPatch, { patchId: planned, endpointId: null, a: port(w, 'AAA-1', 'Port 2'), b: switchPort(w, 'AAA-1', 'Port 3'), reason: 'test' }), /has ended and cannot be moved/);
}));

test('a network setup keeps its children\'s identity; a removed child\'s ID can\'t come back', () => withWorld(w => {
  const deviceId = w.m().s.deviceInstallations.find(i => i.siteId === w.site('AAA-1'))!.deviceId;
  const iface = { id: `net-child:${randomUUID()}`, label: 'Loopback0', kind: 'logical' as const, devicePortId: null, addresses: [{ family: 'ipv4' as const, cidr: '192.0.2.1/32' }] };
  const facts = { name: 'Test', routeScope: { kind: 'vrf' as const, vrfName: 'TEST' }, interfaces: [iface], routes: [], managementPaths: [], notes: null };
  const contextId = change(w.store, createNetworkContext, { deviceId, ...facts });
  change(w.store, updateNetworkContext, { contextId, ...facts, interfaces: [{ ...iface, label: 'Loopback1' }] });
  assert.equal(w.m().s.networkContexts.find(c => c.id === contextId)!.interfaces[0]!.id, iface.id, 'renaming keeps the identity');
  change(w.store, updateNetworkContext, { contextId, ...facts, interfaces: [] });
  assert.throws(() => change(w.store, updateNetworkContext, { contextId, ...facts }), /Recorded relationships conflict/);
  const otherDevice = w.m().s.deviceInstallations.find(i => i.siteId === w.site('BBB-2'))!.deviceId;
  const foreignPort = w.m().s.devicePorts.find(p => p.deviceId === otherDevice)!.id;
  assert.throws(() => change(w.store, createNetworkContext, { deviceId, ...facts, interfaces: [{ ...iface, id: `net-child:${randomUUID()}`, kind: 'physical', devicePortId: foreignPort }] }), /Recorded relationships conflict/);
  assert.throws(() => change(w.store, createNetworkContext, { deviceId, ...facts, interfaces: [{ ...iface, id: `net-child:${randomUUID()}`, addresses: [{ family: 'ipv4', cidr: '192.0.2.300/32' }] }] }), /Invalid hardware or network facts/);
}));

test('cable stock: one pool per model, and only recorded, unassigned pieces move', () => withWorld(w => {
  const m = w.m();
  const warehouse = m.s.inventoryLocations.find(l => l.kind === 'warehouse')!.id;
  const aaa = m.s.inventoryLocations.find(l => l.siteId === w.site('AAA-1'))!.id;
  const stock = m.s.bulkStocks[0]!;
  assert.throws(() => change(w.store, registerBulkStock, { partModelId: stock.partModelId, unit: 'each', locationId: warehouse, quantity: 1, reason: 'test', sourceReference: null }), /already has cable stock; add to it instead/);
  assert.throws(() => change(w.store, moveBulkStock, { stockId: stock.id, fromLocationId: warehouse, toLocationId: warehouse, quantity: 1, reason: 'test', sourceReference: null }), /source and destination are the same/);
  assert.throws(() => change(w.store, moveBulkStock, { stockId: stock.id, fromLocationId: warehouse, toLocationId: aaa, quantity: 11, reason: 'test', sourceReference: null }), /Only 10 pieces are recorded there/);
  change(w.store, moveBulkStock, { stockId: stock.id, fromLocationId: warehouse, toLocationId: aaa, quantity: 10, reason: 'test', sourceReference: null });
  assert.deepEqual(w.m().s.bulkStockBalances.filter(b => b.stockId === stock.id).map(b => b.quantity).sort((a, b) => a - b), [0, 15]);
}));

test('devices: a converter has exactly two ports, a model must match its kind, and a device is installed at one site at a time', () => withWorld(w => {
  const device = { name: 'Conv', kind: 'converter' as const, partModelId: null, serial: null, locationId: null, profile: 'generic-converter-2port@1' as const, reason: 'test' };
  assert.throws(() => change(w.store, createDevice, { ...device, portLabels: ['1'] }), /A converter has exactly two ports/);
  const optic = change(w.store, createPartModel, { manufacturer: null, model: 'Optic', kind: 'other' });
  assert.throws(() => change(w.store, createDevice, { ...device, partModelId: optic, portLabels: ['1', '2'] }), /model's kind must match/);
  const converter = change(w.store, createDevice, { ...device, portLabels: ['1', '2'] });
  change(w.store, installDevice, { deviceId: converter, siteId: w.site('AAA-1'), position: null, reason: 'test' });
  assert.throws(() => change(w.store, installDevice, { deviceId: converter, siteId: w.site('BBB-2'), position: null, reason: 'test' }), /already installed at AAA One; uninstall it first/);
  assert.throws(() => change(w.store, createAsset, { partModelId: null, serial: 'x\u0000', locationId: null, reason: 'test', sourceReference: null }), /Serial: NUL is not supported/);
}));
