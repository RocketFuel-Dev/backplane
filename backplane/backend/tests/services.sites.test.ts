import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSite, updateSite } from '../src/services/sites';
import { siteDevice } from '../src/views/sites';
import { withWorld } from './fixtures/world';

/** The site form (services/sites.ts); a site's devices are in services.devices.test.ts. */

const form = (code: string, extra: Record<string, unknown> = {}) => ({
  id: code,
  metadata: { name: `${code} site`, status: 'active', rack_location: 'R1', patch_panel: { max_ports: 3, rack_unit: '42' } },
  facility: { provider: 'Equinix', cage_info: { demarc_panel: 'PP:01' } },
  devices: [{ hostname: `SW-${code}`, serial: 'SN-X', model: 'Arista 7280CR3A-32S', rack_unit: '20' }],
  ...extra,
});

test('creating a site saves its code, details, panel and first switch, as one logged change', () => withWorld(w => {
  const before = w.store.changeLog().length;
  const siteId = createSite(w.store, form('CCC-3'));
  const m = w.m();
  assert.equal(m.siteCode.get(siteId), 'CCC-3');
  assert.equal(m.s.siteDetails.find(d => d.siteId === siteId)!.rackLocation, 'R1');
  const panel = m.s.panels.find(p => p.siteId === siteId)!;
  assert.equal(panel.name, 'PP:01');
  assert.deepEqual(m.s.ports.filter(p => p.panelId === panel.id).map(p => p.label).sort(), ['Port 1', 'Port 2', 'Port 3']);
  const { device, installation } = siteDevice(m, siteId);
  assert.deepEqual([device?.name, installation?.state, installation?.position], ['SW-CCC-3', 'installed', 'U20'], 'an active site gets an installed switch');
  assert.equal(m.s.deviceHardwareProfiles.some(p => p.deviceId === device!.id), true, 'a 32S gets its port layout');
  assert.deepEqual(w.store.changeLog().slice(before).map(e => e.type), ['createSite']);
}));

test('a planned site gets a planned switch', () => withWorld(w => {
  const siteId = createSite(w.store, form('DDD-4', { metadata: { name: 'DDD', status: 'pending', patch_panel: { max_ports: 1 } } }));
  assert.equal(siteDevice(w.m(), siteId).installation?.state, 'planned');
}));

test('a site needs an unused, valid ID; a refused create leaves nothing behind', () => withWorld(w => {
  const before = w.store.snapshot();
  assert.throws(() => createSite(w.store, form('aaa-1')), /Site ID aaa-1 is already used/);
  assert.throws(() => createSite(w.store, form('bad id')), /A site ID uses letters, digits/);
  // Rejected after the site row is written: the whole change is undone.
  assert.throws(() => createSite(w.store, form('EEE-5', { metadata: { name: 'EEE', status: 'live' } })), /Status: Invalid option: expected one of/);
  assert.deepEqual(w.store.snapshot(), before);
}));

test('a save from a form opened before someone else saved is refused, whichever part changed', () => withWorld(w => {
  const siteId = w.site('AAA-1');
  const opened = w.m().s.sites.find(s => s.id === siteId)!.revision;
  updateSite(w.store, siteId, { revision: opened, metadata: { rack_location: 'R9' } });
  const after = w.store.snapshot();
  assert.throws(() => updateSite(w.store, siteId, { revision: opened, metadata: { location: 'Elsewhere' } }), /changed by someone else since you opened it/);
  assert.deepEqual(w.store.snapshot(), after, 'the stale save changed nothing');
  updateSite(w.store, siteId, { revision: w.m().s.sites.find(s => s.id === siteId)!.revision, metadata: { location: 'Elsewhere' } });
  assert.equal(w.m().s.siteDetails.find(d => d.siteId === siteId)!.location, 'Elsewhere');
}));

test('the panel follows its port naming, but keeps a port a connection uses', () => withWorld(w => {
  const siteId = w.site('AAA-1');
  updateSite(w.store, siteId, { metadata: { patch_panel: { max_ports: 2 } } });
  const m = w.m();
  const panel = m.s.panels.find(p => p.siteId === siteId)!;
  assert.deepEqual(m.s.ports.filter(p => p.panelId === panel.id).map(p => p.label).sort(), ['Port 1', 'Port 2']);
  updateSite(w.store, siteId, { metadata: { patch_panel: { max_ports: 1, port_naming_strategy: 'range', port_range: { start: 2, end: 2 } } } });
  const labels = w.m().s.ports.filter(p => p.panelId === panel.id).map(p => p.label).sort();
  assert.ok(labels.includes('Port 1'), 'Port 1 carries WAVE-1, so it stays');
}));
