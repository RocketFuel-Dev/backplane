import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import express from 'express';
import { CanonicalStore } from '../src/canonical/store';
import { createSchema } from '../src/canonical/schema';
import { createOutputRoutes } from '../src/routes/outputs';
import { site, storeWith } from './fixtures/build';
import type { SiteOutputView } from '../../shared/outputView';

const inDir = (run: (dir: string) => void): void => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'output-history-'));
  try { run(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};
const inDirAsync = async (run: (dir: string) => Promise<void>): Promise<void> => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'output-history-'));
  try { await run(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};
const source = (siteId = 'site-a', name = 'Original site'): SiteOutputView => ({
  version: 5, source: { siteId }, organization: { legalName: null, shortName: null, address: null, primaryContact: null, signatory: null },
  site: { name, code: null, displayName: null, location: null, rackLocation: null, rackDimensions: null, deployedDate: null, status: null },
  facility: { provider: null, facilityId: null, address: null, cage: null, cabinet: null, demarcPanel: null }, power: null, device: null,
  panels: [], connections: [], connectionDiagnostics: [], circuits: [], management: { type: 'unknown', routerIp: null, oob: null },
  settings: { accounts: [], allowlist: null, snmp: null, syslog: null }, inventory: [],
} as SiteOutputView);
const pending = (store: CanonicalStore, id: string, at: string, view = source()) => store.transaction(() => store.createOutputGeneration({
  id, kind: 'config', siteId: view.source.siteId, siteName: view.site.name, circuitId: null, scope: null,
  formats: ['txt'], options: {}, source: view, templateVersion: 'config@1', profileVersion: null, createdAt: at,
}));

test('v20 upgrades v19 atomically and a colliding migration leaves neither marker nor second table', () => inDir(dir => {
  const upgrade = path.join(dir, 'upgrade.sqlite');
  const db = new DatabaseSync(upgrade);
  db.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  createSchema(db); db.prepare('INSERT INTO schema_migrations VALUES (19, ?)').run('then'); db.close();
  new CanonicalStore(upgrade).close();
  const upgraded = new DatabaseSync(upgrade);
  assert.deepEqual(upgraded.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(row => row.version), [19, 20, 21, 22, 23, 24, 25, 26, 27]);
  upgraded.close();

  const collision = path.join(dir, 'collision.sqlite');
  const bad = new DatabaseSync(collision);
  bad.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  createSchema(bad); bad.prepare('INSERT INTO schema_migrations VALUES (19, ?)').run('then');
  bad.exec('CREATE TABLE output_generations (collision TEXT)'); bad.close();
  assert.throws(() => new CanonicalStore(collision), /already exists/);
  const after = new DatabaseSync(collision);
  assert.deepEqual(after.prepare('SELECT version FROM schema_migrations').all().map(row => row.version), [19]);
  assert.equal(after.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='output_files'").get()!.n, 0);
  after.close();
}));

test('a document generated before the import was removed, with the imported file\'s hash, still reads', () => inDir(dir => {
  const store = new CanonicalStore(path.join(dir, 'history.sqlite'));
  try {
    const at = '2026-10-14T00:00:00.000Z';
    const old = { ...source(), source: { siteId: 'site-a', legacySha256: 'a'.repeat(64) } } as SiteOutputView;
    pending(store, 'old', at, old);
    store.transaction(() => store.finalizeOutputGeneration('old', 'completed', [], [{ id: 'file-a', format: 'txt', filename: 'old.txt', content: Buffer.from('x') }], at));
    assert.equal(store.outputGeneration('old', true)!.source!.source.siteId, 'site-a');
  } finally { store.close(); }
}));

test('source and artifact bytes survive reopen without entering change_log, and pending rows recover safely', () => inDir(dir => {
  const file = path.join(dir, 'history.sqlite'); const at = '2026-10-14T00:00:00.000Z';
  let store = new CanonicalStore(file); const before = store.changeLog().length;
  const captured = source(); pending(store, 'done', at, captured);
  const bytes = Buffer.from('placeholder-only output\n');
  store.transaction(() => store.finalizeOutputGeneration('done', 'incomplete', [{ category: 'missing-data', field: 'device', message: 'Device is missing' }],
    [{ id: 'file-a', format: 'txt', filename: 'safe-config.txt', content: bytes }], at));
  pending(store, 'pending', at, source('site-b', 'Pending site'));
  assert.equal(store.changeLog().length, before);
  captured.site.name = 'mutated after capture';
  store.close();

  store = new CanonicalStore(file);
  assert.equal(store.outputGeneration('pending')!.status, 'pending', 'opening the database alone recovers nothing');
  store.recoverInterruptedOutputGenerations();
  const done = store.outputGeneration('done', true)!;
  assert.equal(done.source!.site.name, 'Original site');
  assert.equal(store.outputFile('done', 'file-a')!.content.toString(), bytes.toString());
  assert.equal(done.files[0]!.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(store.outputGeneration('pending')!.status, 'failed');
  assert.deepEqual(store.outputGeneration('pending')!.error, { code: 'GENERATION_INTERRUPTED', message: 'Output generation was interrupted' });
  assert.equal(store.changeLog().length, before);
  store.close();
}));

test('files delete individually with generation pairing while the generation and source remain', () => inDir(dir => {
  const store = new CanonicalStore(path.join(dir, 'delete.sqlite')); const at = '2026-10-14T00:00:00.000Z';
  for (const id of ['one', 'two']) {
    pending(store, id, at);
    store.transaction(() => store.finalizeOutputGeneration(id, 'completed', [],
      [{ id: `file-${id}`, format: 'txt', filename: `${id}.txt`, content: Buffer.from(id) }], at));
  }
  assert.equal(store.transaction(() => store.deleteOutputFile('one', 'file-two')), false, 'wrong generation/file pairing');
  assert.equal(store.transaction(() => store.deleteOutputFile('one', 'missing')), false);
  assert.equal(store.transaction(() => store.deleteOutputFile('one', 'file-one')), true);
  const retained = store.outputGeneration('one', true)!;
  assert.deepEqual(retained.files, []); assert.ok(retained.source); assert.equal(retained.status, 'completed');
  assert.equal(store.outputGeneration('two')!.files.length, 1);
  store.close();
}));

test('history API is metadata-only, verifies artifacts, and deletes only the paired file', async t => {
  const store = new CanonicalStore(':memory:'); const at = '2026-10-14T00:00:00.000Z';
  for (const id of ['older', 'newer']) {
    const created = id === 'older' ? at : '2026-10-14T00:01:00.000Z';
    pending(store, id, created);
    store.transaction(() => store.finalizeOutputGeneration(id, 'completed', [],
      [{ id: `file-${id}`, format: 'txt', filename: `${id}.txt`, content: Buffer.from(`bytes-${id}`) }], created));
  }
  const app = express(); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs`;
  const list = await fetch(base).then(response => response.json()) as any;
  assert.deepEqual(list.data.items.map((item: any) => item.id), ['newer', 'older']);
  assert.equal(list.data.nextCursor, null);
  assert.equal(JSON.stringify(list).includes('sourceRevision'), false);
  assert.deepEqual(
    { sourceVersion: list.data.items[0].sourceVersion, templateVersion: list.data.items[0].templateVersion, profileVersion: list.data.items[0].profileVersion },
    { sourceVersion: 5, templateVersion: 'config@1', profileVersion: null },
  );
  assert.deepEqual(Object.keys(list.data.items[0].files[0]).sort(), ['filename', 'format', 'id', 'mimeType', 'sha256', 'size', 'url'].sort());
  const captured = await fetch(`${base}/older/source`).then(response => response.json()) as any;
  assert.equal(captured.data.view.site.name, 'Original site');
  assert.equal(captured.data.sha256.length, 64);
  assert.deepEqual(Object.keys(captured.data).sort(), ['options', 'profileVersion', 'sha256', 'sourceVersion', 'templateVersion', 'view'].sort());
  assert.equal((await fetch(`${base}/older/files/file-newer`, { method: 'DELETE' })).status, 404);
  assert.equal((await fetch(`${base}/older/files/missing`, { method: 'DELETE' })).status, 404);
  assert.equal((await fetch(`${base}/older/files/file-older`, { method: 'DELETE' })).status, 200);
  const retained = await fetch(`${base}/older`).then(response => response.json()) as any;
  assert.deepEqual(retained.data.files, []);
  assert.equal((await fetch(`${base}/older/source`)).status, 200);

  store.write({ type: 'testFixture', payload: {} }, ({ db }) => db.prepare("UPDATE output_files SET sha256 = ? WHERE id = 'file-newer'").run('0'.repeat(64)));
  const corrupt = await fetch(`${base}/newer/files/file-newer`);
  assert.equal(corrupt.status, 500); assert.equal(corrupt.headers.get('content-type')?.startsWith('application/json'), true);
  assert.equal((await corrupt.json() as any).code, 'ARTIFACT_CORRUPT');
});

test('config endpoint persists placeholder-only TXT history', async t => {
  const store = storeWith({ sites: [site('AAA', 'AAA Site', { devices: [{ kind: 'switch', hostname: 'AAA-SW1', model: 'Arista 7280CR3A-32S' }] })] });
  const siteId = store.snapshot().sites[0]!.id;
  const app = express(); app.use(express.json()); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  const response = await fetch(`${base}/api/outputs/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ siteId }) });
  const body = await response.json() as any;
  assert.equal(response.status, 201); assert.equal(body.data.kind, 'config'); assert.equal(body.data.status, 'incomplete');
  assert.deepEqual(
    { sourceVersion: body.data.sourceVersion, templateVersion: body.data.templateVersion, profileVersion: body.data.profileVersion },
    { sourceVersion: 5, templateVersion: 'config@1', profileVersion: 'arista-7280cr3a-32s-physical@1' },
  );
  assert.deepEqual(body.data.formats, ['txt']); assert.equal(body.data.files[0].mimeType, 'text/plain; charset=utf-8');
  const text = await fetch(base + body.data.files[0].url).then(download => download.text());
  assert.match(text, /BACKPLANE_(?:SECRET_REQUIRED|MISSING)/); assert.doesNotMatch(text, /secret sha512 \$6\$/);
});

test('history pagination is bounded, deterministic, scoped, strict, and does not read BLOB content', async t => {
  const store = new CanonicalStore(':memory:'); const at = '2026-10-14T00:00:00.000Z';
  for (let index = 124; index >= 0; index -= 1) {
    const id = `generation-${String(index).padStart(3, '0')}`; const view = source(index % 2 === 0 ? 'site-a' : 'site-b');
    pending(store, id, at, view);
    store.transaction(() => store.finalizeOutputGeneration(id, 'completed', [], [
      { id: `file-${id}`, format: 'txt', filename: `${id}.txt`, content: Buffer.alloc(index === 124 ? 1024 * 1024 : 1, 65) },
    ], at));
  }
  const database = (store as unknown as { db: { setAuthorizer?: (callback: ((action: number, table: string, column: string) => number) | null) => void } }).db;
  assert.equal(typeof database.setAuthorizer, 'function', 'the regression must make BLOB-column reads observable');
  database.setAuthorizer!((action, table, column) => action === 20 && table === 'output_files' && column === 'content' ? 1 : 0);
  const app = express(); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs`;
  const firstResponse = await fetch(`${base}?limit=100`); const first = await firstResponse.json() as any;
  assert.equal(firstResponse.status, 200); assert.equal(first.data.items.length, 100);
  assert.equal(first.data.items[0].id, 'generation-124'); assert.equal(first.data.items[99].id, 'generation-025');
  assert.equal(first.data.nextCursor, 'generation-025');
  const second = await fetch(`${base}?limit=100&cursor=${first.data.nextCursor}`).then(response => response.json()) as any;
  assert.equal(second.data.items.length, 25); assert.equal(second.data.items[0].id, 'generation-024');
  assert.equal(second.data.items[24].id, 'generation-000'); assert.equal(second.data.nextCursor, null);
  assert.equal(new Set([...first.data.items, ...second.data.items].map((item: any) => item.id)).size, 125);
  const site = await fetch(`${base}?siteId=site-a&limit=2`).then(response => response.json()) as any;
  assert.deepEqual(site.data.items.map((item: any) => item.id), ['generation-124', 'generation-122']);
  assert.equal((await fetch(`${base}?siteId=site-b&cursor=${site.data.nextCursor}`)).status, 400);
  for (const query of ['limit=', 'limit=01', 'limit=0', 'limit=101', 'limit=1.0', 'limit=1&limit=2', 'siteId=', 'siteId=a&siteId=b', 'cursor=', 'cursor=missing', 'unknown=x']) {
    const response = await fetch(`${base}?${query}`); assert.equal(response.status, 400, query);
    assert.equal((await response.json() as any).code, 'INVALID_REQUEST', query);
  }
  database.setAuthorizer!(null);
});

test('history list reads stay bounded to the page, lookahead row, and their file metadata', async t => {
  const store = new CanonicalStore(':memory:');
  const add = (siteId: string, id: string, second: number) => {
    const at = new Date(Date.UTC(2026, 9, 14, 0, 0, second)).toISOString();
    pending(store, id, at, source(siteId, siteId));
    store.transaction(() => store.finalizeOutputGeneration(id, 'completed', [],
      [{ id: `file-${id}`, format: 'txt', filename: `${id}.txt`, content: Buffer.from(id) }], at));
  };
  for (let index = 0; index < 125; index += 1) add('site-unrelated', `unrelated-${String(index).padStart(3, '0')}`, index + 20);
  for (const siteId of ['site-generation', 'site-file']) {
    for (let index = 0; index < 4; index += 1) add(siteId, `${siteId}-${index}`, index);
  }
  for (const siteId of ['site-generation-lookahead', 'site-file-lookahead']) {
    for (let index = 0; index < 3; index += 1) add(siteId, `${siteId}-${index}`, index + 5);
  }
  const mutate = (sql: string) => store.write({ type: 'testFixture', payload: {} }, ({ db }) => {
    db.exec('PRAGMA ignore_check_constraints = ON'); try { db.exec(sql); } finally { db.exec('PRAGMA ignore_check_constraints = OFF'); }
  });
  mutate("UPDATE output_generations SET updated_at = 'undisclosed-generation-canary' WHERE id = 'site-generation-0';");
  mutate("UPDATE output_files SET created_at = 'undisclosed-file-canary' WHERE id = 'file-site-file-0';");
  mutate("UPDATE output_generations SET updated_at = 'lookahead-generation-canary' WHERE id = 'site-generation-lookahead-0';");
  mutate("UPDATE output_files SET created_at = 'lookahead-file-canary' WHERE id = 'file-site-file-lookahead-0';");

  const app = express(); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs`;

  const firstResponse = await fetch(`${base}?siteId=site-generation&limit=2`); const firstBody = await firstResponse.json() as any;
  assert.equal(firstResponse.status, 200, 'an undisclosed fourth row must not be audited by a three-row bounded query');
  assert.deepEqual(firstBody.data.items.map((item: any) => item.id), ['site-generation-3', 'site-generation-2']);
  assert.equal(firstBody.data.nextCursor, 'site-generation-2');
  const selectedGeneration = await fetch(`${base}?siteId=site-generation&limit=2&cursor=${firstBody.data.nextCursor}`);
  const selectedGenerationText = await selectedGeneration.text();
  assert.equal(selectedGeneration.status, 500); assert.equal(JSON.parse(selectedGenerationText).code, 'HISTORY_CORRUPT');
  assert.equal(selectedGenerationText.includes('undisclosed-generation-canary'), false);

  const firstFileResponse = await fetch(`${base}?siteId=site-file&limit=2`); const firstFileBody = await firstFileResponse.json() as any;
  assert.equal(firstFileResponse.status, 200, 'file metadata outside the bounded row set must not be audited');
  const selectedFile = await fetch(`${base}?siteId=site-file&limit=2&cursor=${firstFileBody.data.nextCursor}`);
  const selectedFileText = await selectedFile.text();
  assert.equal(selectedFile.status, 500); assert.equal(JSON.parse(selectedFileText).code, 'HISTORY_CORRUPT');
  assert.equal(selectedFileText.includes('undisclosed-file-canary'), false);

  const lookaheadCases: [string, string][] = [
    ['site-generation-lookahead', 'lookahead-generation-canary'],
    ['site-file-lookahead', 'lookahead-file-canary'],
  ];
  for (const [siteId, canary] of lookaheadCases) {
    const response = await fetch(`${base}?siteId=${siteId}&limit=2`); const text = await response.text();
    assert.equal(response.status, 500, `${siteId} corrupt limit+1 row`);
    assert.equal(JSON.parse(text).code, 'HISTORY_CORRUPT'); assert.equal(text.includes(canary), false);
  }
});

test('history reads fail closed for source, metadata, status, option, issue, format and MIME corruption', async t => {
  const store = new CanonicalStore(':memory:'); const at = '2026-10-14T00:00:00.000Z';
  const make = (id: string) => { pending(store, id, at); store.transaction(() => store.finalizeOutputGeneration(id, 'completed', [],
    [{ id: `file-${id}`, format: 'txt', filename: `${id}.txt`, content: Buffer.from(id) }], at)); };
  for (const id of ['shape', 'secret', 'digest', 'version', 'metadata', 'status', 'options', 'issues', 'format', 'mime']) make(id);
  const mutate = (sql: string, ...params: string[]) => store.write({ type: 'testFixture', payload: {} }, ({ db }) => {
    db.exec('PRAGMA ignore_check_constraints = ON'); try { db.prepare(sql).run(...params); } finally { db.exec('PRAGMA ignore_check_constraints = OFF'); }
  });
  mutate("UPDATE output_generations SET source_view = ? WHERE id = 'shape'", JSON.stringify({ version: 5 }));
  const injected = JSON.stringify({ ...source(), password: 'must-not-leak' });
  mutate("UPDATE output_generations SET source_view = ?, source_revision = ? WHERE id = 'secret'", injected, createHash('sha256').update(injected).digest('hex'));
  mutate("UPDATE output_generations SET source_view = replace(source_view, 'Original site', 'Changed site') WHERE id = 'digest'");
  mutate("UPDATE output_generations SET source_version = 4 WHERE id = 'version'");
  mutate("UPDATE output_generations SET site_name = '' WHERE id = 'metadata'");
  mutate("UPDATE output_generations SET status = 'mystery' WHERE id = 'status'");
  mutate("UPDATE output_generations SET options = '[]' WHERE id = 'options'");
  mutate("UPDATE output_generations SET issues = '[{\"message\":1}]' WHERE id = 'issues'");
  mutate("UPDATE output_files SET format = 'zip' WHERE generation_id = 'format'");
  mutate("UPDATE output_files SET mime_type = 'text/evil' WHERE generation_id = 'mime'");
  const app = express(); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs`;
  for (const id of ['shape', 'secret', 'digest', 'version']) {
    const response = await fetch(`${base}/${id}/source`); const body = await response.json() as any;
    assert.equal(response.status, 500, id); assert.equal(body.code, 'HISTORY_CORRUPT', id); assert.equal(JSON.stringify(body).includes('password'), false);
  }
  for (const id of ['metadata', 'status', 'options', 'issues', 'format', 'mime']) {
    const response = await fetch(`${base}/${id}`); assert.equal(response.status, 500, id);
    assert.equal((await response.json() as any).code, 'HISTORY_CORRUPT', id);
  }
});

test('history reads reject valid-shape failure and issue tampering plus malformed audit timestamps', async t => {
  const store = new CanonicalStore(':memory:'); const at = '2026-10-14T00:00:00.000Z';
  const complete = (id: string, issue: unknown[] = []) => {
    pending(store, id, at, source(`site-${id}`, `Site ${id}`));
    store.transaction(() => store.finalizeOutputGeneration(id, issue.length ? 'incomplete' : 'completed', issue,
      [{ id: `file-${id}`, format: 'txt', filename: `${id}.txt`, content: Buffer.from(id) }], at));
  };
  pending(store, 'error-message', at, source('site-error-message', 'Error site'));
  store.transaction(() => store.failOutputGeneration('error-message', 'GENERATION_FAILED', 'Config output generation failed', [], at));
  complete('issues', [{ category: 'missing-data', field: 'device', message: 'Device is missing' }]);
  for (const id of ['generation-created', 'generation-completed', 'generation-updated', 'file-created']) complete(id);
  const mutate = (sql: string, ...params: string[]) => store.write({ type: 'testFixture', payload: {} }, ({ db }) => {
    db.exec('PRAGMA ignore_check_constraints = ON'); try { db.prepare(sql).run(...params); } finally { db.exec('PRAGMA ignore_check_constraints = OFF'); }
  });
  mutate("UPDATE output_generations SET error_message = ? WHERE id = 'error-message'", '/srv/private/database.sqlite SQL SELECT secret_token');
  mutate("UPDATE output_generations SET issues = ? WHERE id = 'issues'",
    JSON.stringify([{ category: 'missing-data', field: 'request_token', message: 'renderer-issue-token-canary' }]));
  mutate("UPDATE output_generations SET created_at = ? WHERE id = 'generation-created'", 'created-at-token-canary');
  mutate("UPDATE output_generations SET completed_at = ? WHERE id = 'generation-completed'", 'completed-at-token-canary');
  mutate("UPDATE output_generations SET updated_at = ? WHERE id = 'generation-updated'", 'updated-at-token-canary');
  mutate("UPDATE output_files SET created_at = ? WHERE generation_id = 'file-created'", 'file-created-at-token-canary');

  const app = express(); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs`;
  const corruptions = [
    { id: 'error-message', canary: 'secret_token', download: false },
    { id: 'issues', canary: 'renderer-issue-token-canary', download: true },
    { id: 'generation-created', canary: 'created-at-token-canary', download: true },
    { id: 'generation-completed', canary: 'completed-at-token-canary', download: true },
    { id: 'generation-updated', canary: 'updated-at-token-canary', download: true },
    { id: 'file-created', canary: 'file-created-at-token-canary', download: true },
  ];
  for (const { id, canary, download } of corruptions) {
    const urls = [`${base}?siteId=site-${id}`, `${base}/${id}`, `${base}/${id}/source`,
      ...(id === 'generation-created' ? [`${base}?siteId=site-${id}&cursor=${id}`] : []),
      ...(download ? [`${base}/${id}/files/file-${id}`] : [])];
    for (const url of urls) {
      const response = await fetch(url); const headers = JSON.stringify(Object.fromEntries(response.headers)); const body = await response.text();
      assert.equal(response.status, 500, url); assert.equal(JSON.parse(body).code, 'HISTORY_CORRUPT', url);
      assert.equal(`${headers}${body}`.includes(canary), false, url);
    }
  }
});

test('history reads reject asymmetric persisted error fields before metadata or artifact disclosure', async t => {
  const store = new CanonicalStore(':memory:'); const at = '2026-10-14T00:00:00.000Z';
  const cases = [
    { id: 'orphan-error-message', canary: 'orphan-error-message-canary',
      sql: "UPDATE output_generations SET error_message = ? WHERE id = 'orphan-error-message'" },
    { id: 'orphan-error-code', canary: 'GENERATION_FAILED',
      sql: "UPDATE output_generations SET error_code = ?, error_message = NULL WHERE id = 'orphan-error-code'" },
  ];
  for (const { id } of cases) {
    pending(store, id, at, source(`site-${id}`, `Site ${id}`));
    store.transaction(() => store.finalizeOutputGeneration(id, 'completed', [],
      [{ id: `file-${id}`, format: 'txt', filename: `${id}.txt`, content: Buffer.from(`artifact-bytes-${id}`) }], at));
  }
  for (const { sql, canary } of cases) {
    store.write({ type: 'testFixture', payload: {} }, ({ db }) => {
      db.exec('PRAGMA ignore_check_constraints = ON');
      try { db.prepare(sql).run(canary); } finally { db.exec('PRAGMA ignore_check_constraints = OFF'); }
    });
  }

  const app = express(); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs`;
  for (const { id, canary } of cases) {
    const urls = [`${base}?siteId=site-${id}`, `${base}?siteId=site-${id}&cursor=${id}`,
      `${base}/${id}`, `${base}/${id}/source`, `${base}/${id}/files/file-${id}`];
    for (const url of urls) {
      const response = await fetch(url); const text = await response.text();
      const disclosed = `${JSON.stringify(Object.fromEntries(response.headers))}${text}`;
      assert.equal(response.status, 500, url); assert.equal(JSON.parse(text).code, 'HISTORY_CORRUPT', url);
      assert.equal(disclosed.includes(canary), false, url); assert.equal(disclosed.includes(`artifact-bytes-${id}`), false, url);
    }
  }
});

test('storage failure distinguishes a durable failed generation from an unrecorded fallback', async () => {
  const run = async (failRecording: boolean) => {
    const store = storeWith({ sites: [site('AAA', 'AAA Site', { devices: [{ kind: 'switch', hostname: 'AAA-SW1', model: 'Arista 7280CR3A-32S' }] })] });
    const siteId = store.snapshot().sites[0]!.id;
    store.finalizeOutputGeneration = () => { throw new Error('injected finalization failure'); };
    if (failRecording) store.failOutputGeneration = () => { throw new Error('injected transition failure'); };
    const app = express(); app.use(express.json()); app.use('/api/outputs', createOutputRoutes(store));
    const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const response = await fetch(`http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs/config`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ siteId }),
    });
    const body = await response.json() as any;
    await new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => error ? reject(error) : resolve()); });
    const rows = store.outputGenerations(undefined, 50, undefined).items; store.close(); return { response, body, rows };
  };
  const recorded = await run(false);
  assert.equal(recorded.response.status, 500); assert.equal(recorded.body.code, 'HISTORY_STORAGE_FAILED');
  assert.equal(recorded.body.data.status, 'failed'); assert.deepEqual(recorded.body.data.files, []);
  assert.equal(recorded.rows.length, 1); assert.equal(recorded.rows[0]!.status, 'failed');
  const unrecorded = await run(true);
  assert.equal(unrecorded.response.status, 500); assert.equal(unrecorded.body.code, 'HISTORY_STORAGE_FAILED');
  assert.equal('data' in unrecorded.body, false); assert.equal(unrecorded.rows.length, 1); assert.equal(unrecorded.rows[0]!.status, 'pending');
});

test('source-builder failures retain sanitized source-less history for every output route across reopen', async () => inDirAsync(async dir => {
  const file = path.join(dir, 'source-failures.sqlite'); let store = new CanonicalStore(file);
  const siteId = 'site-source-failure'; const circuitId = 'circuit-source-failure';
  const snapshot = {
    sites: [{ id: siteId, name: 'Safe failure site' }], circuits: [{ id: circuitId }], archivedRecords: [],
    devices: [{ id: 'device-source-failure' }],
    deviceInstallations: [{ deviceId: 'device-source-failure', siteId, state: 'installed' }],
    deviceHardwareProfiles: [{ deviceId: 'device-source-failure', profileId: 'arista-7280cr3a-32s-physical@1' }],
  };
  Object.defineProperty(store, 'snapshot', { value: () => snapshot });
  const canaries = ['config-builder-token', 'installation-builder-token', 'staging-builder-token', 'loa-builder-token'];
  const app = express(); app.use(express.json()); app.use('/api/outputs', createOutputRoutes(store as never, {
    buildConfigView: () => { throw new Error(`${canaries[0]} /private/path SELECT secret`); },
    buildInstallationView: () => { throw new Error(`${canaries[1]} credential=raw`); },
    buildStagingView: () => { throw new Error(`${canaries[2]} request_token=raw`); },
    buildLoaView: () => { throw new Error(`${canaries[3]} cause=raw`); },
  }));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs`;
  const requests = [
    ['config', { siteId }],
    ['installation', { siteId, scope: 'rack-and-stack', formats: ['html'] }],
    ['staging', { siteId, scope: 'staging-minimal', formats: ['html'] }],
    ['loa', { siteId, circuitId, formats: ['pdf'] }],
  ] as const;
  const ids: string[] = [];
  try {
    for (const [route, body] of requests) {
      const response = await fetch(`${base}/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const text = await response.text(); const json = JSON.parse(text) as any;
      assert.equal(response.status, 500, route); assert.equal(json.code, 'GENERATION_FAILED', route);
      assert.equal(json.data.status, 'failed', route); assert.deepEqual(json.data.files, [], route); ids.push(json.data.id);
      for (const canary of canaries) assert.equal(text.includes(canary), false, `${route}:${canary}`);
      const detail = await fetch(`${base}/${json.data.id}`); const detailText = await detail.text();
      assert.equal(detail.status, 200, route); assert.deepEqual(JSON.parse(detailText).data.files, [], route);
      const captured = await fetch(`${base}/${json.data.id}/source`); const capturedText = await captured.text();
      assert.equal(captured.status, 404, route); assert.equal(JSON.parse(capturedText).code, 'SOURCE_NOT_CAPTURED', route);
      for (const canary of canaries) assert.equal(`${detailText}${capturedText}`.includes(canary), false, `${route}:${canary}`);
    }
    const listed = await fetch(base).then(response => response.json()) as any;
    assert.equal(listed.data.items.length, 4); assert.deepEqual(new Set(listed.data.items.map((item: any) => item.id)), new Set(ids));
  } finally {
    await new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => error ? reject(error) : resolve()); });
    store.close();
  }
  store = new CanonicalStore(file);
  try {
    const reopened = store.outputGenerations(undefined, 50, undefined).items;
    assert.equal(reopened.length, 4);
    for (const generation of reopened) {
      assert.equal(generation.status, 'failed'); assert.deepEqual(generation.files, []); assert.equal(generation.source, null);
      assert.equal(generation.sourceRevision, null); assert.equal(generation.sourceVersion, 5);
      assert.equal(generation.siteName, 'Safe failure site');
      assert.equal(generation.profileVersion, 'arista-7280cr3a-32s-physical@1');
      assert.deepEqual(generation.error, { code: 'GENERATION_FAILED', message: `${generation.kind === 'loa' ? 'LOA' : generation.kind[0]!.toUpperCase() + generation.kind.slice(1)} output generation failed` });
      if (generation.kind === 'config') { assert.deepEqual(generation.formats, ['txt']); assert.deepEqual(generation.options, {}); }
      if (generation.kind === 'installation') {
        assert.deepEqual(generation.formats, ['html']); assert.deepEqual(generation.options, { scope: 'rack-and-stack' });
      }
      if (generation.kind === 'staging') {
        assert.deepEqual(generation.formats, ['html']);
        assert.deepEqual(generation.options, { scope: 'staging-minimal', sections: ['console-setup', 'hardware-verification', 'staging-verification'] });
      }
      if (generation.kind === 'loa') { assert.deepEqual(generation.formats, ['pdf']); assert.deepEqual(generation.options, { circuitId }); }
    }
  } finally { store.close(); }
}));

test('config unsupported cases stay 400 and custom installation history keeps its sections in rendered order', async t => {
  const store = new CanonicalStore(':memory:'); const siteId = 'site-options';
  const snapshot = { sites: [{ id: siteId, name: 'Options site' }], circuits: [], archivedRecords: [], devices: [], deviceInstallations: [], deviceHardwareProfiles: [] };
  Object.defineProperty(store, 'snapshot', { value: () => snapshot });
  const unsupported = source(siteId, 'Options site');
  const app = express(); app.use(express.json()); app.use('/api/outputs', createOutputRoutes(store as never, {
    buildConfigView: () => structuredClone(unsupported), buildInstallationView: () => structuredClone(unsupported),
  }));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs`;
  const configResponse = await fetch(`${base}/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ siteId }) });
  const config = await configResponse.json() as any;
  assert.equal(configResponse.status, 400); assert.equal(config.code, 'UNSUPPORTED_CONFIGURATION');
  assert.deepEqual(config.data.error, { code: 'UNSUPPORTED_CONFIGURATION', message: 'Configuration output is not supported for this selection' });
  assert.deepEqual(config.data.files, []);

  const installationResponse = await fetch(`${base}/installation`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId, scope: 'installation-custom', formats: ['html'], sections: ['verification-commands', 'rack-diagram'] }) });
  const installation = await installationResponse.json() as any;
  assert.equal(installationResponse.status, 201); assert.deepEqual(installation.data.sections, ['rack-diagram', 'verification-commands']);
  const retained = await fetch(`${base}/${installation.data.id}`).then(response => response.json()) as any;
  assert.deepEqual(retained.data.sections, ['rack-diagram', 'verification-commands']);
  const withLayers = await fetch(`${base}/installation`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId, scope: 'installation-custom', formats: ['html'], layers: ['rack'] }) });
  assert.equal(withLayers.status, 400);
});

test('cursor rows receive full integrity validation without disclosing corruption canaries', async t => {
  const store = new CanonicalStore(':memory:'); const at = '2026-10-14T00:00:00.000Z';
  for (const id of ['older', 'cursor-updated', 'cursor-options']) pending(store, id, at, source('site-cursor', 'Cursor site'));
  for (const id of ['older', 'cursor-updated', 'cursor-options']) store.transaction(() => store.finalizeOutputGeneration(id, 'completed', [],
    [{ id: `file-${id}`, format: 'txt', filename: `${id}.txt`, content: Buffer.from(id) }], at));
  store.write({ type: 'testFixture', payload: {} }, ({ db }) => {
    db.exec('PRAGMA ignore_check_constraints = ON');
    try {
      db.prepare("UPDATE output_generations SET updated_at = ? WHERE id = 'cursor-updated'").run('cursor-updated-canary');
      db.prepare("UPDATE output_generations SET options = ? WHERE id = 'cursor-options'").run('{"request_token":"cursor-options-canary"}');
    } finally { db.exec('PRAGMA ignore_check_constraints = OFF'); }
  });
  const app = express(); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs`;
  for (const [id, canary] of [['cursor-updated', 'cursor-updated-canary'], ['cursor-options', 'cursor-options-canary']] as const) {
    const response = await fetch(`${base}?siteId=site-cursor&limit=1&cursor=${id}`); const text = await response.text();
    assert.equal(response.status, 500, id); assert.equal(JSON.parse(text).code, 'HISTORY_CORRUPT', id); assert.equal(text.includes(canary), false, id);
  }
});

test('deep cursor pages use composite index range seeks with bounded metadata queries', () => {
  const store = new CanonicalStore(':memory:'); const db = (store as unknown as { db: DatabaseSync }).db;
  const at = '2026-10-14T00:00:00.000Z'; const insert = db.prepare(`INSERT INTO output_generations
    (id, kind, site_id, site_name, circuit_id, scope, requested_formats, options, status, issues, issues_sha256,
     error_code, error_message, source_view, source_revision, source_version, template_version, profile_version, created_at, completed_at, updated_at)
    VALUES (?, 'config', 'site-range', 'Range site', NULL, NULL, '["txt"]', '{}', 'failed', '[]', ?,
      'GENERATION_FAILED', 'Config output generation failed', NULL, NULL, 5, 'config@1', NULL, ?, ?, ?)`);
  store.transaction(() => { for (let index = 0; index < 5000; index += 1) insert.run(`g-${String(index).padStart(6, '0')}`, createHash('sha256').update('[]').digest('hex'), at, at, at); });
  const prepared: string[] = []; const originalPrepare = db.prepare.bind(db);
  Object.defineProperty(db, 'prepare', { configurable: true, value: (sql: string) => { prepared.push(sql); return originalPrepare(sql); } });
  try {
    const page = store.outputGenerations('site-range', 50, 'g-000100');
    assert.equal(page.items.length, 50); assert.equal(page.items[0]!.id, 'g-000099'); assert.equal(page.nextCursor, 'g-000050');
  } finally { Object.defineProperty(db, 'prepare', { configurable: true, value: originalPrepare }); }
  const pageSql = prepared.find(sql => sql.includes('ORDER BY created_at DESC, id DESC LIMIT ?'))!;
  assert.match(pageSql, /\(created_at, id\) < \(\?, \?\)/);
  const plan = originalPrepare(`EXPLAIN QUERY PLAN ${pageSql}`).all('site-range', at, 'g-000100', 51).map(row => String(row.detail)).join('\n');
  assert.match(plan, /SEARCH output_generations USING INDEX idx_output_generations_site_created \(site_id=\? AND \(created_at,id\)<\(\?,\?\)\)/);
  const globalSql = pageSql.replace('WHERE site_id = ? AND ', 'WHERE ');
  const globalPlan = originalPrepare(`EXPLAIN QUERY PLAN ${globalSql}`).all(at, 'g-000100', 51).map(row => String(row.detail)).join('\n');
  assert.match(globalPlan, /SEARCH output_generations USING INDEX idx_output_generations_created \(\(created_at,id\)<\(\?,\?\)\)/);
  assert.equal(prepared.filter(sql => sql.includes('FROM output_generations')).length, 2, 'one cursor lookup plus one page query');
  assert.equal(prepared.filter(sql => sql.includes('FROM output_files')).length, 1, 'one bounded file metadata query');
  store.close();
});
