import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import { asyncHandler, createNotFoundError } from '../middleware/errorHandlers';
import { loadModel } from '../views/model';
import { inventoryItemsAt } from '../views/sites';
import { addInventory, moveInventory, setItemStatus } from '../services/inventory';

/** Central warehouse inventory (the Warehouse page). */
export function createWarehouseRoutes(store: CanonicalStore): express.Router {
  const router = express.Router();

  router.get('/inventory', asyncHandler(async (_req: any, res: any) => {
    const m = loadModel(store);
    const warehouse = m.s.inventoryLocations.find(l => l.kind === 'warehouse');
    res.json({ success: true, data: warehouse ? inventoryItemsAt(m, warehouse.id) : {} });
  }));

  router.post('/inventory', asyncHandler(async (req: any, res: any) => {
    const id = addInventory(store, req.body ?? {}, null);
    const m = loadModel(store);
    const warehouse = m.s.inventoryLocations.find(l => l.kind === 'warehouse');
    res.status(201).json({ success: true, data: warehouse ? inventoryItemsAt(m, warehouse.id)[id] : null, message: 'Inventory item added' });
  }));

  router.patch('/inventory/:itemId/status', asyncHandler(async (req: any, res: any) => {
    // As on a site's inventory: only an item that is here (a stale page's item may have moved since).
    const m = loadModel(store);
    const warehouse = m.s.inventoryLocations.find(l => l.kind === 'warehouse');
    if (!warehouse || !(req.params.itemId in inventoryItemsAt(m, warehouse.id))) throw createNotFoundError('Inventory item in the warehouse', req.params.itemId);
    setItemStatus(store, req.params.itemId, String(req.body?.status ?? ''));
    res.json({ success: true, message: 'Inventory status updated' });
  }));

  router.post('/inventory/:itemId/move', asyncHandler(async (req: any, res: any) => {
    moveInventory(store, req.params.itemId, null, req.body ?? {});
    res.json({ success: true, message: 'Inventory moved' });
  }));

  return router;
}
