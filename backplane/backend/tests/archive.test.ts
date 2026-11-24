import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CanonicalStore } from '../src/canonical/store';
import { createPanel } from '../src/canonical/site-store';
import { createCircuit } from '../src/canonical/circuit-store';
import { createAsset } from '../src/canonical/inventory-store';
import { createInventoryLocation, planDeviceInstallation } from '../src/canonical/physical-store';
import { archiveFiber } from '../src/services/fibers';
import { assignPort, unassignPort } from '../src/services/patchMatrix';
import { change } from './fixtures/model';
import { build, fiber, site as siteBody, type Deployment } from './fixtures/build';

const deployment: Deployment = {
  sites: [siteBody('AAA-1', 'AAA', { devices: [{ kind: 'switch', hostname: 'SW-AAA', serial: 'SN-A', model: 'Arista 7280CR3A-32S' }] }), siteBody('BBB-2', 'BBB', { ports: 2, devices: [] })],
  fibers: [fiber('DIA-1', 'dia', ['AAA-1'], { metadata: { name: 'AAA internet', provider: 'Transit Co' } }),
    fiber('DIA-2', 'dia', ['AAA-1'], { metadata: { name: 'Spare', provider: 'Transit Co' } })],
  connections: [{ site: 'AAA-1', fiber: 'DIA-1', port: 'Port 1', iface: 'Ethernet 1/1' }],
};

function withStore(fn: (store: CanonicalStore) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-'));
  const store = new CanonicalStore(path.join(dir, 'app.sqlite'));
  try { build(store, deployment); fn(store); }
  finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const circuit = (store: CanonicalStore, name: string) => store.snapshot().circuits.find(c => c.name === name)!;
const site = (store: CanonicalStore, name: string) => store.snapshot().sites.find(s => s.name === name)!;

test('archiving a fiber keeps it, with a reason, and it can only be archived once', () => withStore(store => {
  const spare = circuit(store, 'Spare');
  archiveFiber(store, spare.id, 'Cancelled order');
  const s = store.snapshot();
  assert.deepEqual(s.archivedRecords.map(a => [a.kind, a.id, a.reason]), [['circuit', spare.id, 'Cancelled order']]);
  assert.ok(s.circuits.some(c => c.id === spare.id), 'the fiber is kept');
  assert.throws(() => archiveFiber(store, spare.id, 'Again'), /already archived/);
  assert.throws(() => archiveFiber(store, circuit(store, 'AAA internet').id, ' '), /Reason: Say why it is archived/);
}));

test('an archived fiber gets no new delivery or patch, but its connection can still be unassigned', () => withStore(store => {
  const dia = circuit(store, 'AAA internet');
  const aaa = site(store, 'AAA');
  archiveFiber(store, dia.id, 'Cancelled order');
  const before = store.snapshot();
  assert.throws(() => assignPort(store, aaa.id, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' }), /AAA internet is an archived circuit and can't take anything new/);
  assert.deepEqual(store.snapshot(), before, 'nothing of the refused change is kept');
  unassignPort(store, aaa.id, 'DIA-1', false);
  assert.equal(store.snapshot().localPatches[0]!.state, 'cancelled');
}));

test('records archived in older data get no new references either', () => withStore(store => {
  const aaa = site(store, 'AAA'); const bbb = site(store, 'BBB');
  const device = store.snapshot().devices[0]!;
  const bbbStock = change(store, createInventoryLocation, { kind: 'site', siteId: bbb.id, name: null });
  store.write({ type: 'testFixture', payload: {} }, ({ db }) => {
    db.prepare("UPDATE sites SET archived_at = '2026-01-01T00:00:00.000Z', archive_reason = 'Closed' WHERE id = ?").run(bbb.id);
    db.prepare("UPDATE devices SET archived_at = '2026-01-01T00:00:00.000Z', archive_reason = 'RMA' WHERE id = ?").run(device.id);
  }, { archiving: true });
  assert.throws(() => change(store, createPanel, { siteId: bbb.id, name: 'P2', portLabels: ['1'] }), /BBB is an archived site and can't take anything new/);
  assert.throws(() => change(store, createCircuit, { type: 'wave', name: 'Wave', aSiteId: aaa.id, zSiteId: bbb.id }), /archived site/);
  assert.throws(() => change(store, createAsset, { partModelId: null, serial: 'SN', locationId: bbbStock, reason: 'r', sourceReference: null }), /BBB is an archived site/);
  assert.throws(() => change(store, planDeviceInstallation, { deviceId: device.id, siteId: aaa.id, position: null }), /SW-AAA is an archived device/);
}));
