import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CanonicalStore } from '../src/canonical/store';
import { fiber, site, storeWith, type Deployment } from './fixtures/build';

function withDir<T>(fn: (dir: string) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-schema-'));
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const deployment: Deployment = {
  sites: [site('ABC-XY1', 'ABC', { devices: [{ kind: 'switch', hostname: 'SW', serial: 'SN', model: 'Arista 7280CR3A-32S' }] })],
  fibers: [fiber('DIA-1', 'dia', ['ABC-XY1'], { metadata: { name: 'Internet', provider: 'Zayo' } })],
  connections: [{ site: 'ABC-XY1', fiber: 'DIA-1', port: 'Port 1', iface: 'Ethernet 1/1', status: 'installed' }],
};
const buildInto = (file: string) => storeWith(deployment, file).close();
const columns = (db: DatabaseSync, table: string) => db.prepare(`PRAGMA table_info(${table})`).all().map(c => String(c.name));

test('a new database gets the combined schema followed by output history version 20', () => withDir(dir => {
  const file = path.join(dir, 'app.sqlite');
  buildInto(file);
  const db = new DatabaseSync(file);
  try {
    assert.deepEqual(db.prepare('SELECT version FROM schema_migrations').all().map(r => r.version), [19, 20, 21, 22, 23, 24, 25, 26, 27]);
    assert.ok(!columns(db, 'legacy_records').length && !columns(db, 'import_source').length, 'no import tables');
    assert.ok(columns(db, 'output_generations').length);
    assert.ok(columns(db, 'output_files').length);
    assert.deepEqual(db.prepare('PRAGMA index_list(output_generations)').all().map(row => String(row.name)).filter(name => name.startsWith('idx_')).sort(),
      ['idx_output_generations_created', 'idx_output_generations_site_created']);
    assert.ok(db.prepare('PRAGMA index_list(output_files)').all().some(row => row.name === 'idx_output_files_generation_id'));
    const generationSql = String(db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='output_generations'").get()!.sql);
    for (const column of ['requested_formats', 'options', 'issues', 'source_view']) assert.match(generationSql, new RegExp(`json_valid\\(${column}\\)`));
    assert.match(generationSql, /issues_sha256/); assert.match(generationSql, /strftime/);
    db.prepare(`INSERT INTO output_generations
      (id, kind, site_id, site_name, requested_formats, options, status, issues, issues_sha256, error_code, error_message,
       source_version, template_version, created_at, completed_at, updated_at)
      VALUES ('constraint-probe', 'config', 'site-a', 'Site A', '["txt"]', '{}', 'failed', '[]',
        '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
        'GENERATION_FAILED', 'Config output generation failed', 5, 'config@1',
        '2026-10-14T00:00:00.000Z', '2026-10-14T00:00:00.000Z', '2026-10-14T00:00:00.000Z')`).run();
    for (const [column, value] of [['requested_formats', '{'], ['options', '[]'], ['issues', '{}'], ['source_view', '[]']] as const) {
      assert.throws(() => db.prepare(`UPDATE output_generations SET ${column} = ? WHERE id = 'constraint-probe'`).run(value), /CHECK/, column);
    }
    assert.throws(() => db.prepare("UPDATE output_generations SET status = 'completed' WHERE id = 'constraint-probe'").run(), /CHECK/, 'status/error invariant');
    assert.throws(() => db.prepare("UPDATE output_generations SET error_message = 'SQL token canary' WHERE id = 'constraint-probe'").run(), /CHECK/, 'canonical error message');
    assert.throws(() => db.prepare("UPDATE output_generations SET created_at = 'not-a-timestamp' WHERE id = 'constraint-probe'").run(), /CHECK/, 'canonical timestamp');
    assert.throws(() => db.prepare("UPDATE output_generations SET created_at = '2026-02-30T00:00:00.000Z' WHERE id = 'constraint-probe'").run(), /CHECK/, 'real calendar timestamp');
    for (const table of ['change_log', 'sites', 'local_patches', 'allocations', 'organization', 'device_accounts']) assert.ok(columns(db, table).length, table);
    assert.ok(!columns(db, 'allocations').includes('installation_id') && !columns(db, 'panels').includes('revision'), 'leftovers are gone');
    assert.ok(columns(db, 'local_patches').includes('decommissioned'));
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok');
  } finally { db.close(); }
}));

test('a database from before the combined schema, or newer than the app, is refused with what to do', () => withDir(dir => {
  const old = path.join(dir, 'old.sqlite');
  const db = new DatabaseSync(old);
  db.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL); INSERT INTO schema_migrations VALUES (18, 'then'); CREATE TABLE sites (id TEXT)");
  db.close();
  assert.throws(() => new CanonicalStore(old), /from before the combined schema \(version 19\) and can't be opened/);
  // The old chain plus a local migration numbered 19 is still the old chain.
  const renumbered = new DatabaseSync(old); renumbered.exec("INSERT INTO schema_migrations VALUES (19, 'then')"); renumbered.close();
  assert.throws(() => new CanonicalStore(old), /from before the combined schema/);
  const newer = path.join(dir, 'newer.sqlite');
  new CanonicalStore(newer).close();
  const n = new DatabaseSync(newer); n.exec("INSERT INTO schema_migrations VALUES (28, 'future')"); n.close();
  assert.throws(() => new CanonicalStore(newer), /newer than this application/);
}));

test('migration 25 drops the tables the legacy import kept', () => withDir(dir => {
  const file = path.join(dir, 'app.sqlite');
  buildInto(file);
  const before = new DatabaseSync(file);
  before.exec(`DELETE FROM schema_migrations WHERE version >= 25;
    CREATE TABLE legacy_records (source_path TEXT PRIMARY KEY, raw_json TEXT NOT NULL);
    CREATE TABLE import_source (id INTEGER PRIMARY KEY, source_sha256 TEXT)`);
  before.close();
  new CanonicalStore(file).close();
  const db = new DatabaseSync(file);
  try {
    assert.deepEqual([columns(db, 'legacy_records'), columns(db, 'import_source')], [[], []]);
    assert.equal(db.prepare('SELECT max(version) AS v FROM schema_migrations').get()!.v, 27);
  } finally { db.close(); }
}));

test('migration 26 rewrites stored runbook options without layers or the shipment preset', () => withDir(dir => {
  const file = path.join(dir, 'app.sqlite');
  buildInto(file);
  const before = new DatabaseSync(file);
  before.exec('DELETE FROM schema_migrations WHERE version >= 26');
  const insert = before.prepare(`INSERT INTO output_generations
    (id, kind, site_id, site_name, scope, requested_formats, options, status, issues, issues_sha256, error_code, error_message,
     source_version, template_version, created_at, completed_at, updated_at)
    VALUES (?, ?, 'site-a', 'Site A', ?, '["html"]', ?, 'failed', '[]',
      '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945', 'GENERATION_FAILED', ?, 5, ?,
      ?, ?, ?)`);
  const at = (n: number) => `2026-10-14T00:00:0${n}.000Z`;
  const rows: [string, 'installation' | 'staging', string, object][] = [
    ['preset', 'installation', 'rack-and-stack', { scope: 'rack-and-stack', layers: ['rack'] }],
    ['by-layers', 'installation', 'installation-custom', { scope: 'installation-custom', layers: ['verification', 'rack'] }],
    ['shipment', 'staging', 'staging-with-shipment', { scope: 'staging-with-shipment' }],
    ['custom', 'staging', 'staging-custom', { scope: 'staging-custom', sections: ['console-setup', 'shipment-bom'] }],
  ];
  rows.forEach(([id, kind, scope, options], n) => insert.run(id, kind, scope, JSON.stringify(options),
    `${kind[0]!.toUpperCase()}${kind.slice(1)} output generation failed`, `${kind}@1`, at(n), at(n), at(n)));
  before.close();
  const store = new CanonicalStore(file);
  try {
    const stored = Object.fromEntries(store.outputGenerations(undefined, 50, undefined).items.map(g => [g.id, { scope: g.scope, options: g.options }]));
    assert.deepEqual(stored, {
      preset: { scope: 'rack-and-stack', options: { scope: 'rack-and-stack' } },
      'by-layers': { scope: 'installation-custom', options: { scope: 'installation-custom', sections: ['rack-diagram', 'physical-installation',
        'power-installation', 'environmental-checks', 'connectivity-testing', 'management-access', 'verification-commands'] } },
      shipment: { scope: 'staging-custom', options: { scope: 'staging-custom', sections: ['console-setup', 'hardware-verification', 'eos-management',
        'production-config-deployment', 'config-backup-usb', 'staging-verification'] } },
      custom: { scope: 'staging-custom', options: { scope: 'staging-custom', sections: ['console-setup'] } },
    });
  } finally { store.close(); }
}));

test('migration 27 drops the login method setting and keeps the other device settings', () => withDir(dir => {
  const file = path.join(dir, 'app.sqlite');
  buildInto(file);
  const before = new DatabaseSync(file);
  before.exec(`DELETE FROM schema_migrations WHERE version = 27;
    ALTER TABLE device_settings ADD COLUMN authentication_method TEXT;
    INSERT OR IGNORE INTO device_settings (id) VALUES (1);
    UPDATE device_settings SET authentication_method = 'local', snmp_view_name = 'MONITOR'`);
  before.close();
  const store = new CanonicalStore(file);
  try {
    assert.equal(store.snapshot().deviceSettings.details.snmpViewName, 'MONITOR');
  } finally { store.close(); }
  const db = new DatabaseSync(file);
  try {
    assert.equal(columns(db, 'device_settings').includes('authentication_method'), false);
    assert.equal(db.prepare('SELECT max(version) AS v FROM schema_migrations').get()!.v, 27);
  } finally { db.close(); }
}));

test('the constraints hold device account exceptions and settings to their shape', () => withDir(dir => {
  const file = path.join(dir, 'app.sqlite');
  buildInto(file);
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA foreign_keys = ON');
    const device = String(db.prepare('SELECT id FROM devices LIMIT 1').get()!.id);
    const account = db.prepare('INSERT INTO device_accounts (id, ordinal, username, privilege_level) VALUES (?, ?, ?, ?)');
    account.run('acct-admin', 0, 'admin', 15);
    assert.throws(() => account.run('acct-2', 1, 'admin', null), /UNIQUE/, 'usernames are unique');
    assert.throws(() => account.run('acct-3', 0, 'ops', null), /UNIQUE/, 'accounts have one order');
    assert.throws(() => account.run('acct-4', 1, 'ops', 16), /CHECK/, 'privilege 0 to 15');

    const exception = db.prepare('INSERT INTO device_account_exceptions (id, device_id, kind, ordinal, account_id, username, role) VALUES (?, ?, ?, ?, ?, ?, ?)');
    exception.run('ex-1', device, 'override', null, 'acct-admin', null, 'operator');
    assert.throws(() => exception.run('ex-2', device, 'exclude', null, 'acct-admin', null, null), /UNIQUE/, 'one exception per device and account');
    assert.throws(() => exception.run('ex-3', device, 'override', null, null, 'vendor', null), /CHECK/, 'an override names a global account');
    assert.throws(() => exception.run('ex-4', device, 'device-only', 0, 'acct-admin', 'vendor', null), /CHECK/, 'a device-only account has no global account');
    assert.throws(() => exception.run('ex-5', device, 'exclude', null, 'acct-admin', null, 'operator'), /CHECK/, 'an exclusion carries no account fields');
    assert.throws(() => exception.run('ex-6', device, 'device-only', null, null, 'vendor', null), /CHECK/, 'a device-only account has a place in the order');
    exception.run('ex-7', device, 'device-only', 0, null, 'vendor', 'operator');
    assert.throws(() => exception.run('ex-8', device, 'device-only', 1, null, 'vendor', null), /UNIQUE/, 'device-only usernames are unique per device');
    assert.throws(() => exception.run('ex-9', 'no-such-device', 'device-only', 0, null, 'other', null), /FOREIGN KEY/);
    assert.throws(() => exception.run('ex-10', device, 'exclude', null, 'no-such-account', null, null), /FOREIGN KEY/, 'an exception names an existing account');
    assert.throws(() => db.prepare("DELETE FROM device_accounts WHERE id = 'acct-admin'").run(), /FOREIGN KEY/, 'an account with exceptions is not removed silently');

    db.prepare('INSERT INTO device_settings (id) VALUES (1)').run();
    assert.deepEqual({ ...db.prepare('SELECT allowlist_included, snmp_included, syslog_included FROM device_settings').get() }, { allowlist_included: 0, snmp_included: 0, syslog_included: 0 }, 'sections start excluded');
    assert.throws(() => db.prepare('INSERT INTO device_settings (id) VALUES (2)').run(), /CHECK/, 'one settings row');
    assert.throws(() => db.prepare('INSERT INTO organization (id) VALUES (2)').run(), /CHECK/, 'one organization row');
    assert.throws(() => db.prepare("INSERT INTO syslog_hosts (ordinal, hostname, port, protocol) VALUES (0, 'log.example', 5140, 'tls')").run(), /CHECK/, 'only protocols the config renders');
    db.prepare("INSERT INTO snmp_users (ordinal, id, username) VALUES (0, 'snmp-1', 'nms')").run();
    assert.throws(() => db.prepare("INSERT INTO snmp_users (ordinal, id, username) VALUES (1, 'snmp-1', 'other')").run(), /UNIQUE/, 'SNMP users have stable IDs');
    for (const table of ['sites', 'circuits', 'devices']) {
      assert.throws(() => db.prepare(`UPDATE ${table} SET archive_reason = 'gone'`).run(), /CHECK/, `${table}: a reason needs an archive time`);
      db.prepare(`UPDATE ${table} SET archived_at = '2026-10-01T00:00:00Z', archive_reason = 'gone'`).run();
    }
    assert.throws(() => db.prepare("INSERT INTO syslog_hosts (ordinal, hostname, port) VALUES (0, 'log.example', 70000)").run(), /CHECK/);
  } finally { db.close(); }
}));
