import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import express from 'express';
import { addDevice } from '../src/services/devices';
import { assignPort, editConnection } from '../src/services/patchMatrix';
import { buildSiteOutputView } from '../src/outputs/buildSiteOutputView';
import { renderInstallationRunbook } from '../src/outputs/renderInstallationRunbook';
import { renderRackDiagram } from '../src/outputs/renderRackDiagram';
import { createOutputRoutes } from '../src/routes/outputs';
import { siteDevice } from '../src/views/sites';
import { world, withWorld } from './fixtures/world';
import { storeWith } from './fixtures/build';

/** Documents at a site with several devices: each is about one switch; other equipment and converter paths show. */

const generatedAt = '2026-11-01T10:00:00.000Z';

test('a document is about one switch: its connections, the site\'s other devices listed, converter paths printed', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const second = addDevice(w.store, aaa, { kind: 'switch', hostname: 'SW-AAA-B', model: 'Arista 7280CR3A-32S', rack_unit: '18' });
  const mc = addDevice(w.store, aaa, { kind: 'converter', hostname: 'MC-1', model: 'Media converter' });
  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1', deviceId: second });
  editConnection(w.store, aaa, 'Ethernet 1/1', { viaDeviceId: mc });

  const main = buildSiteOutputView(w.store, aaa);
  assert.equal(main.device!.hostname, 'SW-AAA');
  assert.deepEqual(main.devices!.map(d => [d.name, d.kind, d.position]), [['SW-AAA', 'switch', 'U20'], ['SW-AAA-B', 'switch', 'U18'], ['MC-1', 'converter', null]]);
  assert.deepEqual(main.connections.map(c => c.switchInterface), ['Ethernet 1/1'], 'only the main switch\'s connections');
  const other = buildSiteOutputView(w.store, aaa, second);
  assert.deepEqual([other.device!.hostname, other.connections.map(c => c.switchInterface)], ['SW-AAA-B', ['Ethernet 2/1']]);
  assert.throws(() => buildSiteOutputView(w.store, aaa, mc), /Switch not at this site/);

  const html = renderInstallationRunbook(main, { scope: 'installation-full', generatedAt }).html;
  assert.match(html, /MC-1 → Ethernet 1\/1/, 'the path through the converter');
  assert.match(html, /Converter MC-1 powered/);
  assert.match(html, /Other Equipment/);
  assert.match(html, /SW-AAA-B \(Arista 7280CR3A-32S\)[^<]*rack unit 18/);
  assert.match(html, /MC-1 \(Media converter\)[^<]*not rack-mounted/);
  const svg = Buffer.from(renderRackDiagram(main).split(',')[1]!, 'base64').toString();
  assert.match(svg, />MC-1</);
  assert.match(svg, />Not rack-mounted</);
}));

test('the documents API takes a switch at the site, and refuses anything else', async t => {
  const store = storeWith(world);
  const aaa = store.snapshot().sites.find(s => s.code === 'AAA-1')!.id;
  const mc = addDevice(store, aaa, { kind: 'converter', hostname: 'MC-1' });
  const app = express(); app.use(express.json()); app.use('/api/outputs', createOutputRoutes(store));
  const server = http.createServer(app); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise<void>(done => { server.closeAllConnections(); server.close(() => { store.close(); done(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  const capabilities = await fetch(`${base}/api/outputs/capabilities?siteCode=AAA-1`).then(r => r.json() as any);
  assert.deepEqual(capabilities.data.switches.map((s: any) => s.name), ['SW-AAA']);
  const refused = await fetch(`${base}/api/outputs/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ siteId: aaa, deviceId: mc }) });
  assert.equal(refused.status, 400);
  const switchId = siteDevice((await import('../src/views/model')).loadModel(store), aaa).device!.id;
  const chosen = await fetch(`${base}/api/outputs/capabilities?siteCode=AAA-1&deviceId=${switchId}`);
  assert.equal(chosen.status, 200);
  // A document for the chosen switch is made, kept and read back from the history.
  for (const [kind, body] of [['config', {}], ['installation', { scope: 'installation-full', formats: ['html'] }], ['staging', { scope: 'staging-full', formats: ['html'] }]] as const) {
    const made = await fetch(`${base}/api/outputs/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ siteId: aaa, deviceId: switchId, ...body }) });
    const generation = await made.json() as any;
    assert.equal(made.status, 201, `${kind}: ${generation.message}`);
    const read = await fetch(`${base}/api/outputs/${generation.data.id}`).then(r => r.json() as any);
    assert.deepEqual([read.success, read.data.kind], [true, kind]);
  }
});

test('a switch with a converter path keeps its direct connections in its documents, and both sides\' cabling print', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const mc = addDevice(w.store, aaa, { kind: 'converter', hostname: 'MC-1' });
  // WAVE-1 stays direct on Ethernet 1/1; DIA-1 goes through the converter to the same switch.
  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1', connectorType: 'RJ45-100BASE-TX', cableType: 'Cat6' });
  editConnection(w.store, aaa, 'Ethernet 2/1', { viaDeviceId: mc, panelConnectorType: 'SFP-1G-LX', panelCableType: 'LC/LC' });
  const view = buildSiteOutputView(w.store, aaa);
  assert.deepEqual([view.connections.map(c => c.switchInterface).sort(), view.connectionDiagnostics], [['Ethernet 1/1', 'Ethernet 2/1'], []]);
  // The fiber's type comes from the panel's side (the converter's hop to the switch carries no fiber).
  assert.equal(view.connections.find(c => c.switchInterface === 'Ethernet 2/1')!.connectionType, 'dia');
  const html = renderInstallationRunbook(view, { scope: 'installation-full', generatedAt }).html;
  assert.match(html, /RJ45-100BASE-TX/, 'the switch side\'s connector');
  assert.match(html, /Panel to MC-1:<\/strong> SFP-1G-LX, LC\/LC/);
}));
