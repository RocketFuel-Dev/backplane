import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSecretKey } from '../src/secrets/crypto';
import { storeWith } from './fixtures/build';
import { sample } from './fixtures/sample';
import { buildSiteOutputView } from '../src/outputs/buildSiteOutputView';
import { renderInstallationRunbook } from '../src/outputs/renderInstallationRunbook';
import { updateSite } from '../src/services/sites';
import { updateSiteDevice } from '../src/services/devices';
import { updateFiber } from '../src/services/fibers';
import { editConnection } from '../src/services/patchMatrix';
import { setItemStatus } from '../src/services/inventory';

// Documents read only the model: an edit made in the app reaches them.
const generatedAt = '2026-10-27T12:00:00.000Z';

test('edits made in the app reach the documents, for each kind of field', () => {
  const dir = mkdtempSync(join(tmpdir(), 'documents-follow-edits-'));
  const keyFile = join(dir, 'secret.key');
  loadSecretKey(keyFile, { create: true });
  const store = storeWith(sample, join(dir, 'test.sqlite'), keyFile);
  try {
    const site = store.snapshot().sites.find(s => s.code === 'ABC-XY1')!;
    const view = () => buildSiteOutputView(store, site.id);
    const runbook = () => renderInstallationRunbook(view(), { scope: 'installation-full', generatedAt }).html;
    const before = view();

    // Site form: site details, the template, the switch and the router IP.
    updateSite(store, site.id, {
      metadata: { rack_location: 'Edited rack location', template: 'edited-template' },
      network: { router_ip: '203.0.113.9' },
    });
    updateSiteDevice(store, site.id, before.device!.deviceId, { os_version: '4.99.9F' });
    assert.equal(view().site.rackLocation, 'Edited rack location');
    assert.equal(view().site.template, 'edited-template');
    assert.equal(view().device!.osVersion, '4.99.9F');
    assert.equal(view().management.routerIp, '203.0.113.9');

    // Fiber form: a circuit's provider.
    const circuit = before.circuits.find(c => c.type === 'wave')!;
    updateFiber(store, circuit.circuitId, { metadata: { provider: 'Edited Carrier' } });
    assert.equal(view().circuits.find(c => c.circuitId === circuit.circuitId)!.provider, 'Edited Carrier');

    // Patch matrix: a connection's details.
    const connection = before.connections.find(c => c.switchInterface)!;
    editConnection(store, site.id, connection.switchInterface!, { description: 'Edited patch description', cableType: 'LC/LC 9m' });
    assert.ok(JSON.stringify(view().connections).includes('Edited patch description'));

    // Inventory: an item's status.
    const item = store.snapshot().assets.find(a => a.serial === null && a.locationId === store.snapshot().inventoryLocations.find(l => l.siteId === site.id)!.id)!;
    setItemStatus(store, item.id, 'damaged');
    assert.equal(view().inventoryItems!.find(i => i.id === item.id)!.status, 'damaged');

    // And the rendered runbook tells them (the inventory is a section of its own).
    const html = runbook();
    for (const value of ['Edited rack location', 'edited-template', '4.99.9F', '203.0.113.9', 'Edited Carrier']) assert.ok(html.includes(value), value);
    const inventory = renderInstallationRunbook(view(), { scope: 'installation-custom', sections: ['inventory-verification'], generatedAt }).html;
    assert.match(inventory, /Damaged/);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
