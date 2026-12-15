import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CanonicalStore } from '../src/canonical/store';
import { loadSecretKey } from '../src/secrets/crypto';
import {
  addAllowlistEntry, addSyslogHost, createSnmpUser, createUser, deleteSnmpUser, deleteSyslogHost, deleteUser, removeAllowlistEntry,
  saveCompanyInformation, saveIncludedSections, saveSnmp, saveSyslog, setUserPassword, updateSnmpUser, updateSyslogHost, updateUser,
} from '../src/services/settings';

/** The Settings actions (services/settings.ts). Lists are addressed by position, as the screens do. */

function withStore(fn: (store: CanonicalStore) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-service-'));
  const keyFile = path.join(dir, 'secret.key');
  loadSecretKey(keyFile, { create: true });
  const saved = process.env.BACKPLANE_SECRET_KEY_FILE;
  process.env.BACKPLANE_SECRET_KEY_FILE = keyFile;
  const store = new CanonicalStore(path.join(dir, 'app.sqlite'));
  try { fn(store); } finally {
    store.close();
    if (saved === undefined) delete process.env.BACKPLANE_SECRET_KEY_FILE; else process.env.BACKPLANE_SECRET_KEY_FILE = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const accounts = (store: CanonicalStore) => store.snapshot().deviceAccounts.map(a => `${a.username}:${a.role}:${a.privilegeLevel}:${a.passwordSet}`);

test('company information is saved whole', () => withStore(store => {
  saveCompanyInformation(store, { legal_name: 'Example LLC', contact: { primary: { name: 'Pat' } } });
  assert.deepEqual([store.snapshot().organization.legalName, store.snapshot().organization.primaryContactName], ['Example LLC', 'Pat']);
}));

test('login accounts: created with their password or not at all, edited and removed by position', () => withStore(store => {
  assert.throws(() => createUser(store, { username: 'ops', password: 'short' }), /at least 8 characters/);
  assert.throws(() => createUser(store, { username: 'bad name', password: 'long enough' }), /Username: /);
  assert.deepEqual(accounts(store), [], 'a refused account leaves nothing, not even half');
  createUser(store, { username: 'ops', role: 'operator', privilege_level: 5, password: 'long enough' });
  createUser(store, { username: 'admin', role: 'network-admin', privilege_level: 15, password: 'also long enough' });
  assert.deepEqual(accounts(store), ['ops:operator:5:true', 'admin:network-admin:15:true']);
  updateUser(store, '0', { privilege_level: 7 });
  assert.deepEqual(accounts(store)[0], 'ops:operator:7:true', 'fields left out keep their value');
  assert.throws(() => updateUser(store, '1', { username: 'ops' }), /There is already an account named ops/);
  setUserPassword(store, '1', { password: 'a new password' });
  deleteUser(store, '0');
  assert.deepEqual(accounts(store), ['admin:network-admin:15:true']);
  assert.throws(() => deleteUser(store, '5'), /A valid index is required/);
  const log = JSON.stringify(store.changeLog());
  for (const secret of ['long enough', 'a new password']) assert.ok(!log.includes(secret), 'passwords never reach the change log');
}));

test('SNMP: the settings, users with their two secrets, and blank passwords keeping the stored ones', () => withStore(store => {
  saveSnmp(store, { enabled: true, view_name: 'MONITOR' });
  assert.deepEqual([store.snapshot().deviceSettings.snmpIncluded, store.snapshot().deviceSettings.details.snmpViewName], [true, 'MONITOR']);
  // The Monitoring tab sends both names; an empty one clears it, and a name the config can't carry is refused.
  saveSnmp(store, { view_name: ' MONITOR ', group_name: '' });
  assert.deepEqual([store.snapshot().deviceSettings.details.snmpViewName, store.snapshot().deviceSettings.details.snmpGroupName], ['MONITOR', null]);
  assert.throws(() => saveSnmp(store, { view_name: 'two words' }));
  saveSyslog(store, { format: 'rfc5424' });
  saveSyslog(store, { format: '' });
  assert.equal(store.snapshot().deviceSettings.details.syslogFormat, null);
  assert.throws(() => createSnmpUser(store, { username: 'nms', auth_password: 'auth-secret' }), /Auth and privacy passwords are required/);
  createSnmpUser(store, { username: 'nms', auth_password: 'auth-secret', priv_password: 'priv-secret' });
  const user = () => store.snapshot().deviceSettings.snmpUsers[0]!;
  assert.deepEqual([user().username, user().authSet, user().privSet], ['nms', true, true]);
  updateSnmpUser(store, '0', { description: 'Monitoring', auth_password: '' });
  assert.deepEqual([user().description, user().authSet], ['Monitoring', true]);
  const id = user().id;
  deleteSnmpUser(store, '0');
  assert.ok(!store.secretNames().some(s => s.name.includes(id)), 'its secrets go with it');
}));

test('allowlist and syslog hosts are edited by position; a bad entry is refused with its field', () => withStore(store => {
  addAllowlistEntry(store, { ip: '198.51.100.1', description: 'NOC' });
  addAllowlistEntry(store, { ip: '198.51.100.2', description: 'Backup' });
  removeAllowlistEntry(store, '0');
  assert.deepEqual(store.snapshot().deviceSettings.allowlist, [{ ip: '198.51.100.2', description: 'Backup' }]);
  assert.throws(() => addAllowlistEntry(store, { ip: '198.51.100.300', description: 'x' }), /Entry 2 address: An IPv4 address/);
  addSyslogHost(store, { hostname: 'logs.example.com', port: 514, protocol: 'udp' });
  updateSyslogHost(store, '0', { port: 5140 });
  assert.deepEqual(store.snapshot().deviceSettings.syslogHosts, [{ hostname: 'logs.example.com', port: 5140, protocol: 'udp', description: null }]);
  assert.throws(() => addSyslogHost(store, { hostname: 'log2', port: 70000, protocol: 'udp' }), /Host 2 port: A port from 1 to 65535/);
  deleteSyslogHost(store, '0');
  assert.deepEqual(store.snapshot().deviceSettings.syslogHosts, []);
}));

test('which sections configs include: each switched on and off on its own; anything but true or false is refused', () => withStore(store => {
  const included = () => { const d = store.snapshot().deviceSettings; return [d.allowlistIncluded, d.snmpIncluded, d.syslogIncluded]; };
  assert.deepEqual(included(), [false, false, false], 'a new database includes none');
  saveIncludedSections(store, { allowlist: true });
  saveIncludedSections(store, { syslog: true, snmp: true });
  assert.deepEqual(included(), [true, true, true]);
  saveIncludedSections(store, { snmp: false });
  assert.deepEqual(included(), [true, false, true]);
  assert.throws(() => saveIncludedSections(store, { allowlist: 'yes' }), /allowlist is true or false/);
  assert.throws(() => saveIncludedSections(store, {}), /Say which sections/);
}));
