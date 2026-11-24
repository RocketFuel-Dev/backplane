import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import { asyncHandler } from '../middleware/errorHandlers';
import { snmpConfig, syslogConfig } from './settings';
import { notYet } from './notYet';
import {
  addSnmpAllowlistEntry, addSyslogHost, createSnmpUser, deleteSnmpUser, deleteSyslogHost, removeSnmpAllowlistEntry, saveSnmp, saveSyslog,
  updateSnmpUser, updateSyslogHost,
} from '../services/settings';

/** SNMP and syslog settings (Settings: Monitoring tab). SNMP secrets are write-only. */

export function createMonitoringRoutes(store: CanonicalStore): express.Router {
  const router = express.Router();
  /** Runs a settings action, then answers with the part of the settings the screen shows. */
  const handle = (action: (req: any) => void, data: () => unknown, message: string, status = 200) => asyncHandler(async (req: any, res: any) => {
    action(req);
    res.status(status).json({ success: true, data: data(), message });
  });
  const users = () => snmpConfig(store).users;
  const hosts = () => syslogConfig(store).hosts;

  router.get('/snmp', asyncHandler(async (_req: any, res: any) => { res.json({ success: true, data: snmpConfig(store) }); }));
  router.put('/snmp', handle(req => saveSnmp(store, req.body ?? {}), () => snmpConfig(store), 'SNMP configuration updated successfully.'));
  router.get('/snmp/users', asyncHandler(async (_req: any, res: any) => { res.json({ success: true, data: users() }); }));
  router.post('/snmp/users', handle(req => createSnmpUser(store, req.body ?? {}), users, 'SNMP user created successfully.', 201));
  router.put('/snmp/users/:index', handle(req => updateSnmpUser(store, req.params.index, req.body ?? {}), users, 'SNMP user updated successfully.'));
  router.delete('/snmp/users/:index', handle(req => deleteSnmpUser(store, req.params.index), users, 'SNMP user deleted successfully.'));
  router.post('/snmp/whitelist', handle(req => addSnmpAllowlistEntry(store, req.body ?? {}), () => snmpConfig(store).whitelisted_ips, 'IP added to SNMP whitelist.', 201));
  router.delete('/snmp/whitelist/:index', handle(req => removeSnmpAllowlistEntry(store, req.params.index), () => snmpConfig(store).whitelisted_ips, 'IP removed from SNMP whitelist.'));

  router.get('/syslog', asyncHandler(async (_req: any, res: any) => { res.json({ success: true, data: syslogConfig(store) }); }));
  router.put('/syslog', handle(req => saveSyslog(store, req.body ?? {}), () => syslogConfig(store), 'Syslog configuration updated successfully.'));
  router.get('/syslog/hosts', asyncHandler(async (_req: any, res: any) => { res.json({ success: true, data: hosts() }); }));
  router.post('/syslog/hosts', handle(req => addSyslogHost(store, req.body ?? {}), hosts, 'Syslog host added successfully.', 201));
  router.put('/syslog/hosts/:index', handle(req => updateSyslogHost(store, req.params.index, req.body ?? {}), hosts, 'Syslog host updated successfully.'));
  router.delete('/syslog/hosts/:index', handle(req => deleteSyslogHost(store, req.params.index), hosts, 'Syslog host deleted successfully.'));

  return notYet(router);
}
