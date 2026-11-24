import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDevice, installSiteDevice, removeSiteDevice, updateSiteDevice } from '../src/services/devices';
import { saveOobConfig } from '../src/services/sites';
import { addInventory } from '../src/services/inventory';
import { siteDeployment, siteDevice, siteInventoryItems } from '../src/views/sites';
import { withWorld, type World } from './fixtures/world';

/** A site's devices on the Devices tab (services/devices.ts), and the switch's OOB settings (services/sites.ts). */

const devices = (w: World, site = 'AAA-1') => siteDeployment(w.m(), w.site(site)).devices as Record<string, any>[];
const switchId = (w: World, site = 'AAA-1') => siteDevice(w.m(), w.site(site)).device!.id;

test('the switch: renamed, its details saved, its model kept to the recorded port layout', () => withWorld(w => {
  const siteId = w.site('AAA-1');
  updateSiteDevice(w.store, siteId, switchId(w), { hostname: 'SW-AAA-2', serial: 'SN-2', os_version: '4.30', rack_unit: '22', unsupported_transceiver: { enabled: true, vendor_name: 'Vendor' } });
  const [sw] = devices(w);
  assert.deepEqual([sw!.hostname, sw!.serial, sw!.os_version, sw!.rack_unit, sw!.unsupported_transceiver.vendor_name], ['SW-AAA-2', 'SN-2', '4.30', '22', 'Vendor']);
  assert.throws(() => updateSiteDevice(w.store, siteId, switchId(w), { model: 'Arista 7050' }), /recorded with the 7280CR3A-32S port layout/);
  assert.throws(() => updateSiteDevice(w.store, siteId, switchId(w, 'BBB-2'), { hostname: 'X' }), /not at this site/);
}));

test('a site lists its devices: a second switch and a converter with its two ports, each with its own management', () => withWorld(w => {
  const siteId = w.site('AAA-1');
  addDevice(w.store, siteId, { kind: 'converter', hostname: 'MC-1', model: 'Mini SFP-to-RJ45 Media Converter' });
  addDevice(w.store, siteId, { kind: 'switch', hostname: 'SW-AAA-B', model: 'Arista 7050', rack_unit: '18', ports: ['Ethernet1', 'Ethernet2'] });
  const list = devices(w);
  assert.deepEqual(list.map(d => [d.hostname, d.kind, d.status]), [['SW-AAA', 'switch', 'installed'], ['SW-AAA-B', 'switch', 'installed'], ['MC-1', 'converter', 'installed']],
    'switches first; an active site installs what is added');
  assert.deepEqual(list[2]!.ports.map((p: any) => p.label), ['Fiber', 'Copper']);
  assert.equal(list[2]!.management, undefined, 'a converter has no management');
  assert.equal(list[0]!.ports, undefined, 'the 32S keeps its fixed layout');
  assert.deepEqual(list[1]!.ports.map((p: any) => p.label), ['Ethernet1', 'Ethernet2']);

  // Management is saved with the device's other details.
  updateSiteDevice(w.store, siteId, list[1]!.id, { rack_unit: '18', management: { type: 'oob_dedicated', oob_ip: '192.0.2.20/30', oob_gateway: '192.0.2.21' } });
  const after = devices(w);
  assert.deepEqual([after[1]!.management.type, after[1]!.management.oob_ip, after[1]!.management.oob_gateway], ['oob_dedicated', '192.0.2.20/30', '192.0.2.21']);
  assert.equal(after[0]!.management.type, 'inband_single_ip', "the other switch's management is unchanged");
  updateSiteDevice(w.store, siteId, list[1]!.id, { serial: 'SN-B' });
  assert.equal(devices(w)[1]!.management.oob_ip, '192.0.2.20/30', 'saving other details leaves management as it was');
  assert.throws(() => updateSiteDevice(w.store, siteId, list[2]!.id, { management: { type: 'oob_dedicated' } }), /converter has no management/);
  addDevice(w.store, siteId, { kind: 'server', hostname: 'SRV-1', management: { type: 'oob_dedicated', oob_ip: '192.0.2.30/30', oob_gateway: '192.0.2.29' } });
  assert.equal(devices(w).find(d => d.hostname === 'SRV-1')!.management.oob_ip, '192.0.2.30/30', 'a device can be added with its management');
  assert.throws(() => addDevice(w.store, siteId, { kind: 'converter', hostname: 'MC-2', ports: ['Only one'] }), /exactly two ports/);
}));

test('a device from the inventory keeps its identity; planned on a pending site until installed; removed unless in use', () => withWorld(w => {
  const siteId = w.site('BBB-2');
  const itemId = addInventory(w.store, { type: 'switch', model: 'Arista 7280CR3A-32S', serial_number: 'SN-STOCK' }, null);
  const deviceId = addDevice(w.store, siteId, { inventory_item_id: itemId, hostname: 'SW-BBB-2', rack_unit: '30' });
  assert.equal(deviceId, itemId, 'the item became the device');
  const added = devices(w, 'BBB-2').find(d => d.id === deviceId)!;
  assert.deepEqual([added.serial, added.status, added.rack_unit, added.ports], ['SN-STOCK', 'planned', '30', undefined], 'a 32S from stock gets its port layout');
  assert.throws(() => addDevice(w.store, siteId, { inventory_item_id: itemId, hostname: 'Again' }), /already placed at a site/);

  installSiteDevice(w.store, siteId, deviceId);
  assert.equal(devices(w, 'BBB-2').find(d => d.id === deviceId)!.status, 'installed');
  assert.ok(deviceId in siteInventoryItems(w.m(), siteId), 'an installed device is in the site\'s inventory');

  removeSiteDevice(w.store, siteId, deviceId);
  assert.ok(!devices(w, 'BBB-2').some(d => d.id === deviceId));
  assert.ok(deviceId in siteInventoryItems(w.m(), siteId), 'a removed device stays in the site\'s stock');
  addDevice(w.store, siteId, { inventory_item_id: deviceId, hostname: 'SW-BBB-2', status: 'planned' });
  assert.equal(devices(w, 'BBB-2').find(d => d.id === deviceId)!.status, 'planned', 'a removed device can be added back');
  // AAA-1's switch carries WAVE-1.
  assert.throws(() => removeSiteDevice(w.store, w.site('AAA-1'), switchId(w)), /Connections still use this device/);
}));

test('out-of-band management: address and gateway on the MGMT VRF; malformed values and in-band changes are refused', () => withWorld(w => {
  const siteId = w.site('AAA-1');
  saveOobConfig(w.store, siteId, { ip_address: '192.0.2.10/30', gateway: '192.0.2.9' });
  const ctx = w.m().s.networkContexts.find(c => c.routeScope.kind === 'vrf' && c.routeScope.vrfName === 'MGMT')!;
  assert.deepEqual([ctx.interfaces[0]!.label, ctx.interfaces[0]!.addresses[0]!.cidr, ctx.routes[0]!.nextHop], ['Management1', '192.0.2.10/30', '192.0.2.9']);
  saveOobConfig(w.store, siteId, { gateway: '192.0.2.8' });
  const again = w.m().s.networkContexts.find(c => c.id === ctx.id)!;
  assert.deepEqual([again.interfaces[0]!.addresses[0]!.cidr, again.routes[0]!.nextHop], ['192.0.2.10/30', '192.0.2.8'], 'a field left out keeps its value');
  assert.throws(() => saveOobConfig(w.store, siteId, { ip_address: '192.0.2.10' }), /needs a prefix length/);
  assert.throws(() => updateSiteDevice(w.store, siteId, switchId(w), { management: { type: 'inband_single_ip' } }), /from out-of-band to in-band/);
}));

test('a media converter added to the inventory as a device is added to a site as a converter; its chassis is not', () => withWorld(w => {
  const siteId = w.site('AAA-1');
  const item = addInventory(w.store, { type: 'device', manufacturer: 'Generic', model: 'Mini SFP-to-RJ45 Media Converter', serial_number: 'MC-SN-1' }, 'AAA-1');
  const chassis = addInventory(w.store, { type: 'device', model: 'Rack Chassis - Mini Media Converter Rack Mount', serial_number: 'CH-1' }, 'AAA-1');
  addDevice(w.store, siteId, { inventory_item_id: item, hostname: 'MC-1' });
  const mc = devices(w).find(d => d.hostname === 'MC-1')!;
  assert.deepEqual([mc.kind, mc.serial, mc.ports.map((p: any) => p.label)], ['converter', 'MC-SN-1', ['Fiber', 'Copper']]);
  assert.throws(() => addDevice(w.store, siteId, { inventory_item_id: chassis, hostname: 'Chassis' }), /not a switch, converter or server/);
  // A server added on the Devices tab is a "device" in the site's inventory, not a switch.
  addDevice(w.store, siteId, { kind: 'server', hostname: 'SRV-1', model: 'Dell R650', serial: 'SRV-SN-1', status: 'installed' });
  assert.equal(Object.values(siteInventoryItems(w.m(), siteId)).find(i => i.serial_number === 'SRV-SN-1')?.type, 'device');
}));
