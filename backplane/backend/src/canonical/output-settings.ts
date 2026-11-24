import type { CanonicalStore } from './store';
import type { DeviceSettings, Organization, SecretRef } from '../../../shared/outputView';
import { effectiveDeviceAccounts } from '../../../shared/deviceAccounts';
import { accountPasswordSecret, exceptionPasswordSecret, snmpSecret } from '../secrets/names';

/**
 * Company details and device settings as the output view needs them, read from the model (for the view builder;
 * replaces reading `company_information`, `network_management` and `user_management` from legacy records).
 * Secrets are references, resolved at generation time with createSecretResolver().
 */
type Snapshot = ReturnType<CanonicalStore['snapshot']>;
const ref = (key: string): SecretRef => ({ kind: 'secret', key });

export function organizationView(s: Snapshot): Organization {
  const o = s.organization;
  const contact = (name: string | null, title: string | null, phone: string | null, email: string | null) =>
    [name, title, phone, email].some(v => v !== null) ? { name, title, phone, email } : null;
  return {
    legalName: o.legalName, shortName: o.shortName, address: o.businessAddress,
    primaryContact: contact(o.primaryContactName, o.primaryContactTitle, o.primaryContactPhone, o.primaryContactEmail),
    signatory: contact(o.signatoryName, o.signatoryTitle, o.signatoryPhone, o.signatoryEmail),
    runbookContact: o.runbookContact,
  };
}

/** One device's settings: its effective accounts (global ones with its exceptions) and the included sections. */
export function deviceSettingsView(s: Snapshot, deviceId: string): DeviceSettings {
  const d = s.deviceSettings;
  return {
    accounts: effectiveDeviceAccounts(s.deviceAccounts, s.deviceAccountExceptions, deviceId).map(a => ({
      username: a.username, role: a.role, privilegeLevel: a.privilegeLevel, description: a.description,
      password: ref(a.exceptionId ? exceptionPasswordSecret(a.exceptionId) : accountPasswordSecret(a.accountId!)),
    })),
    allowlist: d.allowlistIncluded ? d.allowlist.map(e => ({ ip: e.ip, description: e.description })) : null,
    snmp: d.snmpIncluded ? {
      groupName: d.details.snmpGroupName, viewName: d.details.snmpViewName,
      users: d.snmpUsers.map(u => ({ username: u.username, description: u.description, auth: ref(snmpSecret(u.id, 'auth')), priv: ref(snmpSecret(u.id, 'priv')) })),
      allowlist: d.snmpAllowlist.map(e => e.ip),
    } : null,
    syslog: d.syslogIncluded ? { format: d.details.syslogFormat, hosts: d.syslogHosts.map(h => ({ ...h })) } : null,
  };
}
