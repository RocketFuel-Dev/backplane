import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

/** The backend's folder (where its package.json is), from the source or from the build. */
export function backendRoot(): string {
  for (let dir = __dirname; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const manifest = path.join(dir, 'package.json');
    if (fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, 'utf8')).name === 'backplane-backend') return dir;
  }
  throw new Error('The backend folder was not found');
}

/** The built web app, frontend/dist, if it has been built. */
export function defaultWebDir(): string | null {
  const dir = path.resolve(backendRoot(), '../frontend/dist');
  return fs.existsSync(path.join(dir, 'index.html')) ? dir : null;
}

/**
 * Serves the built web app next to the API: its files, and index.html for every other page address (the app routes
 * in the browser). Addresses under /api and /health are left to the API.
 */
export function webAppRoutes(dir: string): express.Router {
  const router = express.Router();
  // Vite names these files by their content, so they can be cached for good.
  router.use('/assets', express.static(path.join(dir, 'assets'), { index: false, immutable: true, maxAge: '1y', fallthrough: false }));
  router.use(express.static(dir, { index: false }));
  const index = path.join(dir, 'index.html');
  router.get(/^\/(?!api(\/|$)|health$)/, (_req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(index); });
  return router;
}
