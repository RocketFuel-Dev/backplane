import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignPort, editConnection, setConnectionStatus, setIpConfig, unassignPort } from '../src/services/patchMatrix';
import { siteConnections, siteDevice, siteInventoryItems } from '../src/views/sites';
import { addDevice } from '../src/services/devices';
import { addInventory, assignInventory } from '../src/services/inventory';
import { updateSite } from '../src/services/sites';
import { withWorld, type World } from './fixtures/world';

/** The patch matrix (services/patchMatrix.ts); decommissioning is in patchMatrix.test.ts. */

const rows = (w: World, site = 'AAA-1') => siteConnections(w.m(), w.site(site)).map(r => `${r.patch_panel_port}|${r.switch_interface}|${r.fiber_ref}|${r.status}`).sort();
const delivered = (w: World, fiber: string) => {
  const m = w.m();
  const endpoint = m.s.endpoints.find(e => e.circuitId === w.circuit(fiber) && e.siteId === w.site('AAA-1'))!;
  return m.s.handoffs.find(h => h.endpointId === endpoint.id)?.portIds.map(id => m.s.ports.find(p => p.id === id)!.label);
};

test('assigning a fiber records where it is delivered and a planned connection to the switch, with default details', () => withWorld(w => {
  assignPort(w.store, w.site('AAA-1'), { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' });
  assert.deepEqual(rows(w), ['Port 1|Ethernet 1/1|WAVE-1|installed', 'Port 2|Ethernet 2/1|DIA-1|planned']);
  assert.deepEqual(delivered(w, 'DIA-1'), ['Port 2']);
  const row = siteConnections(w.m(), w.site('AAA-1')).find(r => r.fiber_ref === 'DIA-1')!;
  assert.deepEqual([row.connector_type, row.cable_type, row.description], ['QSFP-100G-LR4', 'LC/LC', 'DIA connection - AAA internet']);
  // A new DIA starts with the default DNS servers and access control on; its address and gateway are left empty.
  assert.deepEqual(row.ip_config?.dns_servers?.map((d: any) => d.ip), ['8.8.8.8', '1.1.1.1']);
  assert.equal(row.ip_config?.access_control, true);
  assert.ok(!row.ip_config?.ip_address && !row.ip_config?.gateway, 'no address or gateway yet');
  // Assigning it again elsewhere moves the connection and its delivery.
  assignPort(w.store, w.site('AAA-1'), { fiberId: 'DIA-1', patchPanelPort: 'Port 3', switchInterface: 'Ethernet 3/1' });
  assert.deepEqual(rows(w), ['Port 1|Ethernet 1/1|WAVE-1|installed', 'Port 3|Ethernet 3/1|DIA-1|planned']);
  assert.deepEqual(delivered(w, 'DIA-1'), ['Port 3']);
}));

test('a port or interface another fiber uses is refused, naming that fiber; nothing is kept', () => withWorld(w => {
  const before = w.store.snapshot();
  assert.throws(() => assignPort(w.store, w.site('AAA-1'), { fiberId: 'DIA-1', patchPanelPort: 'Port 1', switchInterface: 'Ethernet 2/1' }), /Port Port 1 is already used by WAVE-1/);
  assert.throws(() => assignPort(w.store, w.site('AAA-1'), { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 1/1' }), /Interface Ethernet 1\/1 is already used by WAVE-1/);
  assert.throws(() => assignPort(w.store, w.site('AAA-1'), { fiberId: 'DIA-1', patchPanelPort: 'Port 9', switchInterface: 'Ethernet 2/1' }), /Port "Port 9" is not on this site's patch panel/);
  assert.throws(() => assignPort(w.store, w.site('AAA-1'), { fiberId: 'NOPE', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' }), /Fiber NOPE does not exist/);
  assert.deepEqual(w.store.snapshot(), before);
}));

test('statuses: in progress is a flag on a planned connection; installing needs the switch installed at the site', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  assignPort(w.store, aaa, { fiberId: 'DZX-2', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' });
  setConnectionStatus(w.store, aaa, 'Ethernet 2/1', 'in-progress');
  assert.ok(rows(w).includes('Port 2|Ethernet 2/1|DZX-2|in-progress'));
  setConnectionStatus(w.store, aaa, 'Ethernet 2/1', 'installed');
  assert.ok(rows(w).includes('Port 2|Ethernet 2/1|DZX-2|installed'));
  // An installed connection set back to planned is removed and planned again on the same ports.
  setConnectionStatus(w.store, aaa, 'Ethernet 2/1', 'planned');
  assert.ok(rows(w).includes('Port 2|Ethernet 2/1|DZX-2|planned'));
  assert.throws(() => setConnectionStatus(w.store, aaa, 'Ethernet 2/1', 'live'), /Invalid status/);

  const bbb = w.site('BBB-2');
  assignPort(w.store, bbb, { fiberId: 'WAVE-1', patchPanelPort: 'Port 1', switchInterface: 'Ethernet 1/1' });
  assert.throws(() => setConnectionStatus(w.store, bbb, 'Ethernet 1/1', 'installed'), /switch isn't installed at this site yet/);
  assert.deepEqual(rows(w, 'BBB-2'), ['Port 1|Ethernet 1/1|WAVE-1|planned']);
  // Setting the site to Active installs its switch, as the message says; then the connection can be installed.
  updateSite(w.store, bbb, { metadata: { status: 'active' } });
  setConnectionStatus(w.store, bbb, 'Ethernet 1/1', 'installed');
  assert.deepEqual(rows(w, 'BBB-2'), ['Port 1|Ethernet 1/1|WAVE-1|installed']);
}));

test('moving a connection to another port moves its delivery; its details are saved with it', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  editConnection(w.store, aaa, 'Ethernet 1/1', { patchPanelPort: 'Port 4', newSwitchInterface: 'Ethernet 4/1', description: 'Moved' });
  // It was installed on the old ports, so it's in progress until it's set Installed on the new ones.
  assert.deepEqual(rows(w), ['Port 4|Ethernet 4/1|WAVE-1|in-progress']);
  assert.deepEqual(delivered(w, 'WAVE-1'), ['Port 4']);
  assert.equal(siteConnections(w.m(), aaa)[0]!.description, 'Moved');
}));

test('changing how an installed connection is built takes it back to In progress, keeping the inventory that still fits', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const inv = () => Object.values(siteInventoryItems(w.m(), aaa)) as any[];
  const transceiver = () => inv().find(i => i.serial_number === 'T-AAA-1')!;
  const cable = () => inv().find(i => i.type === 'cable')!;
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 1/1', transceiverItemId: transceiver().id, cableItemId: cable().id });

  // The description and IP settings aren't how it's built: still installed.
  editConnection(w.store, aaa, 'Ethernet 1/1', { description: 'Renamed', connectorType: 'QSFP-100G-LR4', cableType: 'LC/LC' });
  assert.deepEqual(rows(w), ['Port 1|Ethernet 1/1|WAVE-1|installed']);

  // Another cable type: in progress; the cable no longer fits and is released, the transceiver stays.
  editConnection(w.store, aaa, 'Ethernet 1/1', { cableType: 'LC/LC 5m' });
  assert.deepEqual(rows(w), ['Port 1|Ethernet 1/1|WAVE-1|in-progress']);
  assert.deepEqual([transceiver().status, transceiver().assigned_to?.connection_interface, cable().in_use_quantity], ['in-use', 'Ethernet 1/1', 0]);
  assert.equal(siteConnections(w.m(), aaa)[0]!.description, 'Renamed', 'its details come along');

  // Installed again, then another connector type: the optics are released too.
  setConnectionStatus(w.store, aaa, 'Ethernet 1/1', 'installed');
  editConnection(w.store, aaa, 'Ethernet 1/1', { connectorType: 'QSFP-100G-SR4' });
  assert.deepEqual(rows(w), ['Port 1|Ethernet 1/1|WAVE-1|in-progress']);
  assert.equal(transceiver().status, 'available');
}));

test('a connection names its device: one interface name on two devices, kept apart', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const second = addDevice(w.store, aaa, { kind: 'switch', hostname: 'SW-AAA-B', model: 'Arista 7050', ports: ['Ethernet 1/1', 'Ethernet 2/1'] });
  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 1/1', deviceId: second });
  const rows = siteConnections(w.m(), aaa).map(r => `${r.patch_panel_port}|${r.device_name}|${r.switch_interface}`).sort();
  assert.deepEqual(rows, ['Port 1|SW-AAA|Ethernet 1/1', 'Port 2|SW-AAA-B|Ethernet 1/1']);
  assert.throws(() => setConnectionStatus(w.store, aaa, 'Ethernet 1/1', 'in-progress'), /Several devices have a connection on Ethernet 1\/1; say which device/);
  setConnectionStatus(w.store, aaa, 'Ethernet 1/1', 'in-progress', second);
  assert.equal(siteConnections(w.m(), aaa).find(r => r.device_id === second)!.status, 'in-progress');
  // Moved to the other interface on the same device, then to the site's switch.
  editConnection(w.store, aaa, 'Ethernet 1/1', { deviceId: second, newSwitchInterface: 'Ethernet 2/1' });
  assert.equal(siteConnections(w.m(), aaa).find(r => r.fiber_ref === 'DIA-1')!.switch_interface, 'Ethernet 2/1');
  editConnection(w.store, aaa, 'Ethernet 2/1', { deviceId: second, newSwitchInterface: 'Ethernet 3/1', newDeviceId: siteDevice(w.m(), aaa).device!.id });
  assert.equal(siteConnections(w.m(), aaa).find(r => r.fiber_ref === 'DIA-1')!.device_name, 'SW-AAA');
  assert.throws(() => assignPort(w.store, aaa, { fiberId: 'DZX-2', patchPanelPort: 'Port 3', switchInterface: 'Ethernet 9/1', deviceId: second }), /Interface "Ethernet 9\/1" is not on SW-AAA-B/);
}));

test('unassigning ends the connection; with removeReference the fiber leaves the site unless its delivery is recorded', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' });
  assert.match(unassignPort(w.store, aaa, 'DIA-1', true), /stays connected to the site because its delivery at the panel is recorded/);
  assert.deepEqual(rows(w), ['Port 1|Ethernet 1/1|WAVE-1|installed']);
  assert.throws(() => unassignPort(w.store, aaa, 'DZX-2', false), /No connection found for fiber DZX-2/);
}));

test('IP settings: the interface address and default route on the switch, provider details and lists on the connection', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const patchId = assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' });
  setIpConfig(w.store, aaa, patchId, { ip_address: '198.51.100.2/31', gateway: '198.51.100.1', provider: 'Transit Co', circuit_id: 'TC-1',
    dns_servers: [{ ip: '9.9.9.9' }], extra_prefixes: [{ prefix: '203.0.113.0/28', next_hop: '198.51.100.1', vlan: 10 }] });
  const row = siteConnections(w.m(), aaa).find(r => r.fiber_ref === 'DIA-1')!;
  assert.deepEqual([row.ip_config.ip_address, row.ip_config.gateway, row.ip_config.provider, row.ip_config.circuit_id], ['198.51.100.2/31', '198.51.100.1', 'Transit Co', 'TC-1']);
  assert.deepEqual(row.ip_config.dns_servers.map((d: { ip: string }) => d.ip), ['9.9.9.9']);
  // The switch has one default route; a second one on another interface is refused, and nothing of it is kept.
  const other = assignPort(w.store, aaa, { fiberId: 'DZX-2', patchPanelPort: 'Port 3', switchInterface: 'Ethernet 3/1' });
  const before = w.store.snapshot();
  assert.throws(() => setIpConfig(w.store, aaa, other, { ip_address: '203.0.113.2/31', gateway: '203.0.113.1' }), /already has its default route via Ethernet 2\/1/);
  assert.deepEqual(w.store.snapshot(), before);
  assert.throws(() => setIpConfig(w.store, aaa, other, { ip_address: '203.0.113.2' }), /needs a prefix length/);
  assert.throws(() => setIpConfig(w.store, aaa, other, { dns_servers: [{ ip: 'not-an-ip' }] }), /DNS server 1 address/);
}));
