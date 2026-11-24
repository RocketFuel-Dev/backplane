import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { storeWith } from './fixtures/build';
import { sample } from './fixtures/sample';
import { createOutputRoutes } from '../src/routes/outputs';
import { loadSecretKey } from '../src/secrets/crypto';
import { shutdownHtmlPdfBrowser } from '../src/outputs/renderHtmlPdf';

// Stored documents keep a marker in each secret slot; the download fills them in (never printed here).

test('secrets are filled in when a document is downloaded, never in the stored file', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'output-secrets-'));
  const keyFile = join(dir, 'secret.key');
  const previous = process.env.BACKPLANE_SECRET_KEY_FILE;
  process.env.BACKPLANE_SECRET_KEY_FILE = keyFile;
  loadSecretKey(keyFile, { create: true });
  const store = storeWith(sample, join(dir, 'test.sqlite'), keyFile);
  const app = express(); app.use(express.json()); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise<void>(done => { server.closeAllConnections(); server.close(async () => {
    await shutdownHtmlPdfBrowser();
    store.close(); rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.BACKPLANE_SECRET_KEY_FILE; else process.env.BACKPLANE_SECRET_KEY_FILE = previous;
    done();
  }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(async response => ({ status: response.status, body: await response.json() as any }));
  const siteId = store.snapshot().sites.find(s => s.code === 'ABC-XY1')!.id;

  // The config: complete (every secret is stored), markers in the stored file, values in the download.
  const config = await post('/api/outputs/config', { siteId });
  assert.equal(config.status, 201);
  assert.equal(config.body.data.status, 'completed');
  assert.ok(!config.body.data.issues.some((issue: any) => issue.category === 'missing-secret' || issue.category === 'secret-placeholder'));
  const file = config.body.data.files[0];
  assert.match(store.outputFile(config.body.data.id, file.id)!.content.toString('utf8'), /BACKPLANE_SECRET_REQUIRED__/);
  const downloaded = await fetch(base + file.url);
  assert.equal(downloaded.headers.get('cache-control'), 'no-store');
  const text = await downloaded.text();
  assert.ok(!text.includes('BACKPLANE_SECRET_REQUIRED__'), 'every secret slot is filled');
  assert.ok(/secret sha512 \$6\$/.test(text), 'account passwords are their hashes');

  // A runbook with the config appendix: the same as HTML, Markdown and PDF (the PDF is rendered again).
  const runbook = await post('/api/outputs/installation', { siteId, scope: 'installation-custom', sections: ['appendix-config'], formats: ['html', 'markdown', 'pdf'] });
  assert.equal(runbook.status, 201);
  for (const item of runbook.body.data.files) {
    const stored = store.outputFile(runbook.body.data.id, item.id)!.content;
    const served = Buffer.from((await (await fetch(base + item.url)).arrayBuffer()) as ArrayBuffer);
    if (item.format === 'pdf') { assert.ok(!served.equals(stored), 'the PDF is rendered again with the secrets'); continue; }
    assert.match(stored.toString('utf8'), /BACKPLANE_SECRET_REQUIRED__/, item.format);
    assert.ok(!served.toString('utf8').includes('BACKPLANE_SECRET_REQUIRED__'), `${item.format}: every secret slot is filled`);
  }
});
