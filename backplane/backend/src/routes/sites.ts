import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import { asyncHandler, createNotFoundError } from '../middleware/errorHandlers';
import { validateSearch } from '../middleware/validation';
import { loadModel, siteId as resolveSite, type Model } from '../views/model';
import { deviceRecord, siteCircuitIds, siteConnections, siteDeployment, siteDevices, siteInventoryItems, siteListItem } from '../views/sites';
import { addDevice, installSiteDevice, removeSiteDevice, updateSiteDevice } from '../services/devices';
import { fiberDeployment } from '../views/fibers';
import { paginate } from '../views/list';
import { notYet } from './notYet';
import { createSite, saveOobConfig, updateSite } from '../services/sites';
import { assignPort, editConnection, patchForCircuit, setIpConfig, unassignPort } from '../services/patchMatrix';
import { connection } from '../views/sites';
import { createDiaValidationRoute } from './diaValidation';
import { addInventory, assignInventory, moveInventory, setItemStatus, unassignInventory } from '../services/inventory';

export function requireSite(m: Model, code: string): string {
  const id = resolveSite(m, code);
  if (!id) throw createNotFoundError('Site', code);
  return id;
}

/** Site-scoped inventory actions only touch items at that site. */
function requireItemAt(m: Model, siteId: string, itemId: string): void {
  if (!(itemId in siteInventoryItems(m, siteId))) throw createNotFoundError('Inventory item at this site', itemId);
}

export function createSiteRoutes(store: CanonicalStore): express.Router {
  const router = express.Router();

  router.get('/', validateSearch, asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    const { q, status, location, deviceModel } = req.query;
    let sites = m.s.sites.filter(s => !m.archived.has(s.id)).map(s => ({ item: siteListItem(m, s.id), site: siteDeployment(m, s.id) }));
    if (q && String(q).trim()) {
      const t = String(q).toLowerCase().trim();
      sites = sites.filter(({ site }) => [site.metadata.name, site.metadata.site_name, site.metadata.location, ...site.devices.flatMap((d: any) => [d.hostname, d.model]), site.id]
        .some((v: unknown) => typeof v === 'string' && v.toLowerCase().includes(t)));
    }
    if (status) sites = sites.filter(({ item }) => item.status === status);
    if (location) sites = sites.filter(({ item }) => String(item.location).toLowerCase().includes(String(location).toLowerCase()));
    if (deviceModel) sites = sites.filter(({ item }) => item.deviceModel === deviceModel);
    const items = sites.map(s => s.item);
    const stats = {
      total: items.length,
      byStatus: Object.fromEntries(['active', 'pending', 'maintenance', 'decommissioned'].map(k => [k, items.filter(i => i.status === k).length])),
      uniqueLocations: new Set(items.map(i => i.location)).size,
      totalConnections: items.reduce((sum, i) => sum + i.connectionCount, 0),
    };
    res.json({ success: true, data: paginate(items, req.query, stats) });
  }));

  router.get('/:id', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    res.json({ success: true, data: siteDeployment(m, requireSite(m, req.params.id)) });
  }));

  router.get('/:id/connections', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    res.json({ success: true, data: siteConnections(m, requireSite(m, req.params.id)) });
  }));

  router.get('/:id/fibers', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    const id = requireSite(m, req.params.id);
    res.json({ success: true, data: siteCircuitIds(m, id).map(c => fiberDeployment(m, c)) });
  }));

  router.get('/:siteId/inventory', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    res.json({ success: true, data: siteInventoryItems(m, requireSite(m, req.params.siteId)) });
  }));

  router.post('/', asyncHandler(async (req: any, res: any) => {
    const id = createSite(store, req.body ?? {});
    const m = loadModel(store);
    res.status(201).json({ success: true, data: siteDeployment(m, id), message: 'Site created successfully' });
  }));

  router.patch('/:id', asyncHandler(async (req: any, res: any) => {
    const id = requireSite(loadModel(store), req.params.id);
    updateSite(store, id, req.body ?? {});
    res.json({ success: true, data: siteDeployment(loadModel(store), id), message: 'Site updated successfully' });
  }));

  router.put('/:id/oob-config', asyncHandler(async (req: any, res: any) => {
    const id = requireSite(loadModel(store), req.params.id);
    saveOobConfig(store, id, req.body ?? {});
    const after = siteDeployment(loadModel(store), id);
    res.json({ success: true, data: { ipConfig: after.patch_matrix.connections.find((c: any) => c.connection_type === 'management_oob')?.ip_config ?? null, managementConfig: after.devices.find((d: any) => d.kind === 'switch')?.management ?? null }, message: 'OOB configuration updated successfully' });
  }));

  // The site's devices (Devices tab).
  const deviceResponse = (res: any, siteId: string, deviceId: string, message: string, status = 200) => {
    const m = loadModel(store);
    const entry = siteDevices(m, siteId).find(d => d.device.id === deviceId);
    res.status(status).json({ success: true, data: entry ? deviceRecord(m, entry) : null, message });
  };

  router.post('/:id/devices', asyncHandler(async (req: any, res: any) => {
    const id = requireSite(loadModel(store), req.params.id);
    deviceResponse(res, id, addDevice(store, id, req.body ?? {}), 'Device added', 201);
  }));

  router.put('/:id/devices/:deviceId', asyncHandler(async (req: any, res: any) => {
    const id = requireSite(loadModel(store), req.params.id);
    updateSiteDevice(store, id, req.params.deviceId, req.body ?? {});
    deviceResponse(res, id, req.params.deviceId, 'Device updated');
  }));

  router.post('/:id/devices/:deviceId/install', asyncHandler(async (req: any, res: any) => {
    const id = requireSite(loadModel(store), req.params.id);
    installSiteDevice(store, id, req.params.deviceId);
    deviceResponse(res, id, req.params.deviceId, 'Device installed');
  }));

  router.delete('/:id/devices/:deviceId', asyncHandler(async (req: any, res: any) => {
    const id = requireSite(loadModel(store), req.params.id);
    removeSiteDevice(store, id, req.params.deviceId);
    res.json({ success: true, data: null, message: 'Device removed from the site' });
  }));

  router.post('/:id/ports/assign', asyncHandler(async (req: any, res: any) => {
    const id = requireSite(loadModel(store), req.params.id);
    const patchId = assignPort(store, id, req.body ?? {});
    res.json({ success: true, data: connection(loadModel(store), patchId), message: 'Port assignment created successfully' });
  }));

  router.delete('/:id/ports/:fiberId/assign', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    const id = requireSite(m, req.params.id);
    const removed = siteConnections(m, id).find(c => c.fiber_ref === req.params.fiberId);   // the response includes it
    const message = unassignPort(store, id, req.params.fiberId, req.query.removeReference === 'true');
    res.json({ success: true, data: removed, message });
  }));

  router.put('/:id/connections/:interfaceName', asyncHandler(async (req: any, res: any) => {
    const id = requireSite(loadModel(store), req.params.id);
    const patchId = editConnection(store, id, req.params.interfaceName, req.body ?? {});
    res.json({ success: true, data: connection(loadModel(store), patchId), message: 'Connection updated successfully' });
  }));

  router.patch('/:id/patch-matrix/:fiberId', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    const id = requireSite(m, req.params.id);
    const patch = patchForCircuit(m, id, req.params.fiberId);
    setIpConfig(store, id, patch.id, req.body?.ip_config ?? {});
    res.json({ success: true, data: connection(loadModel(store), patch.id), message: 'Network configuration updated successfully' });
  }));

  router.put('/:id/dia-config', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    const id = requireSite(m, req.params.id);
    const { connectionId, ipConfig } = req.body ?? {};
    const dia = siteConnections(m, id).filter(c => c.connection_type === 'dia' && c.status !== 'decommissioned');
    const row = connectionId === 'primary' ? dia[0] : dia.find(c => c.fiber_ref === connectionId);
    if (!row) throw createNotFoundError('DIA connection', String(connectionId));
    setIpConfig(store, id, row.patch_id, ipConfig ?? {});
    res.json({ success: true, data: { connectionId, ipConfig: connection(loadModel(store), row.patch_id).ip_config ?? null }, message: 'DIA configuration updated successfully' });
  }));

  router.use(createDiaValidationRoute(store));

  router.post('/:siteId/inventory', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store); requireSite(m, req.params.siteId);
    const id = addInventory(store, req.body ?? {}, req.params.siteId);
    res.status(201).json({ success: true, data: siteInventoryItems(loadModel(store), requireSite(loadModel(store), req.params.siteId))[id], message: 'Inventory item added' });
  }));

  router.patch('/:siteId/inventory/:itemId/status', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    requireItemAt(m, requireSite(m, req.params.siteId), req.params.itemId);
    setItemStatus(store, req.params.itemId, String(req.body?.status ?? ''));
    res.json({ success: true, message: 'Inventory status updated' });
  }));

  router.post('/:siteId/inventory/assign', asyncHandler(async (req: any, res: any) => {
    requireSite(loadModel(store), req.params.siteId);
    assignInventory(store, req.params.siteId, req.body ?? {});
    res.json({ success: true, message: 'Inventory assigned to the connection' });
  }));

  router.delete('/:siteId/inventory/:itemId/unassign', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    requireItemAt(m, requireSite(m, req.params.siteId), req.params.itemId);
    unassignInventory(store, req.params.itemId);
    res.json({ success: true, message: 'Inventory unassigned' });
  }));

  router.post('/:siteId/inventory/:itemId/move', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    requireItemAt(m, requireSite(m, req.params.siteId), req.params.itemId);
    moveInventory(store, req.params.itemId, req.params.siteId, req.body ?? {});
    res.json({ success: true, message: 'Inventory moved' });
  }));

  return notYet(router);
}
