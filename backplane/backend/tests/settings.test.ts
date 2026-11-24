import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sha512 } from 'sha512-crypt-ts';
import { CanonicalError, CanonicalStore } from '../src/canonical/store';
import { setSecret } from '../src/services/secrets';
import { AppError } from '../src/middleware/errorHandlers';
import { deviceSettingsView, organizationView } from '../src/canonical/output-settings';
import { addAllowlistEntry } from '../src/services/settings';
import { loadSecretKey } from '../src/secrets/crypto';
import { createSecretResolver } from '../src/secrets/resolver';
import { deviceAccountRows } from '../../shared/deviceAccounts';
import { createDeviceAccount, deleteDeviceAccount, deleteSnmpUser, setAllowlist, setSyslogHosts, updateDeviceAccount, updateDeviceSettings, updateOrganization } from '../src/canonical/settings-store';
import { change } from './fixtures/model';
import { build, site, type Deployment } from './fixtures/build';

const deployment: Deployment = {
  settings: {
    company: {
      legal_name: 'Example Networks LLC', short_name: 'EXN', business_address: '1 Main St',
      contact: { primary: { name: 'Pat Lee', title: 'Engineer', phone: '', email: 'pat@example.com' }, authorized_signatory: { name: 'Sam Roe', title: 'President' } },
    },
    allowlist: [{ ip: '198.51.100.1', description: 'NOC' }],
    snmp: { enabled: true, view_name: 'MONITOR', group_name: 'NMS' },
    snmpUsers: [{ username: 'nms', auth_password: 'auth-secret-1', priv_password: 'priv-secret-1', description: 'Monitoring' }],
    snmpAllowlist: [{ ip: '198.51.100.2', description: 'NOC SNMP' }],
    syslog: { enabled: false, format: 'rfc5424' },
    syslogHosts: [{ hostname: 'logs.example.com', port: 5140, protocol: 'tcp', description: 'Logs' }],
    accounts: [
      { username: 'admin', privilege_level: 15, role: 'network-admin', description: 'Admin', hash: `$6$salt$${'a'.repeat(86)}` },
      { username: 'ops', privilege_level: 7, role: 'operator', description: 'Ops' },
    ],
    deviceSettings: { allowlistIncluded: true, authenticationMethod: 'local' },
  },
  sites: [
    site('AAA-1', 'AAA', { ports: 2, devices: [{ kind: 'switch', hostname: 'SW-AAA', serial: 'SN-A', model: 'Arista 7280CR3A-32S' }] }),
    site('BBB-2', 'BBB', { ports: 2, devices: [{ kind: 'switch', hostname: 'SW-BBB', serial: 'SN-B', model: 'Arista 7280CR3A-32S' }] }),
  ],
};
const keyFile = (dir: string) => path.join(dir, 'secret.key');

async function withDir(fn: (dir: string, key: Buffer) => unknown): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-'));
  try { await fn(dir, loadSecretKey(path.join(dir, 'secret.key'), { create: true })); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
function open(dir: string, name = 'app.sqlite') { return new CanonicalStore(path.join(dir, name)); }
/** A per-device account exception, as data: nothing in the app writes them yet (configs read them). */
function exception(store: CanonicalStore, row: { deviceId: string; kind: string; accountId?: string; ordinal?: number; username?: string; role?: string | null; privilegeLevel?: number | null }): string {
  const id = `exception-${row.kind}-${row.accountId ?? row.username}`;
  store.write({ type: 'testFixture', payload: {} }, ({ db }) => {
    db.prepare('INSERT INTO device_account_exceptions (id, device_id, kind, ordinal, account_id, username, role, privilege_level, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)')
      .run(id, row.deviceId, row.kind, row.ordinal ?? null, row.accountId ?? null, row.username ?? null, row.role ?? null, row.privilegeLevel ?? null);
  });
  return id;
}
const removeException = (store: CanonicalStore, id: string) => store.write({ type: 'testFixture', payload: {} }, ({ db }) => { db.prepare('DELETE FROM device_account_exceptions WHERE id = ?').run(id); });
const device = (store: CanonicalStore, name: string) => store.snapshot().devices.find(d => d.name === name)!.id;
const account = (store: CanonicalStore, username: string) => store.snapshot().deviceAccounts.find(a => a.username === username)!;

test('the settings screens fill company details, device settings, lists, accounts and SNMP users', () => withDir((dir, key) => {
  const store = open(dir);
  try {
    build(store, deployment, keyFile(dir));
    const s = store.snapshot();
    assert.deepEqual(organizationView(s), {
      legalName: 'Example Networks LLC', shortName: 'EXN', address: '1 Main St',
      primaryContact: { name: 'Pat Lee', title: 'Engineer', phone: null, email: 'pat@example.com' },
      signatory: { name: 'Sam Roe', title: 'President', phone: null, email: null },
      runbookContact: null,
    });
    const d = s.deviceSettings;
    assert.deepEqual([d.details.authenticationMethod, d.details.snmpViewName, d.details.snmpGroupName, d.details.syslogFormat], ['local', 'MONITOR', 'NMS', 'rfc5424']);
    assert.deepEqual([d.allowlistIncluded, d.snmpIncluded, d.syslogIncluded], [true, true, false]);
    assert.deepEqual(d.allowlist, [{ ip: '198.51.100.1', description: 'NOC' }]);
    assert.deepEqual(d.syslogHosts, [{ hostname: 'logs.example.com', port: 5140, protocol: 'tcp', description: 'Logs' }]);
    assert.deepEqual(s.deviceAccounts.map(a => [a.username, a.role, a.privilegeLevel, a.passwordSet]), [['admin', 'network-admin', 15, true], ['ops', 'operator', 7, false]]);
    assert.deepEqual(d.snmpUsers.map(u => [u.username, u.authSet, u.privSet]), [['nms', true, true]]);
    const view = deviceSettingsView(s, device(store, 'SW-AAA'));
    assert.equal(view.syslog, null, 'syslog is not included');
    const resolve = createSecretResolver(store, key);
    assert.equal(resolve(view.snmp!.users[0]!.priv), 'priv-secret-1');
    assert.equal(resolve(view.accounts[0]!.password), `$6$salt$${'a'.repeat(86)}`);
    const exposed = fs.readFileSync(path.join(dir, 'app.sqlite')).toString('latin1') + JSON.stringify(s) + JSON.stringify(store.changeLog());
    for (const secret of ['auth-secret-1', 'priv-secret-1', 'a'.repeat(86)]) assert.ok(!exposed.includes(secret), secret);
  } finally { store.close(); }
}));

test('settings save the fields given and name the field they reject', () => withDir(dir => {
  const store = open(dir);
  try {
    change(store, updateOrganization, { details: { legalName: 'Acme' } });
    change(store, updateOrganization, { details: { shortName: 'A' } });
    assert.deepEqual([store.snapshot().organization.legalName, store.snapshot().organization.shortName], ['Acme', 'A'], 'fields left out keep their value');
    change(store, updateDeviceSettings, { details: { snmpIncluded: true, snmpViewName: 'MON' } });
    assert.deepEqual([store.snapshot().deviceSettings.snmpIncluded, store.snapshot().deviceSettings.allowlistIncluded], [true, false]);
    assert.throws(() => change(store, updateDeviceSettings, { details: { snmpGroupName: 'two words' } }), /^Error: SNMP group name: Letters, digits/);
    assert.throws(() => change(store, setAllowlist, { entries: [{ ip: '10.0.0.1', description: null }, { ip: '10.0.0.300', description: null }] }), /Entry 2 address: An IPv4 address/);
    assert.throws(() => change(store, setSyslogHosts, { hosts: [{ hostname: 'log', port: 70000, protocol: 'udp', description: null }] }), /Host 1 port: A port from 1 to 65535/);
    assert.throws(() => change(store, createDeviceAccount, { username: 'bad name', role: null, privilegeLevel: null, description: null }), /Username: /);
    assert.throws(() => change(store, createDeviceAccount, { username: 'x', role: null, privilegeLevel: 16, description: null }), /Privilege level: A whole number from 0 to 15/);
    change(store, setAllowlist, { entries: [{ ip: '10.0.0.1', description: 'NOC' }] });
    assert.deepEqual(store.snapshot().deviceSettings.allowlist, [{ ip: '10.0.0.1', description: 'NOC' }]);
  } finally { store.close(); }
}));

test('device accounts: overrides, exclusions and device-only accounts resolve per device', () => withDir(dir => {
  const store = open(dir);
  try {
    build(store, deployment, keyFile(dir));
    const a = device(store, 'SW-AAA'); const b = device(store, 'SW-BBB');
    const admin = account(store, 'admin'); const ops = account(store, 'ops');
    const override = exception(store, { deviceId: a, kind: 'override', accountId: admin.id, role: 'network-admin', privilegeLevel: 15 });
    exception(store, { deviceId: a, kind: 'device-only', ordinal: 0, username: 'vendor', role: 'operator', privilegeLevel: 5 });
    // A global change reaches ops on both devices; the override keeps its own values.
    change(store, updateDeviceAccount, { accountId: ops.id, username: 'ops', role: 'operator', privilegeLevel: 8, description: 'Ops' });
    change(store, updateDeviceAccount, { accountId: admin.id, username: 'admin', role: 'network-admin', privilegeLevel: 14, description: 'Admin' });
    const rows = (deviceId: string) => { const s = store.snapshot(); return deviceAccountRows(s.deviceAccounts, s.deviceAccountExceptions, deviceId).map(r => [r.username, r.source, r.privilegeLevel]); };
    assert.deepEqual(rows(a), [['admin', 'overridden', 15], ['ops', 'inherited', 8], ['vendor', 'device-only', 5]]);
    assert.deepEqual(rows(b), [['admin', 'inherited', 14], ['ops', 'inherited', 8]]);
    // Exclude ops on one device only, then reset it.
    const exclude = exception(store, { deviceId: a, kind: 'exclude', accountId: ops.id });
    assert.deepEqual(deviceSettingsView(store.snapshot(), a).accounts.map(x => x.username), ['admin', 'vendor']);
    assert.ok(store.snapshot().deviceAccounts.some(x => x.username === 'ops'), 'excluding does not delete it globally');
    removeException(store, exclude);
    assert.deepEqual(rows(a).map(r => r[0]), ['admin', 'ops', 'vendor']);
    // No duplicate effective usernames.
    assert.throws(() => change(store, createDeviceAccount, { username: 'vendor', role: null, privilegeLevel: null, description: null }), /vendor is a device-only account on SW-AAA/);
    assert.throws(() => change(store, updateDeviceAccount, { accountId: ops.id, username: 'vendor', role: null, privilegeLevel: null, description: null }), /device-only account on SW-AAA/);
    // A global account with exceptions can't be deleted until they're reset.
    assert.throws(() => change(store, deleteDeviceAccount, { accountId: admin.id }), /admin is overridden or excluded on SW-AAA/);
    removeException(store, override);
    change(store, deleteDeviceAccount, { accountId: admin.id });
    assert.deepEqual(rows(b).map(r => r[0]), ['ops']);
  } finally { store.close(); }
}));

/** Sets a secret the way the settings routes do (key read from BACKPLANE_SECRET_KEY_FILE), reporting status and message. */
function secretsWith(store: CanonicalStore, keyFile: string | null) {
  return {
    set(body: Record<string, unknown>) {
      const saved = process.env.BACKPLANE_SECRET_KEY_FILE;
      if (keyFile) process.env.BACKPLANE_SECRET_KEY_FILE = keyFile; else delete process.env.BACKPLANE_SECRET_KEY_FILE;
      try { return { status: 200, text: JSON.stringify(setSecret(store, body)) }; } catch (error) {
        const status = error instanceof CanonicalError ? error.status : error instanceof AppError ? error.statusCode : 500;
        return { status, text: (error as Error).message };
      } finally {
        if (saved === undefined) delete process.env.BACKPLANE_SECRET_KEY_FILE; else process.env.BACKPLANE_SECRET_KEY_FILE = saved;
      }
    },
  };
}

test('passwords are hashed on the server and secrets never come back, nor reach the change log or the snapshot', () => withDir(async (dir, key) => {
  const store = open(dir);
  const api = secretsWith(store, path.join(dir, 'secret.key'));
  try {
    build(store, deployment, keyFile(dir));
    const ops = account(store, 'ops');
    const saved = await api.set({ kind: 'accountPassword', accountId: ops.id, password: 'correct horse battery' });
    assert.equal(saved.status, 200);
    assert.ok(!saved.text.includes('correct horse') && !saved.text.includes('$6$'), 'nothing is echoed');
    const hash = createSecretResolver(store, key)({ kind: 'secret', key: `device-account:${ops.id}:password-hash` })!;
    const salt = hash.split('$')[2]!;
    assert.equal(sha512.crypt('correct horse battery', `$6$${salt}`), hash, 'a sha512-crypt hash of the password');
    assert.equal(account(store, 'ops').passwordSet, true);
    const given = `$6$abc$${'b'.repeat(86)}`;
    assert.equal((await api.set({ kind: 'accountPassword', accountId: ops.id, hash: given })).status, 200);
    assert.match((await api.set({ kind: 'accountPassword', accountId: ops.id, hash: '$1$md5' })).text, /Not a sha512-crypt hash/);
    assert.match((await api.set({ kind: 'accountPassword', accountId: ops.id, password: 'short' })).text, /8 to 128 characters/);
    assert.match((await api.set({ kind: 'accountPassword', accountId: ops.id, password: '          ' })).text, /not only spaces/);
    assert.match((await api.set({ kind: 'accountPassword', accountId: ops.id, password: 'long enough', hash: given })).text, /either a password or/);
    const nms = store.snapshot().deviceSettings.snmpUsers[0]!;
    assert.match((await api.set({ kind: 'snmpSecret', snmpUserId: nms.id, which: 'auth', value: 'has space here' })).text, /without spaces/);
    assert.equal((await api.set({ kind: 'snmpSecret', snmpUserId: nms.id, which: 'auth', value: 'new-auth-secret' })).status, 200);
    const exclude = exception(store, { deviceId: device(store, 'SW-AAA'), kind: 'exclude', accountId: ops.id });
    assert.match((await api.set({ kind: 'exceptionPassword', exceptionId: exclude, password: 'long enough' })).text, /excluded account has no password/);
    assert.equal((await api.set({ kind: 'accountPassword', accountId: 'nope', password: 'long enough' })).status, 404);
    const exposed = JSON.stringify(store.snapshot()) + JSON.stringify(store.changeLog());
    for (const secret of ['correct horse', given, 'new-auth-secret', hash]) assert.ok(!exposed.includes(secret), secret);
    // Deleting the SNMP user deletes its secrets.
    change(store, deleteSnmpUser, { snmpUserId: nms.id });
    assert.ok(!store.secretNames().some(s => s.name.includes(nms.id)));
    assert.equal(secretsWith(store, null).set({ kind: 'accountPassword', accountId: ops.id, password: 'long enough' }).status, 503);
  } finally { store.close(); }
}));

test('descriptions the config can\'t carry are refused', () => withDir(dir => {
  const store = open(dir);
  try {
    build(store, deployment, keyFile(dir));
    assert.throws(() => change(store, updateDeviceAccount, { accountId: account(store, 'ops').id, username: 'ops', role: null, privilegeLevel: null, description: 'a\tb' }),
      /Description: One line of plain text/);
    assert.throws(() => addAllowlistEntry(store, { ip: '198.51.100.9', description: 'NOC\u0007' }), /description/i);
  } finally { store.close(); }
}));
