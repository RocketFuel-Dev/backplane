import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import { asyncHandler } from '../middleware/errorHandlers';
import { addAllowlistEntry, removeAllowlistEntry, saveCompanyInformation, saveIncludedSections } from '../services/settings';

/** Company information and the management allowlist (Settings: Organization and Security tabs). */

type Raw = Record<string, any>;
const s0 = (v: unknown) => (v == null ? '' : String(v));

export function companyInformation(store: CanonicalStore): Raw {
  const o = store.snapshot().organization;
  return {
    legal_name: s0(o.legalName),
    short_name: s0(o.shortName),
    business_address: s0(o.businessAddress),
    runbook_contact: s0(o.runbookContact),
    contact: {
      primary: { name: s0(o.primaryContactName), title: s0(o.primaryContactTitle), phone: s0(o.primaryContactPhone), email: s0(o.primaryContactEmail) },
      authorized_signatory: { name: s0(o.signatoryName), title: s0(o.signatoryTitle), phone: s0(o.signatoryPhone), email: s0(o.signatoryEmail) },
    },
  };
}

export function networkManagement(store: CanonicalStore): Raw {
  const d = store.snapshot().deviceSettings;
  return {
    whitelisted_ips: d.allowlist.map(e => ({ ip: e.ip, description: s0(e.description) })),
    telemetry: { placeholder_field: true },
    snmp: snmpConfig(store),
    syslog: syslogConfig(store),
    included: { allowlist: d.allowlistIncluded, snmp: d.snmpIncluded, syslog: d.syslogIncluded },
  };
}

/** SNMP users without their secrets: those are stored encrypted and never returned. */
export function snmpConfig(store: CanonicalStore): Raw {
  const d = store.snapshot().deviceSettings;
  return {
    enabled: d.snmpIncluded,
    view_name: s0(d.details.snmpViewName),
    group_name: s0(d.details.snmpGroupName),
    whitelisted_ips: d.snmpAllowlist.map(e => ({ ip: e.ip, description: s0(e.description) })),
    users: d.snmpUsers.map(u => ({ id: u.id, username: u.username, description: s0(u.description), auth_password: '', priv_password: '', auth_set: u.authSet, priv_set: u.privSet })),
  };
}

export function syslogConfig(store: CanonicalStore): Raw {
  const d = store.snapshot().deviceSettings;
  return {
    enabled: d.syslogIncluded,
    format: d.details.syslogFormat ?? 'rfc5424',
    hosts: d.syslogHosts.map(h => ({ hostname: h.hostname, port: h.port ?? 514, protocol: h.protocol ?? 'udp', ...(h.description ? { description: h.description } : {}) })),
  };
}

export function createSettingsRoutes(store: CanonicalStore): express.Router {
  const router = express.Router();

  router.get('/settings/company-information', asyncHandler(async (_req: any, res: any) => {
    res.json({ success: true, data: companyInformation(store) });
  }));

  router.put('/settings/company-information', asyncHandler(async (req: any, res: any) => {
    saveCompanyInformation(store, req.body ?? {});
    res.json({ success: true, data: companyInformation(store), message: 'Company information updated successfully.' });
  }));

  router.get('/settings/network-management', asyncHandler(async (_req: any, res: any) => {
    res.json({ success: true, data: networkManagement(store) });
  }));

  // Which sections generated configs include (the allowlist, SNMP, syslog).
  router.put('/settings/network-management/included', asyncHandler(async (req: any, res: any) => {
    saveIncludedSections(store, req.body ?? {});
    res.json({ success: true, data: networkManagement(store).included, message: 'Configuration sections updated.' });
  }));

  router.post('/settings/network-management/whitelist', asyncHandler(async (req: any, res: any) => {
    addAllowlistEntry(store, req.body ?? {});
    res.json({ success: true, data: networkManagement(store).whitelisted_ips, message: 'IP address added to whitelist.' });
  }));

  router.delete('/settings/network-management/whitelist/:index', asyncHandler(async (req: any, res: any) => {
    removeAllowlistEntry(store, req.params.index);
    res.json({ success: true, data: networkManagement(store).whitelisted_ips, message: 'IP address removed from whitelist.' });
  }));

  return router;
}
