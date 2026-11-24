/**
 * Secret names (SecretRef.key). Accounts and SNMP users are keyed by their stable IDs, so renaming one keeps its
 * secret, and a device's override has its own password.
 */
export const accountPasswordSecret = (accountId: string) => `device-account:${accountId}:password-hash`;
export const exceptionPasswordSecret = (exceptionId: string) => `device-account-exception:${exceptionId}:password-hash`;
export const snmpSecret = (snmpUserId: string, which: 'auth' | 'priv') => `snmp-user:${snmpUserId}:${which}`;
export const unlockCodeSecret = (deviceId: string) => `device:${deviceId}:unlock-code`;
