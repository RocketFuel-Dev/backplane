import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDevice } from '../src/services/devices';
import { addInventory, assignInventory } from '../src/services/inventory';
import { assignPort, editConnection, patchForCircuit, setConnectionStatus, setIpConfig, unassignPort } from '../src/services/patchMatrix';
import { siteConnections, siteDeployment, siteListItem } from '../src/views/sites';
import { buildSiteOutputView } from '../src/outputs/buildSiteOutputView';
import { withWorld, type World } from './fixtures/world';

/** A connection through a media converter: panel port → converter → switch interface, two patches, one row. */

const dia = (w: World) => siteConnections(w.m(), w.site('AAA-1')).find(r => r.fiber_ref === 'DIA-1')!;

test('a connection through a converter: one row naming it, both segments planned, installed and ended together', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const mc = addDevice(w.store, aaa, { kind: 'converter', hostname: 'MC-1', model: 'Mini SFP-to-RJ45 Media Converter' });
  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1', viaDeviceId: mc });
  const row = dia(w);
  assert.deepEqual([row.patch_panel_port, row.switch_interface, row.status, row.via.device_name, row.via.in_port, row.via.out_port],
    ['Port 2', 'Ethernet 2/1', 'planned', 'MC-1', 'Fiber', 'Copper']);
  assert.deepEqual(row.segments.map((x: any) => `${x.from} → ${x.to}`), ['Port 2 → MC-1 Fiber', 'MC-1 Copper → SW-AAA Ethernet 2/1']);
  assert.equal(siteConnections(w.m(), aaa).length, 2, 'one row per connection');
  assert.equal(siteListItem(w.m(), aaa).connectionCount, 2);

  // The documents read the same path: panel → converter → switch.
  const view = buildSiteOutputView(w.store, aaa);
  const path = view.connections.find(c => c.panel.port.label === 'Port 2')!;
  assert.deepEqual([path.segments.length, path.terminal.device.name, path.switchInterface], [2, 'SW-AAA', 'Ethernet 2/1']);

  // IP settings go to the switch's end; inventory to the segment asked for.
  setIpConfig(w.store, aaa, patchForCircuit(w.m(), aaa, 'DIA-1').id, { ip_address: '192.0.2.2/31', gateway: '192.0.2.3' });
  assert.equal(dia(w).ip_config.ip_address, '192.0.2.2/31');
  const cable = Object.values(siteDeployment(w.m(), aaa).inventory.items as Record<string, any>).find(i => i.type === 'cable')!;
  assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 2/1', cableItemId: cable.id, patchId: dia(w).segments[0].patch_id });
  assert.equal(dia(w).segments[0].assigned_inventory.cable_model, 'LC/LC');
  assert.deepEqual(dia(w).segments[1].assigned_inventory, {});

  setConnectionStatus(w.store, aaa, 'Ethernet 2/1', 'installed');
  assert.deepEqual([dia(w).status, ...dia(w).segments.map((x: any) => x.status)], ['installed', 'installed', 'installed']);
  unassignPort(w.store, aaa, 'DIA-1', false);
  assert.equal(siteConnections(w.m(), aaa).some(r => r.fiber_ref === 'DIA-1'), false);
  assert.equal(w.m().s.localPatches.filter(p => p.siteId === aaa && (p.state === 'planned' || p.state === 'installed')).length, 1, 'both segments ended');
}));

test('"Via" in Edit Connection: added, refused when the converter is taken, and taken out again', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const mc = addDevice(w.store, aaa, { kind: 'converter', hostname: 'MC-1' });
  // WAVE-1 is installed on Port 1 / Ethernet 1/1; through the converter it's laid out again, in progress.
  editConnection(w.store, aaa, 'Ethernet 1/1', { viaDeviceId: mc, description: 'Through MC-1' });
  const wave = () => siteConnections(w.m(), aaa).find(r => r.fiber_ref === 'WAVE-1')!;
  assert.deepEqual([wave().via?.device_name, wave().status, wave().description], ['MC-1', 'in-progress', 'Through MC-1']);
  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' });
  assert.throws(() => editConnection(w.store, aaa, 'Ethernet 2/1', { viaDeviceId: mc }), /MC-1 is already used by WAVE-1/);
  assert.throws(() => assignPort(w.store, aaa, { fiberId: 'DZX-2', patchPanelPort: 'Port 3', switchInterface: 'Ethernet 3/1', deviceId: mc }), /converter sits between/);
  editConnection(w.store, aaa, 'Ethernet 1/1', { viaDeviceId: '' });
  assert.deepEqual([wave().via, wave().patch_panel_port, wave().switch_interface, wave().description], [undefined, 'Port 1', 'Ethernet 1/1', 'Through MC-1']);
  // A description change on a path through a converter keeps its patches.
  editConnection(w.store, aaa, 'Ethernet 1/1', { viaDeviceId: mc });
  const before = wave().patch_id;
  editConnection(w.store, aaa, 'Ethernet 1/1', { description: 'Renamed' });
  assert.deepEqual([wave().patch_id, wave().description], [before, 'Renamed']);
}));

test('the panel side of a converter path has its own connector and cable, kept or released on its own', () => withWorld(w => {
  const aaa = w.site('AAA-1');
  const mc = addDevice(w.store, aaa, { kind: 'converter', hostname: 'MC-1' });
  assignPort(w.store, aaa, { fiberId: 'DIA-1', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1', viaDeviceId: mc, connectorType: 'RJ45-100BASE-TX', cableType: 'Cat6' });
  editConnection(w.store, aaa, 'Ethernet 2/1', { panelConnectorType: 'SFP-1G-LX', panelCableType: 'LC/LC' });
  const cabling = () => [dia(w).connector_type, dia(w).cable_type, ...dia(w).segments.flatMap((x: any) => [x.connector_type, x.cable_type])];
  assert.deepEqual(cabling(), ['RJ45-100BASE-TX', 'Cat6', 'SFP-1G-LX', 'LC/LC', 'RJ45-100BASE-TX', 'Cat6']);

  // The documents read each side's cabling.
  const view = buildSiteOutputView(w.store, aaa);
  const path = view.connections.find(c => c.panel.port.label === 'Port 2')!;
  assert.deepEqual(path.segments.map(x => x.connectorType), ['SFP-1G-LX', 'RJ45-100BASE-TX']);

  // Installed with a cable on each side; replacing the panel side's cable type releases only that cable.
  const cable = Object.values(siteDeployment(w.m(), aaa).inventory.items as Record<string, any>).find(i => i.type === 'cable')!;
  for (const segment of dia(w).segments) assignInventory(w.store, 'AAA-1', { connectionInterface: 'Ethernet 2/1', cableItemId: cable.id, patchId: segment.patch_id });
  setConnectionStatus(w.store, aaa, 'Ethernet 2/1', 'installed');
  editConnection(w.store, aaa, 'Ethernet 2/1', { panelCableType: 'SC/UPC' });
  assert.deepEqual([dia(w).status, dia(w).segments[0].cable_type], ['in-progress', 'SC/UPC']);
  assert.deepEqual(dia(w).segments.map((x: any) => x.assigned_inventory.cable_model ?? null), [null, 'LC/LC']);

  // Laid out again on another panel port, the panel side keeps its cabling.
  editConnection(w.store, aaa, 'Ethernet 2/1', { patchPanelPort: 'Port 4' });
  assert.deepEqual([dia(w).patch_panel_port, dia(w).segments[0].connector_type, dia(w).segments[0].cable_type], ['Port 4', 'SFP-1G-LX', 'SC/UPC']);
}));
