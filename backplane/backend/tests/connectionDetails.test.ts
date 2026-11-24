import { setConnectionDnsServers, setConnectionExtraPrefixes, updateConnectionDetails } from '../src/canonical/connection-store';
import { change } from './fixtures/model';
import { build, fiber, site, type Deployment } from './fixtures/build';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CanonicalStore } from '../src/canonical/store';
import { CONNECTION_DETAIL_FIELDS } from '../../shared/connectionDetails';

function withStores<T>(fn: (open: () => CanonicalStore) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'connection-details-'));
  const stores: CanonicalStore[] = [];
  try { return fn(() => { const s = new CanonicalStore(path.join(dir, `${stores.length}.sqlite`)); stores.push(s); return s; }); }
  finally { for (const s of stores) s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

const deployment: Deployment = {
  sites: [site('ABC-XY1', 'ABC', { devices: [{ kind: 'switch', hostname: 'SW', serial: 'SN', model: 'Arista 7280CR3A-32S' }] })],
  fibers: [fiber('WAVE-1', 'wave', ['ABC-XY1', 'ABC-XY1'], { metadata: { name: 'Wave' } }),
    fiber('DIA-1', 'dia', ['ABC-XY1'], { metadata: { name: 'Internet', provider: 'Zayo' }, circuit: { circuit_id: 'ZAYO-1' } })],
  connections: [
    { site: 'ABC-XY1', fiber: 'WAVE-1', port: 'Port 1', iface: 'Ethernet 1/1', status: 'installed', description: 'Wave to LON', connectorType: 'QSFP-100G-LR4',
      ip: { ip_address: '10.1.2.0/31', remote_ip: '10.1.2.1/31', circuit_name: 'NYC-LON' } },
    { site: 'ABC-XY1', fiber: 'DIA-1', port: 'Port 2', iface: 'Ethernet 2/1', status: 'installed', description: 'Internet',
      ip: { ip_address: '198.51.100.2/29', gateway: '198.51.100.1', access_control: true, dns_servers: [{ ip: '192.0.2.53', hostname: '' }, { ip: '1.1.1.1', hostname: 'one.one' }],
        extra_prefixes: [{ prefix: '203.0.113.16/28', next_hop: '198.51.100.3', vlan: 100 }] } },
  ],
};
const built = (store: CanonicalStore) => build(store, deployment);
/** Connection details of the patch on a panel port. */
const on = (store: CanonicalStore, port: string) => {
  const s = store.snapshot();
  const portId = s.ports.find(p => p.label === port)!.id;
  const patch = s.localPatches.find(p => p.a.portId === portId)!;
  return { patch, details: s.connectionDetails.find(d => d.patchId === patch.id)! };
};

test('the patch matrix fills connection details, DNS servers and extra prefixes', () => withStores(open => {
  const store = open();
  built(store);
  const w = on(store, 'Port 1').details;
  assert.deepEqual([w.description, w.connectorType, w.remoteAddress, w.circuitName, w.accessControl], ['Wave to LON', 'QSFP-100G-LR4', '10.1.2.1/31', 'NYC-LON', null]);
  const d = on(store, 'Port 2').details;
  assert.deepEqual([d.provider, d.providerCircuitId, d.accessControl], ['Zayo', 'ZAYO-1', 'yes']);
  assert.deepEqual(d.dnsServers, [{ ip: '192.0.2.53', hostname: null }, { ip: '1.1.1.1', hostname: 'one.one' }]);
  assert.deepEqual(d.extraPrefixes, [{ prefix: '203.0.113.16/28', nextHop: '198.51.100.3', description: null, vlan: 100 }]);
}));

test('connection details are partial updates that leave the patch alone; lists are replaced whole', () => withStores(open => {
  const store = open();
  built(store);
  const { patch } = on(store, 'Port 1');
  change(store, updateConnectionDetails, { patchId: patch.id, details: { cableType: 'LC/UPC', latencyNominalMs: '69.5' } });
  assert.deepEqual(on(store, 'Port 1').patch, patch, 'the patch itself is unchanged');
  assert.deepEqual([on(store, 'Port 1').details.cableType, on(store, 'Port 1').details.latencyNominalMs, on(store, 'Port 1').details.description], ['LC/UPC', '69.5', 'Wave to LON']);
  const patchId = patch.id;
  const bad = [
    () => change(store, updateConnectionDetails, { patchId, details: { remoteAddress: '10.0.0.300' } }),
    () => change(store, updateConnectionDetails, { patchId, details: { latencyNominalMs: '-1' } }),
    () => change(store, setConnectionDnsServers, { patchId, servers: [{ ip: '10.0.0.1/32', hostname: null }] }),
    () => change(store, setConnectionExtraPrefixes, { patchId, prefixes: [{ prefix: '10.0.0.1/24', nextHop: null, description: null, vlan: null }] }),
    () => change(store, setConnectionExtraPrefixes, { patchId, prefixes: [{ prefix: '10.0.0.0/24', nextHop: null, description: null, vlan: 5000 }] }),
  ];
  bad.forEach((attempt, i) => assert.throws(attempt, /: /, `case ${i + 1}`));
  const servers = [{ ip: '8.8.8.8', hostname: 'google' }];
  change(store, setConnectionDnsServers, { patchId: patch.id, servers });
  assert.deepEqual(on(store, 'Port 1').details.dnsServers, servers);
}));

test('the v15 table has exactly the listed fields; adding a field needs a new migration', () => withStores(open => {
  const db = (open() as unknown as { db: { prepare(sql: string): { all(): { name: string }[] } } }).db;
  const columns = db.prepare('PRAGMA table_info(connection_details)').all().map(c => c.name).filter(c => c !== 'patch_id' && c !== 'revision' && c !== 'fiber_count' && c !== 'breakout_notes').sort();   // the last two: migration 21
  assert.deepEqual(columns, CONNECTION_DETAIL_FIELDS.map(f => f.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)).sort());
}));

test('a rejected detail edit names the field and the reason', () => withStores(open => {
  const store = open();
  built(store);
  const patchId = on(store, 'Port 1').patch.id;
  assert.throws(() => change(store, updateConnectionDetails, { patchId, details: { remoteAddress: '10.0.0.300' } }), /^Error: Remote address: An IP address/);
  assert.throws(() => change(store, setConnectionDnsServers, { patchId, servers: [{ ip: '1.1.1.1', hostname: null }, { ip: 'dns.example', hostname: null }] }), /^Error: DNS server 2 address: An IP address/);
  assert.throws(() => change(store, setConnectionExtraPrefixes, { patchId, prefixes: [{ prefix: '192.0.2.0/28', nextHop: null, description: null, vlan: 5000 }] }), /^Error: Prefix 1 VLAN: /);
}));
