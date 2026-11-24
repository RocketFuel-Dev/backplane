import fs from 'node:fs';
import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import { asyncHandler } from '../middleware/errorHandlers';
import { loadModel } from '../views/model';
import { activeCircuitIds, fiberDeployment } from '../views/fibers';
import { siteDeployment } from '../views/sites';
import { countBy } from '../views/list';
import { notYet } from './notYet';

const VERSION = '1.0.0';

export function createSystemRoutes(store: CanonicalStore): express.Router {
  const router = express.Router();

  router.get('/status', asyncHandler(async (_req: any, res: any) => {
    const m = loadModel(store);
    const sites = m.s.sites.filter(s => !m.archived.has(s.id)).map(s => siteDeployment(m, s.id));
    const fibers = activeCircuitIds(m).map(id => fiberDeployment(m, id));
    // The database file changes on every write.
    let lastUpdated: string | null = null;
    try { lastUpdated = fs.statSync(store.filename).mtime.toISOString(); } catch { /* in-memory database */ }
    const statistics = {
      sites: { total: sites.length, byStatus: countBy(sites, s => s.metadata.status) },
      fibers: { total: fibers.length, byType: countBy(fibers, f => f.metadata.type), byProvider: countBy(fibers, f => f.metadata.provider) },
      lastUpdated,
      version: VERSION,
    };
    res.json({
      success: true,
      data: {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        version: VERSION,
        database: { connected: true, lastUpdated, version: VERSION },
        statistics,
      },
    });
  }));

  return notYet(router);
}
