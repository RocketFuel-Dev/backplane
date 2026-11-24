import type { CanonicalStore } from '../canonical/store';
import {
  createDeviceAccount, createSnmpUser as createSnmpUserRecord, deleteDeviceAccount, deleteSnmpUser as deleteSnmpUserRecord, setAllowlist,
  setSnmpAllowlist, setSyslogHosts, updateDeviceAccount, updateDeviceSettings, updateOrganization, updateSnmpUser as updateSnmpUserRecord,
} from '../canonical/settings-store';
import { AppError } from '../middleware/errorHandlers';
import { setSecret } from './secrets';

/**
 * The Settings actions: company information, the management allowlist, device login accounts, SNMP and
 * syslog. Lists are addressed by position, as the screens do. Passwords and SNMP secrets are write-only: they
 * are stored encrypted (passwords as sha512-crypt hashes) and logged by name only.
 */

type Raw = Record<string, any>;
const s0 = (v: unknown) => (v == null ? '' : String(v));
const text = (v: unknown) => (v == null ? null : String(v));
const settings = (store: CanonicalStore) => store.snapshot().deviceSettings;

/** A list position from a URL, checked against the list's length. */
export const listIndex = (raw: string, length: number): number => {
  const index = Number(raw);
  if (!Number.isInteger(index) || index < 0 || index >= length) throw new AppError('A valid index is required.', 400);
  return index;
};

export function saveCompanyInformation(store: CanonicalStore, b: Raw): void {
  const p = b.contact?.primary ?? {};
  const sig = b.contact?.authorized_signatory ?? {};
  const details = {
    legalName: s0(b.legal_name), shortName: s0(b.short_name), businessAddress: s0(b.business_address), runbookContact: s0(b.runbook_contact),
    primaryContactName: s0(p.name), primaryContactTitle: s0(p.title), primaryContactPhone: s0(p.phone), primaryContactEmail: s0(p.email),
    signatoryName: s0(sig.name), signatoryTitle: s0(sig.title), signatoryPhone: s0(sig.phone), signatoryEmail: s0(sig.email),
  };
  store.write({ type: 'saveCompanyInformation', payload: { details } }, tx => updateOrganization(tx, { details }));
}

/**
 * Which settings sections generated configs include: the management allowlist, SNMP and syslog (`allowlist`,
 * `snmp`, `syslog`, each true or false). Sections left out keep their value.
 */
export function saveIncludedSections(store: CanonicalStore, b: Raw): void {
  const details: Raw = {};
  for (const [key, field] of [['allowlist', 'allowlistIncluded'], ['snmp', 'snmpIncluded'], ['syslog', 'syslogIncluded']] as const) {
    if (b[key] === undefined) continue;
    if (typeof b[key] !== 'boolean') throw new AppError(`${key} is true or false`, 400);
    details[field] = b[key];
  }
  if (!Object.keys(details).length) throw new AppError('Say which sections to include: allowlist, snmp or syslog', 400);
  store.write({ type: 'saveIncludedSections', payload: { details } }, tx => updateDeviceSettings(tx, { details }));
}

export function addAllowlistEntry(store: CanonicalStore, b: Raw): void {
  const entry = { ip: s0(b.ip), description: s0(b.description) };
  store.write({ type: 'addAllowlistEntry', payload: entry }, tx => {
    setAllowlist(tx, { entries: [...settings(store).allowlist.map(e => ({ ip: e.ip, description: e.description })), entry] });
  });
}

export function removeAllowlistEntry(store: CanonicalStore, rawIndex: string): void {
  store.write({ type: 'removeAllowlistEntry', payload: { index: rawIndex } }, tx => {
    const list = settings(store).allowlist;
    const index = listIndex(rawIndex, list.length);
    setAllowlist(tx, { entries: list.filter((_, i) => i !== index).map(e => ({ ip: e.ip, description: e.description })) });
  });
}

// ---- Device login accounts ----

export function deviceAccounts(store: CanonicalStore) {
  return [...store.snapshot().deviceAccounts].sort((a, b) => a.ordinal - b.ordinal);
}
const accountAt = (store: CanonicalStore, raw: string) => { const all = deviceAccounts(store); return all[listIndex(raw, all.length)]!; };

const accountFields = (b: Raw) => ({
  username: String(b.username ?? ''),
  role: b.role == null ? null : String(b.role),
  privilegeLevel: b.privilege_level == null || b.privilege_level === '' ? null : Number(b.privilege_level),
  description: b.description == null ? null : String(b.description),
});

function checkPassword(b: Raw): string {
  const password = String(b.password ?? '');
  if (!password.trim()) throw new AppError('Password is required', 400);
  if (password.trim().length < 8) throw new AppError('A password needs at least 8 characters', 400);
  if (b.confirm_password && password !== b.confirm_password) throw new AppError('Passwords do not match', 400);
  if (b.encryption_type && b.encryption_type !== 'sha512') throw new AppError('Only sha512 password hashes are supported', 400);
  return password;
}

/** Adds a global login account with its password; neither is kept without the other. */
export function createUser(store: CanonicalStore, b: Raw): void {
  const password = checkPassword(b);
  const fields = accountFields(b);
  store.write({ type: 'createUser', payload: fields }, tx => {
    const accountId = createDeviceAccount(tx, fields);
    setSecret(store, { kind: 'accountPassword', accountId, password });
  });
}

/** Saves an account's fields; those left out keep their value (the password is set separately). */
export function updateUser(store: CanonicalStore, rawIndex: string, b: Raw): void {
  store.write({ type: 'updateUser', payload: { index: rawIndex, ...accountFields(b) } }, tx => {
    const a = accountAt(store, rawIndex);
    const current = { username: a.username, role: a.role, privilege_level: a.privilegeLevel, description: a.description };
    updateDeviceAccount(tx, { accountId: a.id, ...accountFields({ ...current, ...b }) });
  });
}

export function deleteUser(store: CanonicalStore, rawIndex: string): void {
  store.write({ type: 'deleteUser', payload: { index: rawIndex } }, tx => deleteDeviceAccount(tx, { accountId: accountAt(store, rawIndex).id }));
}

export function setUserPassword(store: CanonicalStore, rawIndex: string, b: Raw): void {
  const password = checkPassword(b);
  setSecret(store, { kind: 'accountPassword', accountId: accountAt(store, rawIndex).id, password });
}

// ---- SNMP and syslog ----

/** The view and group names, and whether SNMP is included in configs. */
export function saveSnmp(store: CanonicalStore, b: Raw): void {
  const details: Raw = {};
  if (b.view_name !== undefined) details.snmpViewName = text(b.view_name);
  if (b.group_name !== undefined) details.snmpGroupName = text(b.group_name);
  if (b.enabled !== undefined) details.snmpIncluded = !!b.enabled;
  store.write({ type: 'saveSnmp', payload: { details } }, tx => updateDeviceSettings(tx, { details }));
}

/** Stores the SNMP passwords given; a blank one keeps the stored secret. */
function setSnmpSecrets(store: CanonicalStore, snmpUserId: string, b: Raw): void {
  for (const which of ['auth', 'priv'] as const) {
    const value = b[`${which}_password`];
    if (value) setSecret(store, { kind: 'snmpSecret', snmpUserId, which, value: String(value) });
  }
}

export function createSnmpUser(store: CanonicalStore, b: Raw): void {
  if (!String(b.auth_password ?? '').trim() || !String(b.priv_password ?? '').trim()) throw new AppError('Auth and privacy passwords are required', 400);
  const fields = { username: String(b.username ?? ''), description: text(b.description) };
  store.write({ type: 'createSnmpUser', payload: fields }, tx => {
    setSnmpSecrets(store, createSnmpUserRecord(tx, fields), b);
  });
}

export function updateSnmpUser(store: CanonicalStore, rawIndex: string, b: Raw): void {
  store.write({ type: 'updateSnmpUser', payload: { index: rawIndex, username: b.username, description: b.description } }, tx => {
    const users = settings(store).snmpUsers;
    const user = users[listIndex(rawIndex, users.length)]!;
    updateSnmpUserRecord(tx, { snmpUserId: user.id, username: String(b.username ?? user.username), description: b.description === undefined ? user.description : text(b.description) });
    setSnmpSecrets(store, user.id, b);
  });
}

export function deleteSnmpUser(store: CanonicalStore, rawIndex: string): void {
  store.write({ type: 'deleteSnmpUser', payload: { index: rawIndex } }, tx => {
    const users = settings(store).snmpUsers;
    deleteSnmpUserRecord(tx, { snmpUserId: users[listIndex(rawIndex, users.length)]!.id });
  });
}

export function addSnmpAllowlistEntry(store: CanonicalStore, b: Raw): void {
  if (!b.ip || !b.description) throw new AppError('IP and description are required', 400);
  const entry = { ip: String(b.ip), description: String(b.description) };
  store.write({ type: 'addSnmpAllowlistEntry', payload: entry }, tx => setSnmpAllowlist(tx, { entries: [...settings(store).snmpAllowlist, entry] }));
}

export function removeSnmpAllowlistEntry(store: CanonicalStore, rawIndex: string): void {
  store.write({ type: 'removeSnmpAllowlistEntry', payload: { index: rawIndex } }, tx => {
    const list = settings(store).snmpAllowlist;
    const index = listIndex(rawIndex, list.length);
    setSnmpAllowlist(tx, { entries: list.filter((_, i) => i !== index) });
  });
}

/** The syslog format, and whether syslog is included in configs. */
export function saveSyslog(store: CanonicalStore, b: Raw): void {
  const details: Raw = {};
  if (b.format !== undefined) details.syslogFormat = text(b.format);
  if (b.enabled !== undefined) details.syslogIncluded = !!b.enabled;
  store.write({ type: 'saveSyslog', payload: { details } }, tx => updateDeviceSettings(tx, { details }));
}

const syslogHost = (b: Raw) => ({
  hostname: String(b.hostname ?? ''),
  port: b.port == null || b.port === '' ? null : Number(b.port),
  protocol: b.protocol ?? null,
  description: text(b.description),
});
const currentHosts = (store: CanonicalStore) => settings(store).syslogHosts.map(h => ({ hostname: h.hostname, port: h.port, protocol: h.protocol, description: h.description }));

export function addSyslogHost(store: CanonicalStore, b: Raw): void {
  const host = syslogHost(b);
  store.write({ type: 'addSyslogHost', payload: host }, tx => setSyslogHosts(tx, { hosts: [...currentHosts(store), host] }));
}

export function updateSyslogHost(store: CanonicalStore, rawIndex: string, b: Raw): void {
  store.write({ type: 'updateSyslogHost', payload: { index: rawIndex, ...b } }, tx => {
    const hosts = currentHosts(store);
    const index = listIndex(rawIndex, hosts.length);
    hosts[index] = syslogHost({ ...hosts[index], ...b });
    setSyslogHosts(tx, { hosts });
  });
}

export function deleteSyslogHost(store: CanonicalStore, rawIndex: string): void {
  store.write({ type: 'deleteSyslogHost', payload: { index: rawIndex } }, tx => {
    const hosts = currentHosts(store);
    const index = listIndex(rawIndex, hosts.length);
    setSyslogHosts(tx, { hosts: hosts.filter((_, i) => i !== index) });
  });
}
