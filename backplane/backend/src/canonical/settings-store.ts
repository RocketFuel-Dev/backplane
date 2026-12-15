import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CanonicalError, type Tx } from './store';
import { parseInput } from './input';
import { detailValidator } from './details';
import { ORGANIZATION_DETAIL_GROUPS, ORGANIZATION_FIELDS, OrganizationField, OrganizationValues } from '../../../shared/organization';
import {
  CONTROL_CHARS, DEVICE_SETTING_FIELDS, DEVICE_SETTING_GROUPS, DeviceSettingField, EOS_NAME, EOS_NAME_FIELDS, EOS_NAME_HINT, EOS_ROLE, EOS_ROLE_HINT,
  MAX_ALLOWLIST_ENTRIES, MAX_SYSLOG_HOSTS, OPTIONAL_SECTIONS, SYSLOG_PROTOCOLS, allowlistRange, isHostname,
  type AllowlistEntry, type SyslogHost,
} from '../../../shared/deviceSettings';
import type { AccountException, GlobalAccount } from '../../../shared/deviceAccounts';
import { accountPasswordSecret, exceptionPasswordSecret, snmpSecret } from '../secrets/names';

/** Migration 24: the contact the runbooks name for questions (Settings: Organization). */
export function migrateRunbookContact(db: DatabaseSync): void {
  db.exec('ALTER TABLE organization ADD COLUMN runbook_contact TEXT');
}

/** Migration 27: drops the login method setting. Its only value was "local", which configs always write anyway. */
export function migrateDropLoginMethod(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(device_settings)').all().map(c => String(c.name));
  if (columns.includes('authentication_method')) db.exec('ALTER TABLE device_settings DROP COLUMN authentication_method');
}

/**
 * Organization and device settings: company details, login accounts with
 * per-device exceptions, and the optional allowlist, SNMP and syslog sections. Passwords and SNMP secrets are
 * never part of a command: they are set through the secrets endpoint and stored encrypted (see secrets/).
 *
 * Company details and device settings are one row each, created on first save. Lists are saved whole, in order.
 * Per-device account exceptions are read (configs apply them) but have no screen yet, so nothing here writes them.
 */

const id = z.string().min(1).max(200);
const lineText = (max: number) => z.string().trim().max(max).refine(v => !CONTROL_CHARS.test(v), 'One line of plain text, without tabs or line breaks')
  .transform(v => (v === '' ? null : v)).nullable();
const eosName = z.string().trim().regex(EOS_NAME, EOS_NAME_HINT);
const role = z.string().trim().refine(v => v === '' || EOS_ROLE.test(v), EOS_ROLE_HINT).transform(v => (v === '' ? null : v)).nullable();
const privilegeLevel = z.number().int().min(0, 'A whole number from 0 to 15').max(15, 'A whole number from 0 to 15').nullable();
const account = { username: eosName, role, privilegeLevel, description: lineText(200) };

type Validator = z.ZodType<string | null, unknown>;
export const organizationValidators = Object.fromEntries(ORGANIZATION_DETAIL_GROUPS.flatMap(g => g.fields.map(f => [f.key, detailValidator(f.input)]))) as Record<OrganizationField, Validator>;
export const deviceSettingValidators = Object.fromEntries(DEVICE_SETTING_GROUPS.flatMap(g => g.fields.map(f => [f.key,
  EOS_NAME_FIELDS.includes(f.key) ? detailValidator(f.input).refine(v => v === null || EOS_NAME.test(v), EOS_NAME_HINT) : detailValidator(f.input)]))) as Record<DeviceSettingField, Validator>;
const organizationPatch = z.object(Object.fromEntries(ORGANIZATION_FIELDS.map(f => [f, organizationValidators[f].optional()]))).strict();
const deviceSettingsPatch = z.object({
  ...Object.fromEntries(DEVICE_SETTING_FIELDS.map(f => [f, deviceSettingValidators[f].optional()])),
  ...Object.fromEntries(OPTIONAL_SECTIONS.map(s => [s.key, z.boolean().optional()])),
}).strict();


const ipEntries = z.array(z.object({
  // One address (/32), or a range from its first address (198.51.100.0/24); the legacy app accepted a range but wrote it wrong.
  ip: z.string().trim().superRefine((value, ctx) => {
    const range = allowlistRange(value);
    if (!range) ctx.addIssue({ code: 'custom', message: 'An IPv4 address (e.g. 192.0.2.10) or a range (e.g. 198.51.100.0/24)' });
    else if (!range.aligned) ctx.addIssue({ code: 'custom', message: `A range starts at its first address: ${range.first}/${value.split('/')[1]}` });
  }),
  description: lineText(200),
}).strict()).max(MAX_ALLOWLIST_ENTRIES).refine(list => new Set(list.map(e => e.ip)).size === list.length, 'Each address can be listed once');
const syslogHosts = z.array(z.object({
  hostname: z.string().trim().refine(isHostname, 'A host name or IPv4 address'),
  port: z.number().int().min(1, 'A port from 1 to 65535').max(65535, 'A port from 1 to 65535').nullable(),
  protocol: z.enum(SYSLOG_PROTOCOLS).nullable(),
  description: lineText(200),
}).strict()).max(MAX_SYSLOG_HOSTS);
export const accountSchema = z.object(account).strict();
/** Field labels for rejected settings, by input key (lists: by item field). */
const LABELS: Record<string, string> = {
  ...Object.fromEntries(ORGANIZATION_DETAIL_GROUPS.flatMap(g => g.fields.map(f => [f.key, `${g.title === 'Company' ? '' : `${g.title} `}${f.label.toLowerCase()}`.trim()]))),
  ...Object.fromEntries(DEVICE_SETTING_GROUPS.flatMap(g => g.fields.map(f => [f.key, `${g.title} ${f.label.toLowerCase()}`]))),
  username: 'Username', role: 'Role', privilegeLevel: 'Privilege level', description: 'Description', account: 'Account',
  ip: 'address', hostname: 'host', port: 'port', protocol: 'protocol',
};
const column = (field: string) => field.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
const textOrNull = (v: unknown) => (v == null ? null : String(v));
const numOrNull = (v: unknown) => (v == null ? null : Number(v));

export interface DeviceSettingsRead {
  details: Record<DeviceSettingField, string | null>;
  allowlistIncluded: boolean; snmpIncluded: boolean; syslogIncluded: boolean;
  allowlist: AllowlistEntry[]; snmpAllowlist: AllowlistEntry[]; syslogHosts: SyslogHost[];
  snmpUsers: { id: string; username: string; description: string | null; authSet: boolean; privSet: boolean }[];
}

/** Settings part of the snapshot. Secret values never appear; only whether one is stored. */
export function settingsSnapshot(db: DatabaseSync) {
  const secrets = new Set(db.prepare('SELECT name FROM secrets').all().map(r => String(r.name)));
  const org = db.prepare('SELECT * FROM organization WHERE id = 1').get();
  const organization = { ...Object.fromEntries(ORGANIZATION_FIELDS.map(f => [f, textOrNull(org?.[column(f)])])) as OrganizationValues };
  const ds = db.prepare('SELECT * FROM device_settings WHERE id = 1').get();
  const list = (table: string) => db.prepare(`SELECT ip, description FROM ${table} ORDER BY ordinal`).all().map(r => ({ ip: String(r.ip), description: textOrNull(r.description) }));
  const deviceSettings: DeviceSettingsRead = {
    details: Object.fromEntries(DEVICE_SETTING_FIELDS.map(f => [f, textOrNull(ds?.[column(f)])])) as Record<DeviceSettingField, string | null>,
    allowlistIncluded: ds?.allowlist_included === 1, snmpIncluded: ds?.snmp_included === 1, syslogIncluded: ds?.syslog_included === 1,
    allowlist: list('allowlist_entries'), snmpAllowlist: list('snmp_allowlist_entries'),
    syslogHosts: db.prepare('SELECT * FROM syslog_hosts ORDER BY ordinal').all().map(r => ({
      hostname: String(r.hostname), port: numOrNull(r.port), protocol: textOrNull(r.protocol) as SyslogHost['protocol'], description: textOrNull(r.description),
    })),
    snmpUsers: db.prepare('SELECT * FROM snmp_users ORDER BY ordinal').all().map(r => ({
      id: String(r.id), username: String(r.username), description: textOrNull(r.description),
      authSet: secrets.has(snmpSecret(String(r.id), 'auth')), privSet: secrets.has(snmpSecret(String(r.id), 'priv')),
    })),
  };
  const deviceAccounts = db.prepare('SELECT * FROM device_accounts ORDER BY ordinal').all().map(r => ({
    id: String(r.id), ordinal: Number(r.ordinal), username: String(r.username), role: textOrNull(r.role), privilegeLevel: numOrNull(r.privilege_level),
    description: textOrNull(r.description), passwordSet: secrets.has(accountPasswordSecret(String(r.id))),
  })) satisfies (GlobalAccount & { passwordSet: boolean })[];
  const deviceAccountExceptions = db.prepare('SELECT * FROM device_account_exceptions ORDER BY device_id, id').all().map(r => ({
    id: String(r.id), deviceId: String(r.device_id), kind: String(r.kind) as AccountException['kind'], accountId: textOrNull(r.account_id),
    ordinal: numOrNull(r.ordinal), username: textOrNull(r.username), role: textOrNull(r.role), privilegeLevel: numOrNull(r.privilege_level),
    description: textOrNull(r.description), passwordSet: secrets.has(exceptionPasswordSecret(String(r.id))),
  })) satisfies (AccountException & { passwordSet: boolean })[];
  return { organization, deviceSettings, deviceAccounts, deviceAccountExceptions };
}

const schemas = {
  organization: z.object({ details: organizationPatch }).strict(),
  deviceSettings: z.object({ details: deviceSettingsPatch }).strict(),
  allowlist: z.object({ entries: ipEntries }).strict(),
  syslogHosts: z.object({ hosts: syslogHosts }).strict(),
  snmpUser: z.object({ username: eosName, description: lineText(200) }).strict(),
  snmpUserId: z.object({ snmpUserId: id }).strict(),
  account: accountSchema,
  accountId: z.object({ accountId: id }).strict(),
};
const parse = <S extends z.ZodTypeAny>(schema: S, input: unknown) => parseInput(schema, input, LABELS);
const fail = (code: string, message: string, status = 409): never => { throw new CanonicalError(code, message, status); };

/** Creates the one-row table on its first save. */
function singleton(db: DatabaseSync, table: 'organization' | 'device_settings') {
  db.prepare(`INSERT OR IGNORE INTO ${table} (id) VALUES (1)`).run();
  return db.prepare(`SELECT * FROM ${table} WHERE id = 1`).get()!;
}
function writeList(db: DatabaseSync, table: string, rows: unknown[][], columns: string[]) {
  db.prepare(`DELETE FROM ${table}`).run();
  const insert = db.prepare(`INSERT INTO ${table} (ordinal, ${columns.join(', ')}) VALUES (?, ${columns.map(() => '?').join(', ')})`);
  rows.forEach((row, ordinal) => insert.run(ordinal, ...(row as (string | number | null)[])));
}
function nextOrdinal(db: DatabaseSync, table: string): number {
  const row = db.prepare(`SELECT max(ordinal) + 1 AS next FROM ${table}`).get();
  return row?.next == null ? 0 : Number(row.next);
}
function deleteSecrets(db: DatabaseSync, ...names: string[]) {
  for (const name of names) db.prepare('DELETE FROM secrets WHERE name = ?').run(name);
}
/** A username may name one global account, or device-only accounts on devices; never both (no duplicate effective usernames). */
function requireGlobalUsernameFree(db: DatabaseSync, username: string, accountId: string | null) {
  if (db.prepare('SELECT id FROM device_accounts WHERE username = ? AND id IS NOT ?').get(username, accountId)) fail('DUPLICATE_USERNAME', `There is already an account named ${username}`);
  const devices = db.prepare(`SELECT d.name FROM device_account_exceptions e JOIN devices d ON d.id = e.device_id
    WHERE e.kind = 'device-only' AND e.username = ? ORDER BY d.name`).all(username).map(r => String(r.name));
  if (devices.length) fail('DUPLICATE_USERNAME', `${username} is a device-only account on ${devices.join(', ')}; rename or remove it there first`);
}
function requireAccount(db: DatabaseSync, accountId: string) {
  const row = db.prepare('SELECT * FROM device_accounts WHERE id = ?').get(accountId);
  if (!row) fail('NOT_FOUND', 'Referenced account does not exist', 404);
  return row!;
}

/** Saves the company details given; fields left out keep their value. */
export function updateOrganization({ db }: Tx, input: z.input<typeof schemas.organization>): void {
  const p = parse(schemas.organization, input);
  singleton(db, 'organization');
  for (const [f, v] of Object.entries(p.details)) if (v !== undefined) db.prepare(`UPDATE organization SET ${column(f)} = ? WHERE id = 1`).run(v as string | null);
}

/** Saves the device settings given, including the include switches; fields left out keep their value. */
export function updateDeviceSettings({ db }: Tx, input: z.input<typeof schemas.deviceSettings>): void {
  const p = parse(schemas.deviceSettings, input);
  singleton(db, 'device_settings');
  for (const [f, v] of Object.entries(p.details)) {
    if (v !== undefined) db.prepare(`UPDATE device_settings SET ${column(f)} = ? WHERE id = 1`).run(typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | null));
  }
}

export function setAllowlist({ db }: Tx, input: z.input<typeof schemas.allowlist>): void {
  const p = parse(schemas.allowlist, input);
  writeList(db, 'allowlist_entries', p.entries.map(e => [e.ip, e.description]), ['ip', 'description']);
}

export function setSnmpAllowlist({ db }: Tx, input: z.input<typeof schemas.allowlist>): void {
  const p = parse(schemas.allowlist, input);
  writeList(db, 'snmp_allowlist_entries', p.entries.map(e => [e.ip, e.description]), ['ip', 'description']);
}

export function setSyslogHosts({ db }: Tx, input: z.input<typeof schemas.syslogHosts>): void {
  const p = parse(schemas.syslogHosts, input);
  writeList(db, 'syslog_hosts', p.hosts.map(h => [h.hostname, h.port, h.protocol, h.description]), ['hostname', 'port', 'protocol', 'description']);
}

export function createSnmpUser({ db }: Tx, input: z.input<typeof schemas.snmpUser>): string {
  const p = parse(schemas.snmpUser, input);
  if (db.prepare('SELECT 1 FROM snmp_users WHERE username = ?').get(p.username)) fail('DUPLICATE_USERNAME', `There is already an SNMP user named ${p.username}`);
  const id = randomUUID();
  db.prepare('INSERT INTO snmp_users (ordinal, id, username, description) VALUES (?, ?, ?, ?)').run(nextOrdinal(db, 'snmp_users'), id, p.username, p.description);
  return id;
}

export function updateSnmpUser({ db }: Tx, input: z.input<typeof schemas.snmpUser> & { snmpUserId: string }): void {
  const { snmpUserId } = parse(schemas.snmpUserId, { snmpUserId: input.snmpUserId });
  const p = parse(schemas.snmpUser, { username: input.username, description: input.description });
  if (!db.prepare('SELECT 1 FROM snmp_users WHERE id = ?').get(snmpUserId)) fail('NOT_FOUND', 'Referenced SNMP user does not exist', 404);
  if (db.prepare('SELECT 1 FROM snmp_users WHERE username = ? AND id != ?').get(p.username, snmpUserId)) fail('DUPLICATE_USERNAME', `There is already an SNMP user named ${p.username}`);
  db.prepare('UPDATE snmp_users SET username = ?, description = ? WHERE id = ?').run(p.username, p.description, snmpUserId);
}

/** Removes an SNMP user and its stored secrets. */
export function deleteSnmpUser({ db }: Tx, input: { snmpUserId: string }): void {
  const { snmpUserId } = parse(schemas.snmpUserId, input);
  if (!db.prepare('DELETE FROM snmp_users WHERE id = ?').run(snmpUserId).changes) fail('NOT_FOUND', 'Referenced SNMP user does not exist', 404);
  deleteSecrets(db, snmpSecret(snmpUserId, 'auth'), snmpSecret(snmpUserId, 'priv'));
}

export function createDeviceAccount({ db }: Tx, input: z.input<typeof schemas.account>): string {
  const p = parse(schemas.account, input);
  requireGlobalUsernameFree(db, p.username, null);
  const id = randomUUID();
  db.prepare('INSERT INTO device_accounts (id, ordinal, username, role, privilege_level, description) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, nextOrdinal(db, 'device_accounts'), p.username, p.role, p.privilegeLevel, p.description);
  return id;
}

export function updateDeviceAccount({ db }: Tx, input: z.input<typeof schemas.account> & { accountId: string }): void {
  const { accountId, ...fields } = input;
  parse(schemas.accountId, { accountId });
  const p = parse(schemas.account, fields);
  const row = requireAccount(db, accountId);
  if (row.username !== p.username) requireGlobalUsernameFree(db, p.username, accountId);
  db.prepare('UPDATE device_accounts SET username = ?, role = ?, privilege_level = ?, description = ? WHERE id = ?')
    .run(p.username, p.role, p.privilegeLevel, p.description, accountId);
}

/** Removes a global account and its password, unless a device overrides or excludes it. */
export function deleteDeviceAccount({ db }: Tx, input: { accountId: string }): void {
  const { accountId } = parse(schemas.accountId, input);
  const row = requireAccount(db, accountId);
  const devices = db.prepare('SELECT DISTINCT d.name FROM device_account_exceptions e JOIN devices d ON d.id = e.device_id WHERE e.account_id = ? ORDER BY d.name')
    .all(accountId).map(r => String(r.name));
  if (devices.length) fail('ACCOUNT_IN_USE', `${String(row.username)} is overridden or excluded on ${devices.join(', ')}; reset it there first`);
  db.prepare('DELETE FROM device_accounts WHERE id = ?').run(accountId);
  deleteSecrets(db, accountPasswordSecret(accountId));
}
