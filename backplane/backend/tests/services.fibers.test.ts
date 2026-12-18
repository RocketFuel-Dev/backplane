import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archiveFiber, createFiber, updateFiber } from '../src/services/fibers';
import { withWorld } from './fixtures/world';
import { addDevice } from '../src/services/devices';
import { assignPort } from '../src/services/patchMatrix';
import { circuitType, siteConnections } from '../src/views/sites';

/** The fiber form and archive (services/fibers.ts). */

const sides = (w: { m: () => import('../src/views/model').Model }, circuitId: string) =>
  w.m().s.endpoints.filter(e => e.circuitId === circuitId).sort((a, b) => a.slot.localeCompare(b.slot))
    .map(e => `${e.slot}:${e.ownership}:${e.siteId ? w.m().siteCode.get(e.siteId) : e.externalName ?? '-'}`);

test('creating a fiber: a wave has both sides ours, DIA and DZX one side ours and the partner on the other', () => withWorld(w => {
  const wave = createFiber(w.store, { id: 'WAVE-9', metadata: { name: 'New wave', type: 'wave' }, endpoints: [{ site_id: 'AAA-1' }, { site_id: 'BBB-2' }] });
  assert.deepEqual(sides(w, wave), ['A:owned:AAA-1', 'Z:owned:BBB-2']);
  // The form pre-fills a DIA's partner with its provider; the backend saves what the form sends.
  const dia = createFiber(w.store, { id: 'DIA-9', metadata: { name: 'New internet', type: 'dia', provider: 'Transit Co', bandwidth: '10G' }, endpoints: [{ site_id: 'BBB-2' }], connection_relationship: { our_role: 'z_side', partner_company: 'Transit Co' } });
  assert.deepEqual(sides(w, dia), ['A:external:Transit Co', 'Z:owned:BBB-2']);
  const blank = createFiber(w.store, { id: 'DIA-10', metadata: { name: 'Other internet', type: 'dia', provider: 'Transit Co' }, endpoints: [{ site_id: 'BBB-2' }], connection_relationship: { our_role: 'z_side' } });
  assert.deepEqual(sides(w, blank), ['A:external:-', 'Z:owned:BBB-2'], 'a partner left blank stays blank, so an LOA shows it as missing');
  assert.equal(w.m().s.circuitDetails.find(d => d.circuitId === dia)!.bandwidth, '10G');
  assert.equal(w.m().circuitCode.get(dia), 'DIA-9');
  assert.equal(w.store.snapshot().circuits.find(c => c.id === dia)!.code, 'DIA-9', 'a fiber made in the app has its ID in the snapshot too');
}));

test('a fiber needs a name, a type and an unused ID; a refused create leaves nothing behind', () => withWorld(w => {
  const before = w.store.snapshot();
  assert.throws(() => createFiber(w.store, { id: 'X', metadata: { name: 'No type' } }), /needs a name and a type/);
  assert.throws(() => createFiber(w.store, { id: 'dia-1', metadata: { name: 'Dup', type: 'dia' } }), /Fiber ID dia-1 is already used/);
  assert.throws(() => createFiber(w.store, { id: 'DIA-8', metadata: { name: 'Nowhere', type: 'dia' }, endpoints: [{ site_id: 'ZZZ-9' }] }), /Site ZZZ-9 does not exist/);
  assert.deepEqual(w.store.snapshot(), before);
}));

test('editing a fiber: name, details, partner, our side and sites; a stale form is refused', () => withWorld(w => {
  const dzx = w.circuit('DZX-2');
  const opened = w.m().s.circuits.find(c => c.id === dzx)!.revision;
  updateFiber(w.store, dzx, { revision: opened, metadata: { name: 'Exchange', bandwidth: '100G' }, connection_relationship: { partner_company: 'Other Inc', our_role: 'z_side' } });
  assert.equal(w.m().s.circuits.find(c => c.id === dzx)!.name, 'Exchange');
  assert.equal(w.m().s.circuitDetails.find(d => d.circuitId === dzx)!.bandwidth, '100G');
  assert.deepEqual(sides(w, dzx), ['A:external:Other Inc', 'Z:owned:AAA-1'], 'our side moved to Z and kept its site');
  const after = w.store.snapshot();
  assert.throws(() => updateFiber(w.store, dzx, { revision: opened, metadata: { name: 'Stale' } }), /changed by someone else since you opened it/);
  assert.deepEqual(w.store.snapshot(), after);
  updateFiber(w.store, dzx, { endpoints: [{ site_id: 'BBB-2' }] });
  assert.deepEqual(sides(w, dzx), ['A:external:Other Inc', 'Z:owned:BBB-2']);
}));

test('a fiber can\'t switch between WAVE and DIA/DZX, nor leave a site where it\'s delivered', () => withWorld(w => {
  const wave = w.circuit('WAVE-1');
  assert.throws(() => updateFiber(w.store, wave, { metadata: { type: 'dia' } }), /between WAVE and DIA\/DZX is not supported/);
  assert.throws(() => updateFiber(w.store, wave, { endpoints: [{ site_id: 'BBB-2' }] }), /delivered at a panel port at its current site; disconnect it there first/);
  updateFiber(w.store, w.circuit('DIA-1'), { metadata: { type: 'dzx' } });
  assert.equal(w.m().s.circuits.find(c => c.id === w.circuit('DIA-1'))!.type, 'dzx', 'DIA and DZX can swap');
}));

test('more endpoints than the type has sides at our sites are refused, not dropped', () => withWorld(w => {
  const before = w.store.snapshot();
  const three = [{ site_id: 'AAA-1' }, { site_id: 'BBB-2' }, { site_id: 'AAA-1' }];
  assert.throws(() => createFiber(w.store, { id: 'WAVE-8', metadata: { name: 'Three ends', type: 'wave' }, endpoints: three }), /WAVE fiber has at most two endpoints/);
  assert.throws(() => createFiber(w.store, { id: 'DIA-8', metadata: { name: 'Two ends', type: 'dia' }, endpoints: three.slice(0, 2) }), /DIA or DZX fiber has one endpoint/);
  assert.throws(() => updateFiber(w.store, w.circuit('DZX-2'), { endpoints: [{ site_id: 'AAA-1' }, { site_id: 'BBB-2' }] }), /DIA or DZX fiber has one endpoint/);
  assert.deepEqual(w.store.snapshot(), before);
}));

test('archiving a fiber hides it from the fiber list', () => withWorld(w => {
  archiveFiber(w.store, w.circuit('DZX-2'), null);
  assert.ok(w.m().archived.has(w.circuit('DZX-2')));
  assert.equal(w.store.snapshot().archivedRecords[0]!.reason, 'Archived from the fiber page');
}));

test('an out-of-band line is recorded on the management of the switch at its site', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const oob = { kind: 'switch', model: 'Arista 7280CR3A-32S', management: { type: 'oob_dedicated', oob_ip: '192.0.2.2/30', oob_gateway: '192.0.2.1', oob_interface: 'Management1' } };
  const body = { id: 'OOB-1', metadata: { name: 'OOB line', type: 'management_oob', provider: 'ISP' }, endpoints: [{ site_id: 'AAA-1' }] };
  assert.throws(() => createFiber(w.store, body), /No switch at this site has out-of-band management/);
  const sw = addDevice(w.store, aaa, { ...oob, hostname: 'SW-AAA-OOB' });
  const line = createFiber(w.store, body);
  const linked = () => w.m().s.networkContexts.filter(c => c.managementPaths.some(p => p.intent === 'oob' && p.circuitId === line)).map(c => c.deviceId);
  assert.equal(w.m().s.circuits.find(c => c.id === line)!.type, 'dia', 'stored as a DIA');
  assert.equal(circuitType(w.m(), line), 'management_oob', 'shown as the out-of-band line');
  assert.deepEqual(linked(), [sw]);
  // Patched to the switch's Management1, the patch matrix shows it as the out-of-band line.
  assignPort(w.store, aaa, { fiberId: 'OOB-1', patchPanelPort: 'Port 2', switchInterface: 'Management1', deviceId: sw });
  assert.equal(siteConnections(w.m(), aaa).find(c => c.fiber_ref === 'OOB-1')!.connection_type, 'management_oob');
  // Saved again as a DIA, it's an ordinary DIA again; a DIA patched to a management port becomes the line again.
  updateFiber(w.store, line, { metadata: { type: 'dia' } });
  assert.deepEqual([circuitType(w.m(), line), linked()], ['dia', []]);
  const other = addDevice(w.store, aaa, { ...oob, hostname: 'SW-AAA-OOB2' });
  createFiber(w.store, { id: 'DIA-7', metadata: { name: 'Spare line', type: 'dia' }, endpoints: [{ site_id: 'AAA-1' }] });
  assignPort(w.store, aaa, { fiberId: 'DIA-7', patchPanelPort: 'Port 3', switchInterface: 'Management1', deviceId: other });
  assert.equal(circuitType(w.m(), w.circuit('DIA-7')), 'management_oob');
  assert.deepEqual(w.m().s.networkContexts.filter(c => c.managementPaths.some(p => p.circuitId === w.circuit('DIA-7'))).map(c => c.deviceId), [other]);
}));

test("a new out-of-band line doesn't take over a switch that has one; patching it to the switch's management port does", () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const sw = addDevice(w.store, aaa, { kind: 'switch', model: 'Arista 7280CR3A-32S', hostname: 'SW-AAA-OOB',
    management: { type: 'oob_dedicated', oob_ip: '192.0.2.2/30', oob_gateway: '192.0.2.1', oob_interface: 'Management1' } });
  const lineOf = () => w.m().s.networkContexts.find(c => c.deviceId === sw && c.managementPaths.some(p => p.intent === 'oob'))!
    .managementPaths.find(p => p.intent === 'oob')!.circuitId;
  const first = createFiber(w.store, { id: 'OOB-1', metadata: { name: 'OOB line', type: 'management_oob' }, endpoints: [{ site_id: 'AAA-1' }] });
  const second = { id: 'OOB-2', metadata: { name: 'New OOB line', type: 'management_oob' }, endpoints: [{ site_id: 'AAA-1' }] };
  assert.throws(() => createFiber(w.store, second), (e: any) => e.statusCode === 409 && /SW-AAA-OOB has OOB-1.*patch the new line/.test(e.message));
  assert.equal(lineOf(), first, 'the switch keeps its line');
  assert.equal(w.m().s.circuits.some(c => w.m().circuitCode.get(c.id) === 'OOB-2'), false, 'nothing saved');
  // Saved as a DIA and patched to the management port, it replaces the line on purpose.
  createFiber(w.store, { ...second, metadata: { ...second.metadata, type: 'dia' } });
  assignPort(w.store, aaa, { fiberId: 'OOB-2', patchPanelPort: 'Port 2', switchInterface: 'Management1', deviceId: sw });
  assert.equal(lineOf(), w.circuit('OOB-2'));
  assert.equal(circuitType(w.m(), first), 'dia');
}));
