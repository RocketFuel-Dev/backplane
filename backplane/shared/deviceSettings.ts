import { detailFields, text, type DetailGroup, type FieldOf } from './details';

/**
 * Settings written into every generated device config: login accounts and the optional allowlist, SNMP and
 * syslog sections. A section is only written when it is included; a stored value alone doesn't
 * include it. The checks match what the config renderer accepts, so anything saved here can be rendered.
 */

/** EOS name token: usernames, SNMP view and group names, the syslog format. */
export const EOS_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export const EOS_NAME_HINT = 'Letters, digits, ".", "_" or "-", starting with a letter or digit (up to 64)';
/** EOS role name. */
export const EOS_ROLE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const EOS_ROLE_HINT = 'Letters, digits, "_" or "-", starting with a letter or digit (up to 64)';

export const DEVICE_SETTING_GROUPS = [
  { title: 'Login', fields: [
    { key: 'authenticationMethod', label: 'Login method', input: { kind: 'choice', options: ['local'] } },
  ] },
  { title: 'SNMP', fields: [
    { key: 'snmpViewName', label: 'View name', input: text(64, 'e.g. MONITOR') },
    { key: 'snmpGroupName', label: 'Group name', input: text(64, 'e.g. NMS') },
  ] },
  { title: 'Syslog', fields: [
    { key: 'syslogFormat', label: 'Message format', input: text(64, 'e.g. rfc5424') },
  ] },
] as const satisfies readonly DetailGroup[];

export type DeviceSettingField = FieldOf<typeof DEVICE_SETTING_GROUPS>;
export const DEVICE_SETTING_FIELDS = detailFields(DEVICE_SETTING_GROUPS);
/** Fields that must be EOS name tokens when set. */
export const EOS_NAME_FIELDS: readonly DeviceSettingField[] = ['snmpViewName', 'snmpGroupName', 'syslogFormat'];

export const OPTIONAL_SECTIONS = [
  { key: 'allowlistIncluded', label: 'Management allowlist' },
  { key: 'snmpIncluded', label: 'SNMP' },
  { key: 'syslogIncluded', label: 'Syslog' },
] as const;
export type OptionalSection = (typeof OPTIONAL_SECTIONS)[number]['key'];

export const MAX_ALLOWLIST_ENTRIES = 50;
export const MAX_SYSLOG_HOSTS = 10;
export const SYSLOG_PROTOCOLS = ['udp', 'tcp'] as const;

export interface AllowlistEntry { ip: string; description: string | null }
export interface SyslogHost { hostname: string; port: number | null; protocol: (typeof SYSLOG_PROTOCOLS)[number] | null; description: string | null }

/** A device login account, global or one device's own. Passwords are stored separately, as hashes only. */
export interface AccountFields { username: string; role: string | null; privilegeLevel: number | null; description: string | null }

/** Where a device's effective account comes from. */
export type AccountSource = 'inherited' | 'overridden' | 'device-only' | 'excluded';

/** Characters the config can't carry in a description or comment: tabs, line breaks and other control characters. */
export const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** True for a valid IPv4 address (the config's access lists are IPv4). */
export function isIPv4(value: string): boolean {
  const parts = value.split('.');
  return parts.length === 4 && parts.every(p => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255);
}

const toNumber = (address: string) => address.split('.').reduce((n, part) => n * 256 + Number(part), 0);
const toAddress = (n: number) => [24, 16, 8, 0].map(shift => Math.floor(n / 2 ** shift) % 256).join('.');

/**
 * The addresses an allowlist entry covers: one address (written alone, it is /32), or a range written as its first
 * address and prefix length (198.51.100.0/24). Null when the entry is neither; `first` is where a range written
 * from another address should start.
 */
export function allowlistRange(value: string): { first: string; last: string; count: number; aligned: boolean } | null {
  const [address, prefix, ...rest] = value.split('/');
  if (rest.length || !address || !isIPv4(address)) return null;
  if (prefix === undefined) return { first: address, last: address, count: 1, aligned: true };
  if (!/^(0|[1-9]\d?)$/.test(prefix) || Number(prefix) > 32) return null;
  const count = 2 ** (32 - Number(prefix));
  const start = Math.floor(toNumber(address) / count) * count;
  return { first: toAddress(start), last: toAddress(start + count - 1), count, aligned: start === toNumber(address) };
}

/** True for an allowlist entry the config can carry: an address, or a range from its first address. */
export function isAllowlistEntry(value: string): boolean {
  return allowlistRange(value)?.aligned === true;
}

/** A host name or IPv4 address, as the config renderer accepts for syslog hosts. */
export function isHostname(value: string): boolean {
  if (value.length > 244) return false;
  if (isIPv4(value)) return true;
  if (/^[\d.]+$/.test(value)) return false;
  return /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(value);
}
