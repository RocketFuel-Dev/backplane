// Production mode: one server for the API and the built web app, the database created on first start, and the LOA
// logo chosen by BACKPLANE_LOA_LOGO.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/app';
import { CanonicalStore } from '../src/canonical/store';
import { openDatabase } from '../src/database';
import { startServer } from '../src/server';
import type { SiteOutputView } from '../../shared/outputView';
import { loadSecretKey, sealSecret } from '../src/secrets/crypto';
import { DEFAULT_LOA_LOGO, loaLogoFromEnv, readLoaLogo } from '../src/outputs/loaLogo';

function withDir(run: (dir: string) => Promise<void> | void) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'backplane-production-'));
    chmodSync(dir, 0o700);
    try { await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
  };
}

test('one server answers the API and the built web app; page addresses get index.html', withDir(async dir => {
  const web = join(dir, 'web');
  mkdirSync(join(web, 'assets'), { recursive: true });
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>BackPlane</title>');
  writeFileSync(join(web, 'assets', 'app-1234.js'), 'console.log(1)');
  const store = new CanonicalStore(':memory:');
  const server = http.createServer(createApp(store, {}, web));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const get = async (path: string) => { const r = await fetch(base + path); return { status: r.status, type: r.headers.get('content-type') ?? '', body: await r.text(), r }; };
    for (const page of ['/', '/sites/ABC-XY1', '/settings']) {
      const r = await get(page);
      assert.equal(r.status, 200); assert.match(r.body, /<title>BackPlane<\/title>/);
    }
    const asset = await get('/assets/app-1234.js');
    assert.equal(asset.status, 200); assert.match(asset.r.headers.get('cache-control') ?? '', /immutable/);
    assert.equal((await get('/assets/missing.js')).status, 404);
    assert.match((await get('/api/sites')).type, /json/);
    const missing = await get('/api/nothing-here');
    assert.equal(missing.status, 404); assert.match(missing.type, /json/);
    assert.match((await get('/health')).type, /json/);
    assert.doesNotMatch((await get('/')).r.headers.get('content-security-policy') ?? '', /upgrade-insecure-requests/);
  } finally {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); store.close();
  }
}));

test('without a web app the server is the API alone', withDir(async () => {
  const store = new CanonicalStore(':memory:');
  const server = http.createServer(createApp(store));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    assert.equal(r.status, 404);
  } finally {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); store.close();
  }
}));

test('the first start creates an empty database and the key; a later start keeps both', withDir(dir => {
  const db = join(dir, 'data', 'backplane.sqlite'); const key = join(dir, 'data', 'secret.key');
  const messages: string[] = [];
  openDatabase(db, key, message => messages.push(message)).close();
  assert.ok(existsSync(db) && existsSync(key));
  assert.equal(statSync(db).mode & 0o777, 0o600);
  assert.equal(statSync(key).mode & 0o777, 0o600);
  assert.deepEqual(messages, [`Created an empty database at ${db}`]);
  const keyBefore = readFileSync(key, 'utf8');
  openDatabase(db, key, message => messages.push(message)).close();
  assert.equal(messages.length, 1, 'an existing database is opened, not created');
  assert.equal(readFileSync(key, 'utf8'), keyBefore);
}));

test('a start warns when the stored secrets need a different key or the key file is missing', withDir(dir => {
  const db = join(dir, 'backplane.sqlite'); const key = join(dir, 'secret.key'); const other = join(dir, 'other.key');
  const warnings: string[] = [];
  const open = (keyFile: string) => openDatabase(db, keyFile, () => {}, message => warnings.push(message)).close();
  const store = openDatabase(db, key, () => {}, message => warnings.push(message));
  store.storeSecrets([sealSecret(loadSecretKey(key), 'device:x:unlock-code', 'code')]);
  store.close();
  open(key);
  assert.deepEqual(warnings, [], 'the key the secrets were stored with');
  loadSecretKey(other, { create: true });
  open(other);
  assert.match(String(warnings[0]), /^1 of the 1 stored secrets were stored with a different key than .*other\.key/);
  assert.doesNotMatch(String(warnings[0]), /code/, 'no secret value');
  rmSync(key);
  open(key);
  assert.match(String(warnings[1]), /^The 1 stored secrets can't be read: /);
}));

test("a second server on the same database can't get the port and leaves the running one's generations pending", withDir(async dir => {
  const dbPath = join(dir, 'backplane.sqlite');
  const view = {
    version: 5, source: { siteId: 'site-a' }, organization: { legalName: null, shortName: null, address: null, primaryContact: null, signatory: null },
    site: { name: 'Site A', code: null, displayName: null, location: null, rackLocation: null, rackDimensions: null, deployedDate: null, status: null },
    facility: { provider: null, facilityId: null, address: null, cage: null, cabinet: null, demarcPanel: null }, power: null, device: null,
    panels: [], connections: [], connectionDiagnostics: [], circuits: [], management: { type: 'unknown', routerIp: null, oob: null },
    settings: { accounts: [], allowlist: null, snmp: null, syslog: null }, inventory: [],
  } as unknown as SiteOutputView;
  const status = () => { const s = new CanonicalStore(dbPath); try { return s.outputGeneration('gen-1')!.status; } finally { s.close(); } };
  const running = await startServer({ dbPath, port: 0, host: '127.0.0.1', webDir: null });
  try {
    const port = (running.server.address() as AddressInfo).port;
    const writer = new CanonicalStore(dbPath);
    writer.transaction(() => writer.createOutputGeneration({ id: 'gen-1', kind: 'config', siteId: 'site-a', siteName: 'Site A', circuitId: null,
      scope: null, formats: ['txt'], options: {}, source: view, templateVersion: 'config@1', profileVersion: null, createdAt: new Date().toISOString() }));
    writer.close();
    await assert.rejects(startServer({ dbPath, port, host: '127.0.0.1', webDir: null }), /EADDRINUSE/);
    assert.equal(status(), 'pending', 'the running server is still generating it');
  } finally { await running.close(); }
  // A later start, on its own port, finds it left pending and marks it interrupted.
  const next = await startServer({ dbPath, port: 0, host: '127.0.0.1', webDir: null });
  await next.close();
  assert.equal(status(), 'failed');
}));

test('BACKPLANE_LOA_LOGO: the built-in logo by default, "none", or a PNG, JPEG or SVG file up to 1 MB', withDir(dir => {
  assert.equal(loaLogoFromEnv({}), DEFAULT_LOA_LOGO);
  assert.equal(loaLogoFromEnv({ BACKPLANE_LOA_LOGO: ' ' }), DEFAULT_LOA_LOGO);
  assert.equal(loaLogoFromEnv({ BACKPLANE_LOA_LOGO: 'none' }), null);
  const file = (name: string, content: string | Buffer) => { const path = join(dir, name); writeFileSync(path, content); return path; };
  const png = file('logo.png', Buffer.from(DEFAULT_LOA_LOGO.base64, 'base64'));
  assert.deepEqual(loaLogoFromEnv({ BACKPLANE_LOA_LOGO: png }), DEFAULT_LOA_LOGO);
  assert.equal(readLoaLogo(file('logo.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]))).mimeType, 'image/jpeg');
  const svg = readLoaLogo(file('logo.svg', '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'));
  assert.equal(svg.mimeType, 'image/svg+xml');
  assert.throws(() => readLoaLogo(file('logo.txt', 'not an image')), /is not a PNG, JPEG or SVG image/);
  assert.throws(() => readLoaLogo(join(dir, 'missing.png')), /can't read/);
  assert.throws(() => readLoaLogo(file('big.png', Buffer.alloc(1024 * 1024 + 1))), /larger than 1 MB/);
}));
