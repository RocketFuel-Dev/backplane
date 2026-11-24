import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { CanonicalStore } from '../src/canonical/store';
import { loadSecretKey, sealSecret } from '../src/secrets/crypto';
import { createSite } from '../src/services/sites';
import { createSite as createSiteRecord, renameSite, setSiteCode } from '../src/canonical/site-store';

function withDir<T>(fn: (dir: string) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'change-log-'));
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('each change adds one timed log entry; a change inside another joins it unless it has its own ID', () => withDir(dir => {
  const store = new CanonicalStore(path.join(dir, 'app.sqlite'));
  try {
    const siteId = store.write({ type: 'addSite', payload: { name: 'ABC' } }, tx => {
      const id = createSiteRecord(tx, { name: 'ABC' });
      store.write({ type: 'setCode', payload: {} }, inner => setSiteCode(inner, { siteId: id, code: 'ABC-XY1' }));
      store.write({ id: 'own-entry', type: 'separate', payload: { siteId: id } }, () => undefined);
      return id;
    });
    store.storeSecrets([sealSecret(randomBytes(32), 'snmp-auth:test', 'do-not-log-this')]);
    assert.throws(() => store.write({ type: 'failing', payload: {} }, tx => { renameSite(tx, { siteId, name: 'Changed' }); throw new Error('no'); }));
    assert.equal(store.snapshot().sites[0]!.name, 'ABC', 'a failed change leaves nothing behind');

    const log = store.changeLog();
    assert.deepEqual(log.map(e => [e.id === 'own-entry' ? e.id : 'id', e.type]), [['own-entry', 'separate'], ['id', 'addSite'], ['id', 'storeSecrets']], 'entries in commit order');
    assert.deepEqual(log[2]!.payload, { names: ['snmp-auth:test'] });
    for (const e of log) assert.ok(e.createdAt && !Number.isNaN(Date.parse(e.createdAt)), e.type);
    assert.ok(!JSON.stringify(log).includes('do-not-log-this'));
    assert.equal(store.rows("SELECT result FROM change_log WHERE request LIKE '%addSite%'")[0]!.result, JSON.stringify(siteId), 'what the change returned');
  } finally { store.close(); }
}));

test('the site form logs device fields, and the unlock code only by its secret name', () => withDir(dir => {
  const keyFile = path.join(dir, 'secret.key');
  loadSecretKey(keyFile, { create: true });
  const saved = process.env.BACKPLANE_SECRET_KEY_FILE;
  process.env.BACKPLANE_SECRET_KEY_FILE = keyFile;
  const store = new CanonicalStore(path.join(dir, 'app.sqlite'));
  try {
    createSite(store, {
      id: 'ABC-XY1', metadata: { name: 'ABC', status: 'active', patch_panel: { max_ports: 2, password: 'panel-form-extra' } },
      devices: [{ hostname: 'SW', serial: 'SN', model: 'Arista 7280CR3A-32S', unsupported_transceiver: { enabled: true, vendor_name: 'Vendor', unlock_code: 'unlock-do-not-log' } }],
    });
    const log = store.changeLog();
    assert.ok(log.some(e => e.type === 'createSite' && (e.payload.devices as Record<string, unknown>[])[0]!.transceiverVendor === 'Vendor'), 'the device fields are part of the site form change');
    assert.ok(log.some(e => e.type === 'storeSecret' && String(e.payload.name).endsWith(':unlock-code')));
    const text = JSON.stringify(log);
    assert.ok(!text.includes('unlock-do-not-log') && !text.includes('panel-form-extra'));
  } finally {
    store.close();
    if (saved === undefined) delete process.env.BACKPLANE_SECRET_KEY_FILE; else process.env.BACKPLANE_SECRET_KEY_FILE = saved;
  }
}));
