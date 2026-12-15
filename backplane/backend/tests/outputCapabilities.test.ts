import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import express from 'express';
import { CanonicalStore } from '../src/canonical/store';
import { site, storeWith } from './fixtures/build';
import { createOutputRoutes } from '../src/routes/outputs';
import { InstallationRunbookError, renderInstallationRunbook } from '../src/outputs/renderInstallationRunbook';
import type { SiteOutputView } from '../../shared/outputView';

const fixture = (): { store: CanonicalStore; siteId: string; view: SiteOutputView } => {
  const store = storeWith({ sites: [site('AAA-1', 'AAA Site', { devices: [{ kind: 'switch', hostname: 'AAA-SW1', model: 'Arista 7280CR3A-32S' }] })] });
  const siteId = store.snapshot().sites[0]!.id;
  const view: SiteOutputView = {
    version: 5, source: { siteId },
    organization: { legalName: null, shortName: null, address: null, primaryContact: null, signatory: null },
    site: { name: 'AAA Site', code: 'AAA-1', displayName: null, location: null, rackLocation: null, rackDimensions: null, deployedDate: null, status: 'active' },
    facility: { provider: null, facilityId: null, address: null, cage: null, cabinet: null, demarcPanel: null }, power: null,
    device: { deviceId: 'device-a', hostname: 'AAA-SW1', manufacturer: 'Arista', model: '7280CR3A-32S', serial: null, hardwareProfile: 'arista-7280cr3a-32s-physical@1', position: null, installed: true, osVersion: null, osImageUrl: null, unsupportedTransceiver: null },
    panels: [], connections: [{ id: 'connection-a', panel: { kind: 'panelPort', panel: { id: 'panel-a', name: 'Panel A' }, port: { id: 'panel-port', label: 'Port 1' } }, terminal: { kind: 'devicePort', device: { id: 'device-a', name: 'AAA-SW1' }, port: { id: 'device-port', label: 'Port 1' } }, state: 'planned', segments: [], switchInterface: 'Ethernet1/1', circuitId: 'circuit-a', connectionType: 'dia', description: null, ip: { address: '192.0.2.1/31', remoteAddress: null, gateway: null, provider: null, providerCircuitId: null, circuitName: null, accessControl: null, dnsServers: [], extraPrefixes: [] } }],
    connectionDiagnostics: [], circuits: [{ circuitId: 'circuit-a', code: 'DZX-1', type: 'dzx', name: 'Partner circuit', legacyType: null, reference: null, provider: null, providerReference: null, bandwidth: null, status: 'active', installedDate: null, ourRole: 'z_side', partner: { company: 'Partner', contact: null }, endpoints: [] }],
    management: { type: 'unknown', routerIp: null, oob: null }, settings: { accounts: [], allowlist: null, snmp: null, syslog: null }, inventory: [],
  };
  return { store, siteId, view };
};

const serve = async (store: CanonicalStore, build: () => SiteOutputView) => {
  const app = express(); app.use('/api/outputs', createOutputRoutes(store, { buildConfigView: () => build() }));
  const server = http.createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return { base: `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/outputs/capabilities`, close: () => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => error ? reject(error) : resolve()); }) };
};

test('capabilities resolve public code to canonical ID and expose exact selected-output catalogs', async t => {
  const { store, siteId, view } = fixture(); const api = await serve(store, () => view);
  t.after(async () => { await api.close(); store.close(); });
  const before = store.changeLog().length; const response = await fetch(`${api.base}?siteCode=AAA-1`); const body = await response.json() as any;
  assert.equal(response.status, 200); assert.equal(body.data.site.id, siteId); assert.equal(body.data.site.code, 'AAA-1');
  assert.deepEqual(body.data.config, { formats: ['txt'], eligible: true, blockers: [] });
  assert.deepEqual(body.data.installation.formats, ['html', 'pdf', 'markdown']);
  assert.equal('layers' in body.data.installation, false);
  // The old Runbooks dialog's scopes and sections (the legacy GET /runbooks/scopes and /runbooks/sections).
  assert.deepEqual(body.data.installation.scopes.map((x: any) => x.id), ['installation-full', 'rack-and-stack', 'rack-and-dia', 'patching',
    'configuration', 'verification', 'physical-only', 'network-only', 'installation-custom']);
  assert.equal(body.data.installation.scopes.find((x: any) => x.id === 'installation-custom').connectionSelection, 'by-section');
  assert.equal(body.data.installation.scopes.find((x: any) => x.id === 'rack-and-dia').connectionSelection, 'one-or-more');
  assert.deepEqual(body.data.installation.sections.filter((x: any) => x.requiresConnections).map((x: any) => x.id), ['patch-matrix-partial', 'connectivity-testing']);
  assert.deepEqual(body.data.staging.scopes.map((x: any) => x.id), ['staging-full', 'staging-minimal', 'staging-config-only',
    'staging-eos-update', 'staging-custom']);
  assert.equal(body.data.staging.sections.some((x: any) => x.id === 'shipment-bom'), false);
  assert.equal(body.data.installation.connections[0].id, 'connection-a');
  assert.doesNotThrow(() => renderInstallationRunbook(view, { scope: 'installation-custom', sections: ['rack-diagram'], generatedAt: '2026-10-14T00:00:00.000Z' }));
  assert.throws(() => renderInstallationRunbook(view, { scope: 'installation-custom', sections: ['patch-matrix-partial'], generatedAt: '2026-10-14T00:00:00.000Z' }),
    (error: unknown) => error instanceof InstallationRunbookError && error.code === 'INVALID_SELECTION');
  assert.doesNotThrow(() => renderInstallationRunbook(view, { scope: 'installation-custom', sections: ['patch-matrix-partial'], connectionIds: ['connection-a'], generatedAt: '2026-10-14T00:00:00.000Z' }));
  assert.equal(body.data.loa.circuits[0].id, 'circuit-a'); assert.deepEqual(body.data.loa.circuits[0].blockers, []);
  assert.equal(store.changeLog().length, before, 'read-only endpoint must not write');
});

test('config capability allows only the exact supported hardware triple without writing', async t => {
  const { store, view } = fixture(); let selected = view; const api = await serve(store, () => selected);
  t.after(async () => { await api.close(); store.close(); });
  const tableCounts = () => store.rows("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").map(({ name }) => [
    String(name), Number(store.rows(`SELECT count(*) AS count FROM "${String(name)}"`)[0]!.count),
  ]);
  const before = { changes: store.changeLog(), history: store.outputGenerations(undefined, 100, undefined), tables: tableCounts() };
  const capability = async () => {
    const response = await fetch(`${api.base}?siteCode=AAA-1`);
    assert.equal(response.status, 200);
    return (await response.json() as any).data.config;
  };

  assert.deepEqual(await capability(), { formats: ['txt'], eligible: true, blockers: [] });
  for (const device of [
    { ...view.device!, hardwareProfile: null },
    { ...view.device!, hardwareProfile: 'manual-physical@1' },
    { ...view.device!, manufacturer: 'Juniper' },
    { ...view.device!, model: '7280CR3A-32P' },
  ]) {
    selected = { ...view, device };
    assert.deepEqual(await capability(), {
      formats: ['txt'], eligible: false,
      blockers: ['Production config is available only for an Arista 7280CR3A-32S'],
    });
  }
  assert.deepEqual(
    { changes: store.changeLog(), history: store.outputGenerations(undefined, 100, undefined), tables: tableCounts() },
    before,
    'capability reads must not mutate history, the change log, or any table count',
  );
});

test('capabilities fail closed with fixed sanitized errors', async t => {
  const { store } = fixture(); const api = await serve(store, () => { throw new Error('secret SQL /tmp/value'); });
  t.after(async () => { await api.close(); store.close(); });
  for (const query of ['', '?siteCode=', '?siteCode=AAA-1&siteCode=AAA-1', '?siteCode=AAA-1&extra=x']) {
    const response = await fetch(api.base + query); const text = await response.text(); assert.equal(response.status, 400, query); assert.equal(text.includes('secret'), false);
  }
  const missing = await fetch(`${api.base}?siteCode=missing`); assert.equal(missing.status, 404); assert.equal((await missing.json() as any).code, 'SITE_NOT_AVAILABLE');
  const failed = await fetch(`${api.base}?siteCode=AAA-1`); const failedText = await failed.text(); assert.equal(failed.status, 500); assert.equal(JSON.parse(failedText).code, 'CAPABILITIES_UNAVAILABLE'); assert.equal(failedText.includes('secret SQL'), false);
  store.write({ type: 'testFixture', payload: {} }, ({ db }) => db.prepare("UPDATE sites SET archived_at = ?, archive_reason = ? WHERE code = 'AAA-1'").run('2026-10-14T00:00:00.000Z', 'retired'), { archiving: true });
  const archived = await fetch(`${api.base}?siteCode=AAA-1`); assert.equal(archived.status, 404); assert.equal((await archived.json() as any).code, 'SITE_NOT_AVAILABLE');
});
