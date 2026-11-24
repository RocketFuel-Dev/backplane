import { CanonicalStore } from '../../src/canonical/store';
import { loadModel, siteId as resolveSite, type Model } from '../../src/views/model';
import { siteDevices } from '../../src/views/sites';
import { createSite } from '../../src/services/sites';
import { createFiber } from '../../src/services/fibers';
import { addInventory, assignInventory } from '../../src/services/inventory';
import { activePatchForInterface, assignPort, editConnection, setConnectionStatus, setIpConfig } from '../../src/services/patchMatrix';
import { addAllowlistEntry, addSnmpAllowlistEntry, addSyslogHost, createSnmpUser, saveCompanyInformation, saveSnmp, saveSyslog } from '../../src/services/settings';
import { setSecret, setUnlockCode } from '../../src/services/secrets';
import { createDeviceAccount, updateDeviceSettings } from '../../src/canonical/settings-store';
import { change } from './model';

/**
 * Test data, built through the services as the screens build it. Sites and fibers are the bodies the site and fiber
 * forms send; connections and stock are what the patch matrix and inventory screens do with them.
 */

type Raw = Record<string, any>;

export interface Connection {
  site: string;
  fiber: string;
  port: string;
  iface: string;
  /** The device's hostname, when the site has more than one. */
  device?: string;
  /** Through a converter (its hostname). */
  via?: string;
  status?: 'planned' | 'in-progress' | 'installed' | 'decommissioned';
  connectorType?: string;
  cableType?: string;
  description?: string;
  /** The IP settings the patch matrix saves (ip_config). */
  ip?: Raw;
  /** More connection details, as the connection's edit form sends them. */
  details?: Raw;
}

export interface Stock {
  /** A site code; the warehouse when absent. */
  site?: string | undefined;
  /** The body the inventory screen's add form sends. */
  item: Raw;
  /** Assigned to the connection on this interface at `site`, before connections get their status. */
  assignTo?: string | undefined;
}

/** The Settings screens' saves. Secrets (passwords, SNMP secrets, unlock codes) need `keyFile`. */
export interface Settings {
  /** The company information form. */
  company?: Raw;
  allowlist?: Raw[];
  /** View and group names, and whether SNMP is in configs (`enabled`). */
  snmp?: Raw;
  snmpUsers?: Raw[];
  snmpAllowlist?: Raw[];
  /** The format, and whether syslog is in configs (`enabled`). */
  syslog?: Raw;
  syslogHosts?: Raw[];
  /** Global login accounts, with a `password` or a sha512-crypt `hash`, or neither. */
  accounts?: Raw[];
  /** Device settings no screen sets yet (whether the allowlist is in configs, the login method), by field. */
  deviceSettings?: Raw;
}

export interface Deployment {
  settings?: Settings;
  sites?: Raw[];
  fibers?: Raw[];
  stock?: Stock[];
  connections?: Connection[];
  /** Transceiver unlock codes, by switch hostname. */
  unlockCodes?: Record<string, string>;
}

const deviceNamed = (m: Model, siteCode: string, hostname: string | undefined) => {
  if (!hostname) return null;
  const found = siteDevices(m, resolveSite(m, siteCode)!).find(d => d.device.name === hostname);
  if (!found) throw new Error(`No device ${hostname} at ${siteCode}`);
  return found.device.id;
};

/** Runs `fn` with BACKPLANE_SECRET_KEY_FILE set, as the server has it (the services read the key from there). */
export function withKeyFile<T>(keyFile: string | undefined, fn: () => T): T {
  if (!keyFile) return fn();
  const saved = process.env.BACKPLANE_SECRET_KEY_FILE;
  process.env.BACKPLANE_SECRET_KEY_FILE = keyFile;
  try { return fn(); } finally { if (saved === undefined) delete process.env.BACKPLANE_SECRET_KEY_FILE; else process.env.BACKPLANE_SECRET_KEY_FILE = saved; }
}

function saveSettings(store: CanonicalStore, s: Settings): void {
  if (s.company) saveCompanyInformation(store, s.company);
  for (const entry of s.allowlist ?? []) addAllowlistEntry(store, entry);
  if (s.snmp) saveSnmp(store, s.snmp);
  for (const user of s.snmpUsers ?? []) createSnmpUser(store, user);
  for (const entry of s.snmpAllowlist ?? []) addSnmpAllowlistEntry(store, entry);
  if (s.syslog) saveSyslog(store, s.syslog);
  for (const host of s.syslogHosts ?? []) addSyslogHost(store, host);
  for (const a of s.accounts ?? []) {
    const accountId = change(store, createDeviceAccount, { username: a.username, role: a.role ?? null, privilegeLevel: a.privilege_level ?? null, description: a.description ?? null });
    if (a.password || a.hash) setSecret(store, { kind: 'accountPassword', accountId, ...(a.password ? { password: a.password } : { hash: a.hash }) });
  }
  if (s.deviceSettings) change(store, updateDeviceSettings, { details: s.deviceSettings });
}

/**
 * Builds the deployment in `store`: settings, sites, fibers, stock, connections and their IP settings, assignments,
 * statuses. `keyFile` is the secrets key, for the secrets in it.
 */
export function build(store: CanonicalStore, d: Deployment, keyFile?: string): void {
  withKeyFile(keyFile, () => buildIn(store, d));
}

function buildIn(store: CanonicalStore, d: Deployment): void {
  if (d.settings) saveSettings(store, d.settings);
  for (const body of d.sites ?? []) createSite(store, body);
  for (const body of d.fibers ?? []) createFiber(store, body);
  const added: [Stock, string][] = (d.stock ?? []).map(s => [s, addInventory(store, s.item, s.site ?? null)]);
  for (const c of d.connections ?? []) {
    const m = loadModel(store);
    const siteId = resolveSite(m, c.site)!;
    const deviceId = deviceNamed(m, c.site, c.device);
    const patchId = assignPort(store, siteId, { fiberId: c.fiber, patchPanelPort: c.port, switchInterface: c.iface, deviceId,
      connectorType: c.connectorType, cableType: c.cableType, description: c.description });
    if (c.via || c.details) editConnection(store, siteId, c.iface, { deviceId, ...c.details, ...(c.via ? { viaDeviceId: deviceNamed(loadModel(store), c.site, c.via) } : {}) });
    if (c.ip) setIpConfig(store, siteId, c.via ? activePatchForInterface(loadModel(store), siteId, c.iface, deviceId).id : patchId, c.ip);
  }
  for (const [s, id] of added) {
    if (!s.assignTo) continue;
    const isCable = id.startsWith('stock:');
    const kind = s.item.type === 'adapter' ? 'adapterItemId' : isCable ? 'cableItemId' : 'transceiverItemId';
    assignInventory(store, s.site!, { connectionInterface: s.assignTo, [kind]: id });
  }
  for (const c of d.connections ?? []) {
    if (!c.status || c.status === 'planned') continue;
    const m = loadModel(store);
    const siteId = resolveSite(m, c.site)!;
    if (c.status === 'decommissioned') setConnectionStatus(store, siteId, c.iface, 'installed', deviceNamed(m, c.site, c.device));
    setConnectionStatus(store, siteId, c.iface, c.status, deviceNamed(m, c.site, c.device));
  }
  for (const [hostname, code] of Object.entries(d.unlockCodes ?? {})) {
    setUnlockCode(store, loadModel(store).s.devices.find(x => x.name === hostname)!.id, code);
  }
}

/** A new store with the deployment built in it. */
export function storeWith(d: Deployment, filename = ':memory:', keyFile?: string): CanonicalStore {
  const store = new CanonicalStore(filename);
  try { build(store, d, keyFile); } catch (error) { store.close(); throw error; }
  return store;
}

const SWITCH = 'Arista 7280CR3A-32S';
/** A site form body: an ID, a name, a panel with `ports` ports, and a 32S (or the given devices). */
export function site(code: string, name: string, options: { status?: string; ports?: number; devices?: Raw[]; more?: Raw } = {}): Raw {
  const { more = {} } = options;
  return {
    ...more,
    id: code,
    metadata: { name, status: options.status ?? 'active', patch_panel: { max_ports: options.ports ?? 4 }, ...more.metadata },
    devices: options.devices ?? [{ kind: 'switch', hostname: `SW-${code}`, serial: `SN-${code}`, model: SWITCH }],
  };
}

/** A fiber form body: a circuit of `type` at `sites` (a WAVE's two, a DIA's or DZX's one). */
export function fiber(code: string, type: 'wave' | 'dia' | 'dzx', sites: string[], more: Raw = {}): Raw {
  return { ...more, id: code, metadata: { name: code, type, ...more.metadata }, endpoints: sites.map(site_id => ({ site_id })) };
}
