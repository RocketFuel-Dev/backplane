import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { errorHandler, notFoundHandler } from './middleware/errorHandlers';
import { requestValidation } from './middleware/validation';
import type { CanonicalStore } from './canonical/store';
import { createSiteRoutes } from './routes/sites';
import { createFiberRoutes } from './routes/fibers';
import { createConnectionRoutes } from './routes/connections';
import { createSystemRoutes } from './routes/system';
import { createWarehouseRoutes } from './routes/warehouse';
import { createSettingsRoutes } from './routes/settings';
import { createUserRoutes } from './routes/users';
import { createMonitoringRoutes } from './routes/monitoring';
import { createOutputRoutes, type OutputRouteDependencies } from './routes/outputs';
import { webAppRoutes } from './webApp';

/** The API, and the built web app if webDir names it (production: one server for both). */
export function createApp(store: CanonicalStore, outputDependencies: OutputRouteDependencies = {}, webDir: string | null = null): express.Express {
  const app = express();
  app.set('trust proxy', true);
  // No upgrade-insecure-requests: on a private network the app may be served over plain HTTP.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.use(morgan('dev'));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(requestValidation);

  app.get('/health', (_req, res) => {
    res.json({ status: 'healthy', timestamp: new Date().toISOString(), uptime: process.uptime() });
  });

  // Output generation owns short transactions so async PDF rendering never holds the global write lock.
  app.use('/api/outputs', createOutputRoutes(store, outputDependencies));

  // Each other change request is one transaction: committed just before a success response is sent, rolled back on
  // any error response, so a request that fails part-way leaves nothing behind. Handlers run synchronously.
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    try { store.openRequest(); } catch (error) { return next(error); }
    let open = true;
    const close = (commit: boolean) => { if (open) { open = false; store.closeRequest(commit); } };
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      try { close(res.statusCode < 400); }
      catch { res.status(500); return json({ success: false, error: 'DATABASE_ERROR', message: 'The change could not be saved; try again' }); }
      return json(body);
    };
    res.on('close', () => close(false));
    next();
  });

  app.use('/api/sites', createSiteRoutes(store));
  app.use('/api/fibers', createFiberRoutes(store));
  app.use('/api/connections', createConnectionRoutes(store));
  app.use('/api/system', createSystemRoutes(store));
  app.use('/api/warehouse', createWarehouseRoutes(store));
  app.use('/api', createSettingsRoutes(store));
  app.use('/api', createUserRoutes(store));
  app.use('/api/monitoring', createMonitoringRoutes(store));

  if (webDir) app.use(webAppRoutes(webDir));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
