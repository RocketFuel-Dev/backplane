import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CanonicalStore } from '../src/canonical/store';
import { CIRCUIT_DETAIL_FIELDS } from '../../shared/circuitDetails';
import { setCircuitOurSide, updateCircuitDetails } from '../src/canonical/circuit-store';
import { createPanel, createSite } from '../src/canonical/site-store';
import { change } from './fixtures/model';
import { build, fiber, site, type Deployment } from './fixtures/build';

function withStores<T>(fn: (open: () => CanonicalStore) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'circuit-details-'));
  const stores: CanonicalStore[] = [];
  try { return fn(() => { const s = new CanonicalStore(path.join(dir, `${stores.length}.sqlite`)); stores.push(s); return s; }); }
  finally { for (const s of stores) s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

// One site with a switch; a DZX where we are Z (patched, so it has a handoff), a DIA and a wave.
const deployment: Deployment = {
  sites: [site('ABC-XY1', 'ABC', { devices: [{ kind: 'switch', hostname: 'SW-NYC', serial: 'SN', model: 'Arista 7280CR3A-32S' }] })],
  fibers: [
    fiber('DZX-1', 'dzx', ['ABC-XY1'], {
      metadata: { name: 'NYC exchange', provider: 'other', bandwidth: '100G', status: 'active', installed_date: '2025-10-01' },
      circuit: { circuit_id: 'DZX-NYC-001', provider_reference: '1-ABC', diversity: 'none' },
      connection_relationship: { our_role: 'z_side', partner_company: 'Partner AB', partner_contact: { name: 'Ana', title: 'NOC', phone: '', email: 'noc@partner.example' } },
    }),
    fiber('DIA-1', 'dia', ['ABC-XY1'], { metadata: { name: 'ABC internet', provider: 'Zayo' }, connection_relationship: { our_role: 'a_side' } }),
    fiber('WAVE-1', 'wave', ['ABC-XY1', 'ABC-XY1'], { metadata: { name: 'ABC wave' } }),
  ],
  connections: [{ site: 'ABC-XY1', fiber: 'DZX-1', port: 'Port 1', iface: 'Ethernet 1/1', status: 'installed' }],
};
const built = (store: CanonicalStore) => build(store, deployment);
const circuit = (store: CanonicalStore, name: string) => store.snapshot().circuits.find(c => c.name === name)!;
const details = (store: CanonicalStore, name: string) => store.snapshot().circuitDetails.find(d => d.circuitId === circuit(store, name).id)!;
const ends = (store: CanonicalStore, name: string) => store.snapshot().endpoints.filter(e => e.circuitId === circuit(store, name).id).map(e => ({ id: e.id, slot: e.slot, ownership: e.ownership })).sort((a, b) => (a.slot < b.slot ? -1 : 1));

test('the fiber form fills circuit details and the partner', () => withStores(open => {
  const store = open();
  built(store);
  assert.deepEqual({ ...details(store, 'NYC exchange'), circuitId: 'x' }, {
    circuitId: 'x', reference: 'DZX-NYC-001', provider: 'other', providerReference: '1-ABC', bandwidth: '100G', status: 'active', installedDate: '2025-10-01',
    partnerContactName: 'Ana', partnerContactTitle: 'NOC', partnerContactPhone: null, partnerContactEmail: 'noc@partner.example', diversity: 'none', protection: null,
  });
}));

test('circuit details are partial updates that bump the circuit revision only on change', () => withStores(open => {
  const store = open();
  built(store);
  const c = circuit(store, 'ABC internet');
  change(store, updateCircuitDetails, { circuitId: c.id, details: { bandwidth: '10G', reference: ' DIA-9 ' } });
  assert.equal(circuit(store, 'ABC internet').revision, c.revision + 1, 'a change counts against open fiber forms');
  assert.deepEqual([details(store, 'ABC internet').bandwidth, details(store, 'ABC internet').reference, details(store, 'ABC internet').provider], ['10G', 'DIA-9', 'Zayo']);
  change(store, updateCircuitDetails, { circuitId: c.id, details: { bandwidth: '10G' } });
  assert.equal(circuit(store, 'ABC internet').revision, c.revision + 1, 'saving the same value changes nothing');
  for (const bad of [{ status: 'live' }, { installedDate: '2025-13-01' }, { circuitType: 'dia' }]) {
    assert.throws(() => change(store, updateCircuitDetails, { circuitId: c.id, details: bad }), /Status|Installed|Unrecognized|circuitType/);
  }
}));

test('changing our side swaps the slots but keeps both endpoints, the handoff and the patch', () => withStores(open => {
  const store = open();
  built(store);
  const before = ends(store, 'NYC exchange');
  assert.deepEqual(before.map(e => `${e.slot}:${e.ownership}`), ['A:external', 'Z:owned']);
  const owned = before.find(e => e.ownership === 'owned')!;
  const s0 = store.snapshot();
  assert.equal(s0.handoffs.filter(h => h.endpointId === owned.id).length, 1);
  const c = circuit(store, 'NYC exchange');
  change(store, setCircuitOurSide, { circuitId: c.id, ourSlot: 'A' });
  assert.equal(circuit(store, 'NYC exchange').revision, c.revision + 1);
  const after = ends(store, 'NYC exchange');
  assert.deepEqual(after.map(e => `${e.slot}:${e.ownership}:${e.id}`), [`A:owned:${owned.id}`, `Z:external:${before[0]!.id}`]);
  const s1 = store.snapshot();
  assert.deepEqual(s1.handoffs, s0.handoffs.map(h => h.endpointId === owned.id ? h : h));
  assert.deepEqual(s1.localPatches.map(p => p.endpointId), s0.localPatches.map(p => p.endpointId));
  // Same side again is a no-op; CHECK constraints are enforced again afterwards.
  change(store, setCircuitOurSide, { circuitId: c.id, ourSlot: 'A' });
  assert.equal(circuit(store, 'NYC exchange').revision, c.revision + 1);
  assert.throws(() => store.write({ type: 'testFixture', payload: {} }, ({ db }) => db.exec(`UPDATE endpoints SET slot = 'X' WHERE id = '${owned.id}'`)), /CHECK constraint failed/);
  const wave = circuit(store, 'ABC wave');
  assert.throws(() => change(store, setCircuitOurSide, { circuitId: wave.id, ourSlot: 'Z' }), /one side of ours/);
}));

test('panel names are unique within a site, ignoring case, but may repeat across sites', () => withStores(open => {
  const store = open();
  const a = change(store, createSite, { name: 'A' });
  const b = change(store, createSite, { name: 'B' });
  change(store, createPanel, { siteId: a, name: 'PP:0110', portLabels: ['1'] });
  assert.throws(() => change(store, createPanel, { siteId: a, name: ' pp:0110 ', portLabels: ['1'] }), /already has a panel named "pp:0110"/);
  change(store, createPanel, { siteId: b, name: 'PP:0110', portLabels: ['1'] });
  change(store, createPanel, { siteId: a, name: 'PP:0111', portLabels: ['1'] });
}));

test('the v14 table has exactly the listed fields; adding a field needs a new migration', () => withStores(open => {
  const db = (open() as unknown as { db: { prepare(sql: string): { all(): { name: string }[] } } }).db;
  const columns = db.prepare('PRAGMA table_info(circuit_details)').all().map(c => c.name).filter(c => c !== 'circuit_id' && c !== 'partner_company').sort();   // partner_company: migration 21
  assert.deepEqual(columns, CIRCUIT_DETAIL_FIELDS.map(f => f.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)).sort());
}));
