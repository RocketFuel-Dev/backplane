#!/usr/bin/env node
// Two demo sites for trying several devices per site and media converters by hand, built through the API as the
// screens would: `scripts/dev.sh demo` (API at http://127.0.0.1:$API_PORT/api), or `node scripts/demo-sites.mjs <api>`.
//
// DEMO-MULTI (active): two switches with the same interface names, a converter taken from the site's stock, a second
//   converter still planned, and a server off the rack. Connections on each switch, one through the converter with
//   fiber on the panel side and copper on the switch side, one to the server, one with a QSA adapter. Cables of one
//   type with two part numbers.
// DEMO-CONV (active): one switch and two converters. Connections in every status: through a converter installed (with
//   inventory on both sides) and planned (no panel-side cabling yet), direct in progress, decommissioned and planned.
//   One DIA: a switch has one default route, so a second DIA couldn't have its gateway.
//
// Test values only. Sites can't be deleted, so the script stops if they exist; start again from an empty database.

const API = process.argv[2] ?? `http://127.0.0.1:${process.env.API_PORT ?? 3031}/api`;

async function call(method, path, body) {
  const response = await fetch(API + path, {
    method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.success === false) throw new Error(`${method} ${path}: ${response.status} ${json.error ?? json.message ?? ''}`);
  return json.data;
}
const say = text => console.log(`  ${text}`);
const iface = name => encodeURIComponent(name);

const INBAND = { type: 'inband_single_ip', vrf_name: '', loopback_ip: '', oob_ip: '', oob_gateway: '', oob_interface: '' };
const SWITCH = { model: 'Arista 7280CR3A-32S', os_version: '4.32.3M' };

function site(id, name, city, rackUnit) {
  return {
    id,
    metadata: {
      name: `${name} DZD`, site_name: name, location: `Demo DC ${city}`, rack_location: 'DEMO:01:0101',
      rack_dimensions: { height: '45 U', depth: '40 inches', width: '24 inches' },
      patch_panel: { max_ports: 24, rack_unit: '44' },
      deployed_date: '2026-11-01', status: 'pending', template: 'backbone-100g',
    },
    devices: [{ kind: 'switch', hostname: `${id}-SW1`, serial: `SN-${id}-1`, rack_unit: rackUnit, ...SWITCH, management: INBAND }],
    patch_matrix: { description: `Patch matrix for ${name}`, connections: [] },
    network: { router_ip: '203.0.113.1', management: INBAND },
    facility: { provider: 'Demo Facilities', facility_id: `${city} 1`, address: `1 Demo Street, ${city}`, cage_info: { cage_number: 'C1', cabinet_number: 'R1', demarc_panel: 'MMR-1' } },
    fiber_connections: [],
    power_management: { power_circuit: { specification: '2x 208V 30A', type: 'single' }, pdu: { model_description: 'Demo PDU', outlet_type: 'C13' } },
  };
}

function fiber(circuit, type, sites) {
  return {
    metadata: { name: `Demo ${type.toUpperCase()} ${circuit}`, type, provider: 'Demo Carrier', bandwidth: type === 'dia' ? '1G' : '100G', status: 'pending', installed_date: '2026-11-01' },
    circuit: { circuit_id: circuit, provider_reference: `REF-${circuit}`, diversity: 'none', protection: 'unprotected' },
    connection_relationship: { our_role: 'a_side', partner_company: '', partner_contact: { name: '', title: '', phone: '', email: '' } },
    endpoints: sites.map(([id, location]) => ({ site_id: id, location, datacenter: `Demo DC ${location}` })),
    _metadata: { needsPatchMatrix: true, incompleteEndpoints: sites.map(([id]) => id), siteIds: sites.map(([id]) => id) },
  };
}

const item = (type, model, extra) => ({ type, model, received_date: '2026-11-01T00:00:00.000Z', received_via_shipment_id: 'MANUAL_ADD', status: 'available', ...extra });
const optic = (model, serial, partNumber) => item('transceiver', model, { manufacturer: 'Arista', serial_number: serial, part_number: partNumber });
const cables = (model, quantity, partNumber) => item('cable', model, { manufacturer: 'Corning', part_number: partNumber, total_quantity: quantity, available_quantity: quantity, in_use_quantity: 0 });

/** Stock for a site, as the screens add it: into the warehouse, then moved to the site. */
async function stock(siteId, body) {
  const added = await call('POST', '/warehouse/inventory', body);
  await call('POST', `/warehouse/inventory/${encodeURIComponent(added.id)}/move`, { to: siteId, quantity: body.total_quantity ?? 1, reason: 'Demo stock' });
}

/** The site's inventory as a list, and an item in it. */
const inventory = async id => Object.values(await call('GET', `/sites/${id}/inventory`));
const find = (items, test, what) => { const found = items.find(test); if (!found) throw new Error(`No ${what} in the inventory`); return found.id; };

async function setActive(id) {
  const s = await call('GET', `/sites/${id}`);
  // The site form saves the whole form; only the status changes here.
  await call('PATCH', `/sites/${id}`, { id: s.id, revision: s.revision, metadata: { ...s.metadata, status: 'active' }, facility: s.facility, power_management: s.power_management, network: { router_ip: s.network?.router_ip ?? '' } });
}

const row = async (id, fiberId) => (await call('GET', `/sites/${id}`)).patch_matrix.connections.find(c => c.fiber_ref === fiberId);

async function main() {
  const existing = await call('GET', '/sites?pageSize=500');
  if (existing.items.some(s => s.id === 'DEMO-MULTI' || s.id === 'DEMO-CONV')) {
    console.log('The demo sites are already there. To start again, stop the app and delete the database.');
    return;
  }

  console.log('DEMO-MULTI: two switches, converters and a server');
  const multi = (await call('POST', '/sites', site('DEMO-MULTI', 'Demo Multi', 'Multi', '38'))).id;
  console.log('DEMO-CONV: one switch, two converters, connections in every status');
  const conv = (await call('POST', '/sites', site('DEMO-CONV', 'Demo Converters', 'Conv', '38'))).id;
  await setActive(multi);
  await setActive(conv);
  say('both sites active (their switches installed)');

  // Fibers: a WAVE between the sites, the rest at one site each.
  const fibers = {};
  for (const [circuit, type, sites] of [
    ['DEMO-WAVE-1', 'wave', [[multi, 'Multi'], [conv, 'Conv']]],
    ['DEMO-WAVE-2', 'wave', [[multi, 'Multi'], [conv, 'Conv']]],
    ['DEMO-WAVE-3', 'wave', [[multi, 'Multi']]],
    ['DEMO-DIA-1', 'dia', [[multi, 'Multi']]],
    ['DEMO-DIA-2', 'dia', [[multi, 'Multi']]],
    ['DEMO-DZX-1', 'dzx', [[multi, 'Multi']]],
    ['DEMO-DIA-3', 'dia', [[conv, 'Conv']]],
    ['DEMO-DZX-3', 'dzx', [[conv, 'Conv']]],
    ['DEMO-DZX-2', 'dzx', [[conv, 'Conv']]],
    ['DEMO-WAVE-4', 'wave', [[conv, 'Conv']]],
  ]) fibers[circuit] = (await call('POST', '/fibers', fiber(circuit, type, sites))).id;
  say(`${Object.keys(fibers).length} fibers`);

  // ---- DEMO-MULTI ----
  // Inventory: optics and cables with part numbers (two stocks of the same cable model), a QSA adapter with its SFP,
  // and a media converter and its rack chassis as devices.
  for (const body of [
    optic('QSFP-100G-LR4', 'DEMO-M-LR4-1', 'QSFP-100G-LR4-AR'), optic('QSFP-100G-LR4', 'DEMO-M-LR4-2', 'QSFP-100G-LR4-AR'),
    optic('QSFP-100G-LR4', 'DEMO-M-LR4-3', 'QSFP-100G-LR4-FS'),
    optic('SFP-1G-LX', 'DEMO-M-LX-1', 'SFP-1G-LX-AR'), optic('SFP-10G-LR', 'DEMO-M-10G-1', 'SFP-10G-LR-AR'),
    item('adapter', 'QSA', { manufacturer: 'Arista', serial_number: 'DEMO-M-QSA-1', part_number: 'CVR-QSFP-SFP10G', adapter_specs: { adapter_type: 'QSA' } }),
    cables('LC/LC SM 2m', 6, 'CORNING-LCLC-2M-A'), cables('LC/LC SM 2m', 4, 'FS-LCLC-2M-B'), cables('Cat6 1m', 4, 'CAT6-1M'),
    item('device', 'Mini SFP-to-RJ45 Media Converter', { manufacturer: 'Generic', serial_number: 'DEMO-M-MC-1', part_number: 'MC-SFP-RJ45' }),
    item('device', 'Rack Chassis - Mini Media Converter Rack Mount', { manufacturer: 'Generic', serial_number: 'DEMO-M-CH-1' }),
  ]) await stock(multi, body);
  say('inventory: optics, adapter, cables with two part numbers, a converter and its chassis');

  // Devices: a second 32S (out-of-band management), the converter from stock, a planned converter, a server.
  const sw1 = (await call('GET', `/sites/${multi}`)).devices.find(d => d.kind === 'switch').id;
  const sw2 = (await call('POST', `/sites/${multi}/devices`, { kind: 'switch', hostname: 'DEMO-MULTI-SW2', serial: 'SN-DEMO-MULTI-2', rack_unit: '36', ...SWITCH,
    management: { type: 'oob_dedicated', oob_ip: '192.0.2.10/30', oob_gateway: '192.0.2.9', oob_interface: 'Management1' } })).id;
  const stockConverter = find(await inventory(multi), i => i.serial_number === 'DEMO-M-MC-1', 'converter');
  const mc1 = (await call('POST', `/sites/${multi}/devices`, { inventory_item_id: stockConverter, hostname: 'DEMO-MULTI-MC1', rack_unit: '40' })).id;
  await call('POST', `/sites/${multi}/devices`, { kind: 'converter', hostname: 'DEMO-MULTI-MC2', model: 'Mini SFP-to-RJ45 Media Converter', status: 'planned' });
  const server = (await call('POST', `/sites/${multi}/devices`, { kind: 'server', hostname: 'DEMO-MULTI-SRV1', model: 'Dell R650', serial: 'SN-SRV-1', ports: ['eno1', 'eno2'] })).id;
  say('devices: SW1, SW2 (OOB), MC1 (from stock), MC2 (planned), SRV1 (not rack-mounted)');

  // Connections.
  const assign = (s, circuit, port, intf, more = {}) => call('POST', `/sites/${s}/ports/assign`,
    { fiberId: fibers[circuit], patchPanelPort: port, switchInterface: intf, connectorType: 'QSFP-100G-LR4', cableType: 'LC/LC', ...more });
  await assign(multi, 'DEMO-WAVE-1', 'Port 1', 'Ethernet 1/1', { deviceId: sw1 });
  await assign(multi, 'DEMO-WAVE-2', 'Port 2', 'Ethernet 1/1', { deviceId: sw2 });
  await assign(multi, 'DEMO-WAVE-3', 'Port 3', 'Ethernet 3/1', { deviceId: sw1, connectorType: 'QSA+SFP-10G-LR' });
  await assign(multi, 'DEMO-DIA-1', 'Port 5', 'Ethernet 5/1', { deviceId: sw1, connectorType: 'RJ45-100BASE-TX', cableType: 'Cat6' });
  await call('PUT', `/sites/${multi}/connections/${iface('Ethernet 5/1')}`, { deviceId: sw1, viaDeviceId: mc1, panelConnectorType: 'SFP-1G-LX', panelCableType: 'LC/LC' });
  await assign(multi, 'DEMO-DIA-2', 'Port 6', 'Ethernet 6/1', { deviceId: sw2 });
  await assign(multi, 'DEMO-DZX-1', 'Port 8', 'eno1', { deviceId: server, connectorType: 'SFP-1G-LX' });
  await call('PATCH', `/sites/${multi}/patch-matrix/${fibers['DEMO-DIA-1']}`, { ip_config: { ip_address: '198.51.100.2/31', gateway: '198.51.100.3', provider: 'Demo Carrier', circuit_id: 'REF-DEMO-DIA-1' } });
  await call('PATCH', `/sites/${multi}/patch-matrix/${fibers['DEMO-DIA-2']}`, { ip_config: { ip_address: '198.51.100.4/31', gateway: '198.51.100.5' } });

  // WAVE-1 installed with an optic and a cable from the second part number; DIA-1's panel side has its optic and
  // cable, its switch side still to do (in progress).
  let items = await inventory(multi);
  await call('POST', `/sites/${multi}/inventory/assign`, { connectionInterface: 'Ethernet 1/1', deviceId: sw1,
    transceiverItemId: find(items, i => i.serial_number === 'DEMO-M-LR4-1', 'LR4'), cableItemId: find(items, i => i.type === 'cable' && i.part_number === 'FS-LCLC-2M-B', 'cable') });
  await call('PATCH', `/connections/${multi}/${iface('Ethernet 1/1')}/status`, { status: 'installed', deviceId: sw1 });
  const dia1 = await row(multi, fibers['DEMO-DIA-1']);
  await call('POST', `/sites/${multi}/inventory/assign`, { connectionInterface: 'Ethernet 5/1', deviceId: sw1, patchId: dia1.segments[0].patch_id,
    transceiverItemId: find(items, i => i.serial_number === 'DEMO-M-LX-1', 'SFP'), cableItemId: find(items, i => i.type === 'cable' && i.part_number === 'CORNING-LCLC-2M-A', 'cable') });
  await call('PATCH', `/connections/${multi}/${iface('Ethernet 5/1')}/status`, { status: 'in-progress', deviceId: sw1 });
  say('connections: WAVE-1 installed on SW1 1/1, WAVE-2 on SW2 1/1, WAVE-3 with QSA on SW1 3/1,');
  say('             DIA-1 via MC1 to SW1 5/1 (in progress), DIA-2 on SW2 6/1, DZX-1 to SRV1 eno1');

  // ---- DEMO-CONV ----
  for (const body of [
    optic('SFP-1G-LX', 'DEMO-C-LX-1', 'SFP-1G-LX-AR'), optic('SFP-1G-LX', 'DEMO-C-LX-2', 'SFP-1G-LX-AR'),
    optic('RJ45-100BASE-TX', 'DEMO-C-RJ-1', 'SFP-1G-T-AR'),
    optic('QSFP-100G-LR4', 'DEMO-C-LR4-1', 'QSFP-100G-LR4-AR'), optic('QSFP-100G-LR4', 'DEMO-C-LR4-2', 'QSFP-100G-LR4-AR'),
    cables('LC/LC SM 2m', 6, 'CORNING-LCLC-2M-A'), cables('Cat6 1m', 6, 'CAT6-1M'),
  ]) await stock(conv, body);
  const csw = (await call('GET', `/sites/${conv}`)).devices.find(d => d.kind === 'switch').id;
  const mcA = (await call('POST', `/sites/${conv}/devices`, { kind: 'converter', hostname: 'DEMO-CONV-MCA', model: 'Mini SFP-to-RJ45 Media Converter', serial: 'SN-MCA', rack_unit: '40' })).id;
  const mcB = (await call('POST', `/sites/${conv}/devices`, { kind: 'converter', hostname: 'DEMO-CONV-MCB', model: 'Mini SFP-to-RJ45 Media Converter', serial: 'SN-MCB' })).id;
  say('devices: SW1, MCA (rack unit 40), MCB (not rack-mounted)');

  await assign(conv, 'DEMO-WAVE-1', 'Port 1', 'Ethernet 1/1');
  await assign(conv, 'DEMO-WAVE-2', 'Port 2', 'Ethernet 2/1');
  await assign(conv, 'DEMO-DIA-3', 'Port 5', 'Ethernet 5/1', { connectorType: 'RJ45-100BASE-TX', cableType: 'Cat6' });
  await call('PUT', `/sites/${conv}/connections/${iface('Ethernet 5/1')}`, { viaDeviceId: mcA, panelConnectorType: 'SFP-1G-LX', panelCableType: 'LC/LC' });
  await assign(conv, 'DEMO-DZX-3', 'Port 6', 'Ethernet 6/1', { connectorType: 'RJ45-100BASE-TX', cableType: 'Cat6' });
  await call('PUT', `/sites/${conv}/connections/${iface('Ethernet 6/1')}`, { viaDeviceId: mcB });
  await assign(conv, 'DEMO-DZX-2', 'Port 8', 'Ethernet 8/1');
  await assign(conv, 'DEMO-WAVE-4', 'Port 10', 'Ethernet 10/1');
  await call('PATCH', `/sites/${conv}/patch-matrix/${fibers['DEMO-DIA-3']}`, { ip_config: { ip_address: '198.51.100.10/31', gateway: '198.51.100.11', provider: 'Demo Carrier', circuit_id: 'REF-DEMO-DIA-3' } });

  // DIA-3 through MCA installed, with an optic and cable on each side.
  items = await inventory(conv);
  const dia3 = await row(conv, fibers['DEMO-DIA-3']);
  await call('POST', `/sites/${conv}/inventory/assign`, { connectionInterface: 'Ethernet 5/1', patchId: dia3.segments[0].patch_id,
    transceiverItemId: find(items, i => i.serial_number === 'DEMO-C-LX-1', 'SFP'), cableItemId: find(items, i => i.type === 'cable' && /LC/.test(i.model), 'LC cable') });
  await call('POST', `/sites/${conv}/inventory/assign`, { connectionInterface: 'Ethernet 5/1', patchId: dia3.segments[1].patch_id,
    transceiverItemId: find(items, i => i.serial_number === 'DEMO-C-RJ-1', 'RJ45 optic'), cableItemId: find(items, i => i.type === 'cable' && /Cat6/.test(i.model), 'Cat6 cable') });
  await call('PATCH', `/connections/${conv}/${iface('Ethernet 5/1')}/status`, { status: 'installed' });
  // WAVE-1 installed (both ends now installed), DZX-2 in progress, WAVE-4 installed then decommissioned.
  await call('POST', `/sites/${conv}/inventory/assign`, { connectionInterface: 'Ethernet 1/1',
    transceiverItemId: find(items, i => i.serial_number === 'DEMO-C-LR4-1', 'LR4'), cableItemId: find(items, i => i.type === 'cable' && /LC/.test(i.model), 'LC cable') });
  await call('PATCH', `/connections/${conv}/${iface('Ethernet 1/1')}/status`, { status: 'installed' });
  await call('PATCH', `/connections/${conv}/${iface('Ethernet 8/1')}/status`, { status: 'in-progress' });
  await call('PATCH', `/connections/${conv}/${iface('Ethernet 10/1')}/status`, { status: 'installed' });
  await call('PATCH', `/connections/${conv}/${iface('Ethernet 10/1')}/status`, { status: 'decommissioned' });
  say('connections: WAVE-1 installed, WAVE-2 planned, DIA-3 via MCA installed (both sides stocked),');
  say('             DZX-3 via MCB planned (no panel-side cabling), DZX-2 in progress, WAVE-4 decommissioned');
  console.log('Done.');
}

main().catch(error => { console.error(error.message); process.exit(1); });
