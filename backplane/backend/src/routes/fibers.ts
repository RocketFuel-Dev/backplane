import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import { asyncHandler, createNotFoundError } from '../middleware/errorHandlers';
import { validateSearch } from '../middleware/validation';
import { NETWORK_PROVIDERS } from '../../../shared/constants';
import { circuitId as resolveCircuit, loadModel, siteId as resolveSite, type Model } from '../views/model';
import { activeCircuitIds, fiberDeployment, fiberListItem } from '../views/fibers';
import { sitePatches, siteCircuitIds } from '../views/sites';
import { paginate } from '../views/list';
import { notYet } from './notYet';
import { archiveFiber, createFiber, updateFiber } from '../services/fibers';

export function requireCircuit(m: Model, code: string): string {
  const id = resolveCircuit(m, code);
  if (!id) throw createNotFoundError('Fiber deployment', code);
  return id;
}

export function createFiberRoutes(store: CanonicalStore): express.Router {
  const router = express.Router();

  router.get('/', validateSearch, asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    const { q, status, provider, type, site, unassigned } = req.query;
    let ids = activeCircuitIds(m);
    if (site) {
      res.set('Cache-Control', 'no-store');
      const siteId = resolveSite(m, String(site));
      if (!siteId) throw createNotFoundError('Site', String(site));
      ids = siteCircuitIds(m, siteId);
      if (unassigned === 'true') {
        // For the patch matrix: circuits at the site not yet patched there.
        const patched = new Set(sitePatches(m, siteId).map(p => m.s.endpoints.find(e => e.id === p.endpointId)?.circuitId));
        ids = ids.filter(id => !patched.has(id));
      }
    } else if (unassigned === 'true') {
      ids = ids.filter(id => !m.s.endpoints.some(e => e.circuitId === id && e.siteId));
    }
    let fibers = ids.map(id => fiberDeployment(m, id));
    if (q && String(q).trim()) {
      const t = String(q).toLowerCase().trim();
      fibers = fibers.filter(f => [f.id, f.metadata.name, f.metadata.provider, f.circuit.circuit_id, f.circuit.provider_reference]
        .some((v: unknown) => typeof v === 'string' && v.toLowerCase().includes(t)));
    }
    if (status) fibers = fibers.filter(f => f.metadata.status === status);
    if (provider) fibers = fibers.filter(f => f.metadata.provider === provider);
    if (type) fibers = fibers.filter(f => f.metadata.type === type);
    if (site && unassigned === 'true') return res.json({ success: true, data: fibers });

    const items = fibers.map(f => fiberListItem(m, ids.find(id => m.circuitCode.get(id) === f.id)!));
    const stats = {
      total: items.length,
      byStatus: Object.fromEntries(['active', 'pending', 'maintenance', 'decommissioned'].map(k => [k, items.filter(i => i.status === k).length])),
      byType: Object.fromEntries(['dia', 'wave', 'dzx'].map(k => [k, items.filter(i => i.type === k).length])),
      uniqueProviders: new Set(items.map(i => i.provider)).size,
    };
    res.json({ success: true, data: paginate(items, req.query, stats) });
  }));

  router.get('/providers', asyncHandler(async (_req: any, res: any) => {
    const m = loadModel(store);
    const used = [...new Set(m.s.circuitDetails.map(d => d.provider).filter((p): p is string => !!p))].sort();
    res.json({ success: true, data: [...new Set([...NETWORK_PROVIDERS.filter(p => p !== 'Other'), ...used])] });
  }));

  router.get('/:id', asyncHandler(async (req: any, res: any) => {
    const m = loadModel(store);
    res.json({ success: true, data: fiberDeployment(m, requireCircuit(m, req.params.id)) });
  }));

  router.post('/', asyncHandler(async (req: any, res: any) => {
    const id = createFiber(store, req.body ?? {});
    res.status(201).json({ success: true, data: fiberDeployment(loadModel(store), id), message: 'Fiber created successfully' });
  }));

  router.put('/:id', asyncHandler(async (req: any, res: any) => {
    const id = requireCircuit(loadModel(store), req.params.id);
    updateFiber(store, id, req.body ?? {});
    res.json({ success: true, data: fiberDeployment(loadModel(store), id), message: 'Fiber updated successfully' });
  }));

  // Fibers are archived, not deleted: hidden from lists but kept with their history.
  router.delete('/:id', asyncHandler(async (req: any, res: any) => {
    const id = requireCircuit(loadModel(store), req.params.id);
    archiveFiber(store, id, typeof req.query.reason === 'string' && req.query.reason.trim() ? req.query.reason.trim() : null);
    res.json({ success: true, message: 'Fiber archived' });
  }));

  return notYet(router);
}
