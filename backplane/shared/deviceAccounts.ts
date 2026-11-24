import type { AccountFields, AccountSource } from './deviceSettings';

/**
 * Effective device accounts (individual account overrides). A device inherits every global account,
 * except where it has an exception: an override replaces that account on the device (whole account, password
 * included), an exclusion leaves it out, and a device-only account is added after the global ones. Removing an
 * exception (reset) brings back the global account. No row means inherit.
 */
export interface GlobalAccount extends AccountFields { id: string; ordinal: number }
export interface AccountException {
  id: string; deviceId: string; kind: 'override' | 'device-only' | 'exclude';
  accountId: string | null; ordinal: number | null; username: string | null;
  role: string | null; privilegeLevel: number | null; description: string | null;
}

export interface DeviceAccountRow extends AccountFields {
  source: AccountSource;
  /** The global account (inherited, overridden or excluded). */
  accountId: string | null;
  /** The device's exception (overridden, device-only or excluded). */
  exceptionId: string | null;
}

/** Every account as it applies to one device, excluded ones included, in config order. */
export function deviceAccountRows(accounts: readonly GlobalAccount[], exceptions: readonly AccountException[], deviceId: string): DeviceAccountRow[] {
  const own = exceptions.filter(e => e.deviceId === deviceId);
  const rows: DeviceAccountRow[] = [...accounts].sort((a, b) => a.ordinal - b.ordinal).map(a => {
    const e = own.find(x => x.accountId === a.id);
    if (!e) return { username: a.username, role: a.role, privilegeLevel: a.privilegeLevel, description: a.description, source: 'inherited', accountId: a.id, exceptionId: null };
    if (e.kind === 'exclude') return { username: a.username, role: a.role, privilegeLevel: a.privilegeLevel, description: a.description, source: 'excluded', accountId: a.id, exceptionId: e.id };
    return { username: a.username, role: e.role, privilegeLevel: e.privilegeLevel, description: e.description, source: 'overridden', accountId: a.id, exceptionId: e.id };
  });
  const deviceOnly = own.filter(e => e.kind === 'device-only').sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0));
  return [...rows, ...deviceOnly.map((e): DeviceAccountRow => ({
    username: e.username ?? '', role: e.role, privilegeLevel: e.privilegeLevel, description: e.description, source: 'device-only', accountId: null, exceptionId: e.id,
  }))];
}

/** The accounts a device's config gets: every row except excluded ones. */
export const effectiveDeviceAccounts = (accounts: readonly GlobalAccount[], exceptions: readonly AccountException[], deviceId: string) =>
  deviceAccountRows(accounts, exceptions, deviceId).filter(r => r.source !== 'excluded');
