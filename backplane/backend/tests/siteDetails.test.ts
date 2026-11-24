import { createSite, updateSiteDetails } from '../src/canonical/site-store';
import { change } from './fixtures/model';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CanonicalStore } from '../src/canonical/store';
import { SITE_DETAIL_FIELDS } from '../../shared/siteDetails';
import { createSite as createSiteForm } from '../src/services/sites';

function withStores<T>(fn: (open: () => CanonicalStore) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-details-'));
  const stores: CanonicalStore[] = [];
  try { return fn(() => { const s = new CanonicalStore(path.join(dir, `${stores.length}.sqlite`)); stores.push(s); return s; }); }
  finally { for (const s of stores) s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const details = (store: CanonicalStore, siteId: string) => store.snapshot().siteDetails.find(d => d.siteId === siteId)!;

test('site details are partial updates that bump the site revision only when something changes', () => withStores(open => {
  const store = open();
  const siteId = change(store, createSite, { name: 'NYC' });
  assert.equal(details(store, siteId).rackLocation, null);
  change(store, updateSiteDetails, { siteId, details: { rackLocation: ' XY1:01:0123 ', status: 'active', deployedDate: '2025-09-26', cage: '' } });
  assert.equal(store.snapshot().sites[0]!.revision, 2, 'a change counts against open site forms');
  assert.deepEqual([details(store, siteId).rackLocation, details(store, siteId).status, details(store, siteId).deployedDate, details(store, siteId).cage], ['XY1:01:0123', 'active', '2025-09-26', null]);
  change(store, updateSiteDetails, { siteId, details: { pduModel: 'APC AP8941' } });
  assert.equal(details(store, siteId).rackLocation, 'XY1:01:0123', 'untouched fields are kept');
  change(store, updateSiteDetails, { siteId, details: { pduModel: 'APC AP8941' } });
  assert.equal(store.snapshot().sites[0]!.revision, 3, 'saving the same value changes nothing');
  change(store, updateSiteDetails, { siteId, details: { rackLocation: null } });
  assert.equal(details(store, siteId).rackLocation, null);
}));

test('site details reject malformed dates, unknown statuses and unknown fields', () => withStores(open => {
  const store = open();
  const siteId = change(store, createSite, { name: 'NYC' });
  for (const bad of [{ deployedDate: '2025-02-30' }, { deployedDate: 'TBD' }, { status: 'live' }, { powerCircuitType: 'triple' }, { rackColour: 'black' }]) {
    assert.throws(() => change(store, updateSiteDetails, { siteId, details: bad }), /: /, JSON.stringify(bad));
  }
  assert.equal(store.snapshot().sites[0]!.revision, 1);
}));

test('the site form fills site details; blank fields stay empty', () => withStores(open => {
  const store = open();
  const siteId = createSiteForm(store, {
    id: 'ABC-XY1',
    metadata: { name: 'ABC XY1 DZD', site_name: 'ABC-XY1', location: 'Example XY1', rack_location: 'XY1:01:000123:0042', status: 'active',
      rack_dimensions: { height: '46U', depth: '36 inches', width: ' ' }, deployed_date: '', patch_panel: { max_ports: 2 } },
    facility: { provider: 'Example Colo', facility_id: 'XY1', address: '1 Example Way', cage_info: { cage_number: '0123', cabinet_number: '0042', demarc_panel: 'PP:0042:1' } },
    power_management: { power_circuit: { specification: '208V 20A', type: 'redundant' }, pdu: { model_description: 'APC AP8941', outlet_type: 'C13', rack_position: '0U rear' } },
  });
  assert.deepEqual(details(store, siteId), {
    siteId, displayName: 'ABC-XY1', location: 'Example XY1', rackLocation: 'XY1:01:000123:0042', rackHeight: '46U', rackWidth: null, rackDepth: '36 inches',
    deployedDate: null, status: 'active', facilityProvider: 'Example Colo', facilityId: 'XY1', facilityAddress: '1 Example Way', cage: '0123', cabinet: '0042', demarcPanel: 'PP:0042:1',
    powerCircuitType: 'redundant', powerCircuitSpecification: '208V 20A', pduModel: 'APC AP8941', pduOutletType: 'C13', pduRackPosition: '0U rear', routerIp: null,
  });
  assert.throws(() => createSiteForm(store, { id: 'DEF-UV2', metadata: { name: 'DEF', status: 'live', patch_panel: { max_ports: 2 } } }), /Status/);
}));

test('the v13 table has exactly the listed fields; adding a field needs a new migration', () => withStores(open => {
  const store = open();
  const db = (store as unknown as { db: { prepare(sql: string): { all(): { name: string }[] } } }).db;
  const columns = db.prepare('PRAGMA table_info(site_details)').all().map(c => c.name).filter(c => c !== 'site_id' && c !== 'template' && c !== 'patch_matrix_description').sort();   // the last two: migration 21
  assert.deepEqual(columns, SITE_DETAIL_FIELDS.map(f => f.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)).sort());
}));
