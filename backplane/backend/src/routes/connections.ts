import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import { notYet } from './notYet';
import { asyncHandler } from '../middleware/errorHandlers';
import { loadModel } from '../views/model';
import { requireSite } from './sites';
import { siteConnections } from '../views/sites';
import { setConnectionStatus } from '../services/patchMatrix';

export const CONNECTION_STATUS_OPTIONS = [
  { value: 'planned', label: 'Planned (Not Installed)', color: 'gray' },
  { value: 'installed', label: 'Installed', color: 'green' },
  { value: 'in-progress', label: 'Installation In Progress', color: 'yellow' },
  { value: 'decommissioned', label: 'Decommissioned', color: 'red' },
];

export function createConnectionRoutes(store: CanonicalStore): express.Router {
  const router = express.Router();
  router.get('/statuses', (_req, res) => { res.json({ success: true, data: CONNECTION_STATUS_OPTIONS }); });
  router.patch('/:siteId/:interface/status', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    const siteId = requireSite(m, req.params.siteId);
    const iface = req.params.interface; const status = String(req.body?.status ?? '');
    const deviceId = req.body?.deviceId ?? null;
    const before = siteConnections(m, siteId).find(c => c.switch_interface === iface && (!deviceId || c.device_id === deviceId));
    const hadItems = !!before?.assigned_inventory || (before?.segments ?? []).some((x: any) => Object.keys(x.assigned_inventory).length);
    setConnectionStatus(store, siteId, iface, status, deviceId);
    // As the legacy app did: setting an installed connection back releases its inventory.
    const unassignmentPerformed = before?.status === 'installed' && status !== 'installed' && hadItems;
    res.json({ success: true, data: { siteId: req.params.siteId, interface: iface, status, previousStatus: before?.status ?? null, unassignmentPerformed,
      message: unassignmentPerformed ? `Connection status updated to "${status}" and inventory unassigned` : 'Connection status updated successfully' } });
  }));
  return notYet(router);
}
