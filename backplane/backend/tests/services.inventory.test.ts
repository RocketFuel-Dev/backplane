import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addInventory, assignInventory, moveInventory, setItemStatus } from '../src/services/inventory';
import { assignPort, setConnectionStatus, unassignPort } from '../src/services/patchMatrix';
import { inventoryItemsAt, siteInventoryItems } from '../src/views/sites';
import { withWorld, withWorldAsync, type World } from './fixtures/world';
import { CanonicalStore } from '../src/canonical/store';
import { loadModel } from '../src/views/model';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app';

/** The inventory actions (services/inventory.ts). */

type Item = Record<string, any>;
const items = (w: World, site: string | null): Item[] => Object.values(site
  ? siteInventoryItems(w.m(), w.site(site))
  : inventoryItemsAt(w.m(), w.m().s.inventoryLocations.find(l => l.kind === 'warehouse')!.id));
const item = (w: World, site: string | null, serial: string) => items(w, site).find(i => i.serial_number === serial)!;
const cables = (w: World, site: string | null) => items(w, site).find(i => i.type === 'cable');

test('adding an item or cables, at a site or the warehouse', () => withWorld(w => {
  addInventory(w.store, { type: 'transceiver', model: 'QSFP-100G-SR4', serial_number: 'NEW-1' }, 'BBB-2');
  assert.equal(item(w, 'BBB-2', 'NEW-1').status, 'available');
  addInventory(w.store, { type: 'cable', model: 'LC/LC', total_quantity: 3 }, null);
  assert.equal(cables(w, null)!.total_quantity, 13, 'cables join the model\'s stock');
  assert.throws(() => addInventory(w.store, { type: 'cable', model: 'LC/LC', total_quantity: 0 }, null), /whole number of at least 1/);
  assert.throws(() => addInventory(w.store, { type: 'transceiver' }, null), /needs a model/);
}));

test('part numbers: kept on an item and a cable stock; cables with another part number are a stock of their own', () => withWorld(w => {
  addInventory(w.store, { type: 'transceiver', model: 'QSFP-100G-LR4', serial_number: 'PN-1', part_number: 'QSFP-100G-LR4-AR' }, 'AAA-1');
  assert.equal(item(w, 'AAA-1', 'PN-1').part_number, 'QSFP-100G-LR4-AR');
  addInventory(w.store, { type: 'cable', manufacturer: 'Acme', model: 'Cat6', part_number: 'C6-3M', total_quantity: 2 }, 'AAA-1');
  addInventory(w.store, { type: 'cable', manufacturer: 'Acme', model: 'Cat6', part_number: 'C6-5M', total_quantity: 3 }, 'AAA-1');
  addInventory(w.store, { type: 'cable', manufacturer: 'Acme', model: 'Cat6', part_number: 'C6-3M', total_quantity: 1 }, 'AAA-1');
  const cat6 = items(w, 'AAA-1').filter(i => i.model === 'Cat6').map(i => [i.part_number, i.total_quantity]);
  assert.deepEqual(cat6, [['C6-3M', 3], ['C6-5M', 3]]);
  // A stock without a part number (as imported) stays apart from cables with one, and they from it.
  addInventory(w.store, { type: 'cable', manufacturer: 'Acme', model: 'LC/LC 2m', total_quantity: 5 }, 'AAA-1');
  addInventory(w.store, { type: 'cable', manufacturer: 'Acme', model: 'LC/LC 2m', part_number: 'LC-2M-A', total_quantity: 2 }, 'AAA-1');
  addInventory(w.store, { type: 'cable', manufacturer: 'Acme', model: 'LC/LC 2m', total_quantity: 1 }, 'AAA-1');
  const lc = items(w, 'AAA-1').filter(i => i.model === 'LC/LC 2m').map(i => [i.part_number ?? null, i.total_quantity]);
  assert.deepEqual(lc, [[null, 6], ['LC-2M-A', 2]]);
}));

test('a cable is assigned by the stock chosen, not the first with that model', () => withWorld(w => {
  addInventory(w.store, { type: 'cable', model: 'Cat6', total_quantity: 2 }, 'AAA-1');
  addInventory(w.store, { type: 'cable', manufacturer: 'Other', model: 'Cat6', total_quantity: 2 }, 'AAA-1');
  const [first, second] = items(w, 'AAA-1').filter(i => i.model === 'Cat6');
  assert.notEqual(first!.id, second!.id);
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', cableItemId: second!.id });
  const after = items(w, 'AAA-1').filter(i => i.model === 'Cat6').map(i => [i.manufacturer ?? null, i.in_use_quantity]);
  assert.deepEqual(after, [[null, 0], ['Other', 1]]);
  assert.throws(() => assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', cableItemId: 'stock:missing' }), /not in the inventory/);
}));

test('an item\'s status: available, damaged or retired; in use follows its assignment', () => withWorld(w => {
  const t = item(w, 'AAA-1', 'T-AAA-1');
  setItemStatus(w.store, t.id, 'damaged');
  assert.equal(item(w, 'AAA-1', 'T-AAA-1').status, 'damaged');
  setItemStatus(w.store, t.id, 'available');
  assert.equal(item(w, 'AAA-1', 'T-AAA-1').status, 'available');
  assert.throws(() => setItemStatus(w.store, t.id, 'in-use'), /Assign the item to a connection/);
  assert.throws(() => setItemStatus(w.store, cables(w, 'AAA-1')!.id, 'damaged'), /Only individual items have a status/);
}));

test('assigning to a connection: one transceiver, adapter and cable each; a replacement releases the old one', () => withWorld(w => {
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', transceiverItemId: item(w, 'AAA-1', 'T-AAA-1').id, adapterItemId: item(w, 'AAA-1', 'A-AAA-1').id, cableItemId: cables(w, 'AAA-1')!.id });
  assert.deepEqual([item(w, 'AAA-1', 'T-AAA-1').status, item(w, 'AAA-1', 'A-AAA-1').status, cables(w, 'AAA-1')!.in_use_quantity], ['in-use', 'in-use', 1]);
  assert.equal(item(w, 'AAA-1', 'T-AAA-1').assigned_to.connection_interface, 'Ethernet 1/1');
  addInventory(w.store, { type: 'transceiver', model: 'QSFP-100G-LR4', serial_number: 'T-AAA-2' }, 'AAA-1');
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', transceiverItemId: item(w, 'AAA-1', 'T-AAA-2').id });
  assert.deepEqual([item(w, 'AAA-1', 'T-AAA-1').status, item(w, 'AAA-1', 'T-AAA-2').status, item(w, 'AAA-1', 'A-AAA-1').status], ['available', 'in-use', 'in-use']);
}));

test('an item assigned elsewhere, or more cables than are free, is refused; nothing of the change is kept', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' });
  const t = item(w, 'AAA-1', 'T-AAA-1').id;
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', transceiverItemId: t });
  const before = w.store.snapshot();
  assert.throws(() => assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 2/1', adapterItemId: item(w, 'AAA-1', 'A-AAA-1').id, transceiverItemId: t }), /already assigned to another connection/);
  assert.deepEqual(w.store.snapshot(), before, 'the adapter assigned first in the same change was undone too');
  // Cables assigned to a connection aren't free to move.
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', cableItemId: cables(w, 'AAA-1')!.id });
  assert.throws(() => moveInventory(w.store, cables(w, 'AAA-1')!.id, 'AAA-1', { to: 'warehouse', quantity: 5 }), /Only 4 unassigned pieces are left there; 5 requested/);
  assert.throws(() => assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 9/1', cableItemId: cables(w, 'AAA-1')!.id }), /Connection with interface Ethernet 9\/1 not found/);
}));

test('a damaged or retired item is refused and the connection keeps the one it has', () => withWorld(w => {
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', transceiverItemId: item(w, 'AAA-1', 'T-AAA-1').id });
  addInventory(w.store, { type: 'transceiver', model: 'QSFP-100G-LR4', serial_number: 'T-AAA-2' }, 'AAA-1');
  const t2 = item(w, 'AAA-1', 'T-AAA-2').id;
  for (const status of ['damaged', 'retired']) {
    setItemStatus(w.store, t2, status);
    assert.throws(() => assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', transceiverItemId: t2 }),
      (e: any) => e.statusCode === 409 && new RegExp(`marked ${status}`).test(e.message));
    assert.equal(item(w, 'AAA-1', 'T-AAA-1').status, 'in-use', 'the assigned one stays');
  }
  setItemStatus(w.store, t2, 'available');
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', transceiverItemId: t2 });
  assert.equal(item(w, 'AAA-1', 'T-AAA-2').status, 'in-use');
}));

test('ending a connection releases its inventory; installing one needs its inventory at the site', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' });
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 2/1', transceiverItemId: item(w, 'AAA-1', 'T-AAA-1').id });
  unassignPort(w.store, aaa, 'DIA-1', false);
  assert.equal(item(w, 'AAA-1', 'T-AAA-1').status, 'available');

  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' });
  // A planned connection may hold an item still in the warehouse; it has to arrive before the connection is installed.
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 2/1', transceiverItemId: item(w, null, 'T-WH-1').id });
  assert.throws(() => setConnectionStatus(w.store, aaa, 'Ethernet 2/1', 'installed'), /assigned inventory is not at this site; move it here first/);
}));

test('moving an item or cables between the warehouse and sites; an assigned item stays put', () => withWorld(w => {
  moveInventory(w.store, item(w, null, 'T-WH-1').id, null, { to: 'BBB-2' });
  assert.ok(item(w, 'BBB-2', 'T-WH-1'));
  moveInventory(w.store, cables(w, null)!.id, null, { to: 'AAA-1', quantity: 4 });
  assert.deepEqual([cables(w, null)!.total_quantity, cables(w, 'AAA-1')!.total_quantity], [6, 9]);
  assert.throws(() => moveInventory(w.store, cables(w, null)!.id, null, { to: 'AAA-1', quantity: 7 }), /Only 6 pieces are recorded there; 7 requested/);
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', transceiverItemId: item(w, 'AAA-1', 'T-AAA-1').id });
  assert.throws(() => moveInventory(w.store, item(w, 'AAA-1', 'T-AAA-1').id, 'AAA-1', { to: 'warehouse' }), /assigned to a connection; unassign it first/);
  assert.throws(() => moveInventory(w.store, item(w, 'BBB-2', 'T-WH-1').id, 'BBB-2', { to: 'BBB-2' }), /already there/);
}));

test('cables with none left at a location are not listed there; adding the model again brings them back', () => withWorld(w => {
  const stock = cables(w, null)!;
  moveInventory(w.store, stock.id, null, { to: 'AAA-1', quantity: stock.total_quantity });
  assert.equal(cables(w, null), undefined);
  addInventory(w.store, { type: 'cable', model: stock.model, total_quantity: 2 }, null);
  assert.deepEqual([cables(w, null)!.id, cables(w, null)!.total_quantity], [stock.id, 2]);
}));

test("a status change through the warehouse or a site's page is refused for an item that has moved away", async () => {
  await withWorldAsync(async w => {
    const server = http.createServer(createApp(w.store, {}, null));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
    const status = (path: string, value: string) => fetch(base + path, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: value }) }).then(r => r.status);
    try {
      addInventory(w.store, { type: 'transceiver', model: 'QSFP-100G-LR4', serial_number: 'W-1' }, null);
      const id = item(w, null, 'W-1').id;
      assert.equal(await status(`/warehouse/inventory/${id}/status`, 'damaged'), 200);
      moveInventory(w.store, id, null, { to: 'AAA-1' });
      assert.equal(await status(`/warehouse/inventory/${id}/status`, 'available'), 404);
      assert.equal(item(w, 'AAA-1', 'W-1').status, 'damaged', 'unchanged');
      assert.equal(await status(`/sites/BBB-2/inventory/${id}/status`, 'available'), 404);
      assert.equal(await status(`/sites/AAA-1/inventory/${id}/status`, 'available'), 200);
    } finally {
      server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    }
  });
});

test('a new database gets its warehouse with the first item added there', () => {
  const store = new CanonicalStore(':memory:');
  try {
    assert.equal(store.snapshot().inventoryLocations.length, 0);
    addInventory(store, { type: 'transceiver', model: 'QSFP-100G-LR4', serial_number: 'T-1' }, null);
    addInventory(store, { type: 'cable', model: 'LC/LC', total_quantity: 2 }, 'warehouse');
    const warehouses = store.snapshot().inventoryLocations.filter(l => l.kind === 'warehouse');
    assert.equal(warehouses.length, 1);
    assert.deepEqual(Object.values(inventoryItemsAt(loadModel(store), warehouses[0]!.id)).map(i => i.serial_number ?? i.model), ['T-1', 'LC/LC']);
  } finally { store.close(); }
});
