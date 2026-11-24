import { createCircuit } from '../src/canonical/circuit-store';
import { createInventoryLocation } from '../src/canonical/physical-store';
import { moveAsset } from '../src/canonical/inventory-store';
import { change } from './fixtures/model';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fiber, storeWith } from './fixtures/build';
import { loadModel } from '../src/views/model';
import { activeCircuitIds } from '../src/views/fibers';
import { inventoryItemsAt } from '../src/views/sites';

test('fibers and inventory are listed in the order they were added', () => {
  // Names deliberately out of alphabetical order.
  const store = storeWith({
    fibers: [fiber('ZZZ-WAVE', 'wave', [], { metadata: { name: 'Last letter' } }), fiber('AAA-DZX', 'dzx', [], { metadata: { name: 'First letter' } }),
      fiber('MMM-DIA', 'dia', [], { metadata: { name: 'Middle' } })],
    stock: [{ item: { type: 'transceiver', model: 'QSFP-100G-LR4', serial_number: 'Z' } }, { item: { type: 'cable', model: 'LC/LC', total_quantity: 4 } },
      { item: { type: 'transceiver', model: 'QSFP-100G-LR4', serial_number: 'M' } }],
  });
  try {
    change(store, createCircuit, { type: 'wave', name: 'Added later' });
    const m = loadModel(store);
    assert.deepEqual(activeCircuitIds(m).map(id => m.s.circuits.find(c => c.id === id)!.name), ['Last letter', 'First letter', 'Middle', 'Added later']);

    const warehouse = store.snapshot().inventoryLocations.find(l => l.kind === 'warehouse')!.id;
    const serials = () => Object.values(inventoryItemsAt(loadModel(store), warehouse)).map(i => i.serial_number ?? i.model);
    assert.deepEqual(serials(), ['Z', 'LC/LC', 'M']);
    // An item that leaves and comes back goes to the end.
    const other = change(store, createInventoryLocation, { kind: 'warehouse', siteId: null, name: 'other' });
    const z = store.snapshot().assets.find(a => a.serial === 'Z')!;
    const move = (to: string) => change(store, moveAsset, { assetId: z.id, toLocationId: to, reason: 'moved' });
    move(other);
    assert.deepEqual(serials(), ['LC/LC', 'M']);
    move(warehouse);
    assert.deepEqual(serials(), ['LC/LC', 'M', 'Z']);
  } finally { store.close(); }
});
