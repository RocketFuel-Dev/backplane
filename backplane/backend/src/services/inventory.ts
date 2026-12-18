import type { CanonicalStore, Tx } from '../canonical/store';
import { createInventoryLocation, createPartModel, fillPartModelDetails, siteLocation as siteStockLocation } from '../canonical/physical-store';
import { createAsset, moveAsset, recordAssetCondition } from '../canonical/inventory-store';
import { addBulkStock, moveBulkStock, registerBulkStock } from '../canonical/bulk-stock-store';
import { assignInventory as assign, releaseInventory } from '../canonical/allocation-store';
import { AppError } from '../middleware/errorHandlers';
import { itemKind, splitModel } from '../canonical/part-models';
import { loadModel, siteId as resolveSite, type Model } from '../views/model';
import { connectionPath, sitePatches } from '../views/sites';
import { activePatchForInterface } from './patchMatrix';

/**
 * The inventory actions on the model. Individual items (transceivers, adapters, switches) are assets;
 * cables are counted stock, listed per location with the ID `stock:<stockId>`. Assigning an item to a connection
 * records it as in use there; unassigning releases it. Moving replaces shipments (deferred).
 */

type Raw = Record<string, any>;
const v = (x: unknown) => (x == null || String(x).trim() === '' ? null : String(x).trim());
const SPEC_KEYS = ['transceiver_specs', 'adapter_specs', 'device_specs', 'cable_specs'];

export function locationOf(m: Model, siteCode: string | null): string {
  if (!siteCode || siteCode.toLowerCase() === 'warehouse') {
    const warehouse = m.s.inventoryLocations.find(l => l.kind === 'warehouse');
    if (!warehouse) throw new AppError('There is no warehouse location', 500);
    return warehouse.id;
  }
  const siteId = resolveSite(m, siteCode);
  if (!siteId) throw new AppError(`Site ${siteCode} does not exist`, 404);
  return m.s.inventoryLocations.find(l => l.kind === 'site' && l.siteId === siteId)?.id ?? '';
}

/** A site's stock location, or (no site) the warehouse, created the first time something goes there. */
function locationFor(store: CanonicalStore, tx: Tx, siteCode: string | null): string {
  const m = loadModel(store);
  if (!siteCode || siteCode.toLowerCase() === 'warehouse') {
    return m.s.inventoryLocations.find(l => l.kind === 'warehouse')?.id ?? createInventoryLocation(tx, { kind: 'warehouse', siteId: null, name: 'Warehouse' });
  }
  return locationOf(m, siteCode) || siteStockLocation(tx, resolveSite(m, siteCode)!);
}

/** The item's part model, created if none fits. `fits` narrows which existing one may be used. */
function partModel(store: CanonicalStore, tx: Tx, item: Raw, fits: (partModelId: string) => boolean = () => true): string {
  const category = v(item.type) ?? 'transceiver';
  const { manufacturer, model } = splitModel(item.manufacturer, item.model, category);
  // A "device" is a converter when its model says so, other equipment otherwise.
  const kind = itemKind(category, model);
  const existing = loadModel(store).s.partModels.find(p => p.model === model && (p.manufacturer ?? null) === manufacturer && p.kind === kind && fits(p.id));
  const id = existing?.id ?? createPartModel(tx, { manufacturer, model, kind });
  fillPartModelDetails(tx, { partModelId: id, category, specs: SPEC_KEYS.map(k => item[k]).find(s => s && typeof s === 'object') ?? null });
  return id;
}

/** Adds an item, or a quantity of cables, at a site or (no site) the warehouse. */
export function addInventory(store: CanonicalStore, item: Raw, siteCode: string | null): string {
  if (!v(item.model)) throw new AppError('An item needs a model', 400);
  const cable = v(item.type) === 'cable';
  const quantity = cable ? Number(item.total_quantity ?? item.quantity ?? 1) : 1;
  if (cable && (!Number.isInteger(quantity) || quantity < 1)) throw new AppError('A cable quantity is a whole number of at least 1', 400);
  const change = { type: 'addInventory', payload: { site: siteCode ?? 'warehouse', type: v(item.type), manufacturer: v(item.manufacturer), model: v(item.model), serial: v(item.serial_number), quantity } };
  return store.write(change, tx => {
    const locationId = locationFor(store, tx, siteCode);
    const partNumber = v(item.part_number);
    const reason = 'Added in the app';
    const source = v(item.notes);
    if (cable) {
      // A model has one cable stock, so cables with another part number are a stock of their own (their own model).
      const stockOf = (partModelId: string) => loadModel(store).s.bulkStocks.find(s => s.partModelId === partModelId);
      // A stock without a part number is one of its own too: cables with a part number don't join it, nor it theirs.
      const partModelId = partModel(store, tx, item, id => { const stock = stockOf(id); return !stock || (stock.partNumber ?? null) === partNumber; });
      const stock = stockOf(partModelId);
      if (stock) addBulkStock(tx, { stockId: stock.id, locationId, quantity, reason, sourceReference: source });
      return `stock:${stock?.id ?? registerBulkStock(tx, { partModelId, unit: 'each', partNumber, locationId, quantity, reason, sourceReference: source })}`;
    }
    return createAsset(tx, { partModelId: partModel(store, tx, item), serial: v(item.serial_number), partNumber, locationId, reason, sourceReference: source });
  });
}

/** Marks an item available, damaged or retired. In use follows its assignment. */
export function setItemStatus(store: CanonicalStore, itemId: string, status: string): void {
  if (status === 'in-use' || status === 'reserved') throw new AppError('Assign the item to a connection to put it in use', 400);
  if (!['available', 'damaged', 'retired'].includes(status)) throw new AppError('Status must be available, damaged or retired', 400);
  store.write({ type: 'setItemStatus', payload: { itemId, status } }, tx => {
    if (!loadModel(store).s.assets.some(a => a.id === itemId)) throw new AppError('Only individual items have a status; cable quantities follow their assignments', 400);
    recordAssetCondition(tx, { assetId: itemId, condition: status === 'available' ? null : status });
  });
}

/** Assigns a transceiver, adapter and/or one cable to a connection, replacing what it had of the same kind. */
export function assignInventory(store: CanonicalStore, siteCode: string, body: Raw): void {
  const iface = v(body.connectionInterface);
  if (!iface) throw new AppError('Choose a connection', 400);
  const itemIds = [v(body.transceiverItemId), v(body.adapterItemId)].filter((x): x is string => !!x);
  // A cable is chosen by its stock, as the site's inventory lists it ("stock:<id>"): models can repeat.
  const cable = v(body.cableItemId);
  const deviceId = v(body.deviceId);
  // Through a converter, the segment the items are for (a patch of the connection); the device's otherwise.
  const segment = v(body.patchId);
  store.write({ type: 'assignInventory', payload: { site: siteCode, connectionInterface: iface, itemIds, cableItemId: cable } }, tx => {
    const locationId = locationFor(store, tx, siteCode);
    for (const assetId of itemIds) use(store, tx, siteCode, iface, deviceId, segment, locationId, { kind: 'asset', assetId });
    if (cable) {
      const stockId = cable.replace(/^stock:/, '');
      if (!loadModel(store).s.bulkStocks.some(s => s.id === stockId)) throw new AppError('That cable is not in the inventory', 404);
      use(store, tx, siteCode, iface, deviceId, segment, locationId, { kind: 'bulkStock', stockId });
    }
  });
}

function use(store: CanonicalStore, tx: Tx, siteCode: string, iface: string, deviceId: string | null, segment: string | null, locationId: string, resource: { kind: 'asset'; assetId: string } | { kind: 'bulkStock'; stockId: string }): void {
  const m = loadModel(store);
  const terminal = activePatchForInterface(m, resolveSite(m, siteCode)!, iface, deviceId);
  const patch = segment ? connectionPath(m, terminal, sitePatches(m, terminal.siteId)).find(p => p.id === segment) : terminal;
  if (!patch) throw new AppError('That segment is not part of this connection', 400);
  if (resource.kind === 'asset' && !m.s.assets.some(a => a.id === resource.assetId)) throw new AppError('Item not found', 404);
  // Checked in the change, so an item marked damaged or retired since the dialog was opened is refused (as the screens
  // read it: a condition starting with "damaged" or "retired"). Items already assigned keep their assignment.
  if (resource.kind === 'asset') {
    const condition = String(m.s.assets.find(a => a.id === resource.assetId)!.condition ?? '').trim();
    const unusable = /^(damaged|retired)/i.exec(condition)?.[1]?.toLowerCase();
    if (unusable) throw new AppError(`This item is marked ${unusable}; mark it available before assigning it`, 409);
  }
  const category = (assetId: string) => m.partModel.get(m.s.assets.find(a => a.id === assetId)?.partModelId ?? '')?.category;
  // One item of each kind per connection: release the one it replaces.
  const replaced = m.s.allocations.filter(a => a.target.kind === 'localPatch' && a.target.id === patch.id && a.state !== 'released' && (
    resource.kind === 'bulkStock' ? a.resource.kind === 'bulkStock'
      : a.resource.kind === 'asset' && (category(a.resource.assetId) === 'adapter') === (category(resource.assetId) === 'adapter')));
  for (const a of replaced) releaseInventory(tx, { allocationId: a.id });
  assign(tx, { patchId: patch.id, reason: 'Assigned to a connection in the app',
    resource: resource.kind === 'asset' ? resource : { kind: 'bulkStock', stockId: resource.stockId, locationId, quantity: 1 } });
}

/** Moves an item, or a quantity of cables, to the warehouse or another site. */
export function moveInventory(store: CanonicalStore, itemId: string, fromSite: string | null, body: Raw): void {
  const to = v(body.to);
  if (!to) throw new AppError('Choose where to move it: the warehouse or a site ID', 400);
  const quantity = Number(body.quantity ?? 1);
  const reason = v(body.reason) ?? 'Moved in the app';
  store.write({ type: 'moveInventory', payload: { itemId, from: fromSite ?? 'warehouse', to, quantity: itemId.startsWith('stock:') ? quantity : undefined } }, tx => {
    const toLocationId = locationFor(store, tx, to.toLowerCase() === 'warehouse' ? null : to);
    const m = loadModel(store);
    const fromLocationId = locationOf(m, fromSite);
    if (fromLocationId === toLocationId) throw new AppError('It is already there', 400);
    if (itemId.startsWith('stock:')) {
      const stock = m.s.bulkStocks.find(s => s.id === itemId.slice('stock:'.length));
      if (!stock) throw new AppError('Item not found', 404);
      if (!Number.isInteger(quantity) || quantity < 1) throw new AppError('The quantity is a whole number of at least 1', 400);
      moveBulkStock(tx, { stockId: stock.id, fromLocationId, toLocationId, quantity, reason, sourceReference: null });
      return;
    }
    const asset = m.s.assets.find(a => a.id === itemId);
    if (!asset) throw new AppError('Item not found', 404);
    if (asset.locationId !== fromLocationId) throw new AppError('This item is not at the place it is being moved from; reload and try again', 409);
    moveAsset(tx, { assetId: asset.id, toLocationId, reason });
  });
}
