import { fiber, site, type Deployment } from './build';

/**
 * A realistic deployment for the document tests, made up and built through the services:
 * - ABC-XY1 (active, in-band management): a WAVE to DEF-UV2 and a DIA with DNS servers and extra prefixes, both
 *   installed with optics and cables; a DZX we're the Z side of, with a partner (an LOA can be made for it);
 *   another DZX without a partner, planned; and a planned WAVE to GHI-ST3.
 * - DEF-UV2 (active, out-of-band management): the WAVE from ABC-XY1 and the out-of-band line, installed; a DZX that
 *   isn't patched yet.
 * - GHI-ST3 (pending): its end of the planned WAVE.
 * The settings are complete: company, allowlist, accounts, SNMP and syslog, every secret stored.
 */

const SWITCH = 'Arista 7280CR3A-32S';

function siteBody(code: string, name: string, city: string, status: string, device: Record<string, unknown>) {
  return site(code, name, {
    status, ports: 24,
    devices: [{ kind: 'switch', serial: `SN-${code}`, model: SWITCH, rack_unit: '38', os_version: '4.32.3M', ...device }],
    more: {
      metadata: {
        site_name: code, location: `Example DC ${city}`, rack_location: `${city}:01:0101`, deployed_date: '2026-11-01', template: 'backbone-100g',
        rack_dimensions: { height: '45U', width: '600 mm', depth: '1200 mm' }, patch_panel: { max_ports: 24, rack_unit: '44' },
      },
      facility: { provider: 'Example Colo', facility_id: `${city}1`, address: `1 Example Street, ${city}`, cage_info: { cage_number: 'C1', cabinet_number: 'R1', demarc_panel: 'MMR-1' } },
      power_management: { power_circuit: { specification: '2x 208V 30A', type: 'redundant' }, pdu: { model_description: 'Example PDU', outlet_type: 'C13', rack_position: '0U rear' } },
      network: { router_ip: '203.0.113.1' },
    },
  });
}

const INBAND = { type: 'inband_single_ip', vrf_name: '', loopback_ip: '', oob_ip: '', oob_gateway: '', oob_interface: '' };
const optic = (site: string, model: string, serial: string, assignTo?: string) => ({ site, assignTo, item: { type: 'transceiver', model, manufacturer: 'Arista', serial_number: serial } });
const cables = (site: string, quantity: number, assignTo?: string) => ({ site, assignTo, item: { type: 'cable', model: 'LC/LC SM 2m', manufacturer: 'Corning', total_quantity: quantity } });

/** The secrets in the sample, to check that no document carries them. */
export const SAMPLE_SECRETS = ['admin-password-1', 'auth-secret-1', 'priv-secret-1', 'k3y5ecr3', `$6$opssalt$${'c'.repeat(86)}`];

export const sample: Deployment = {
  settings: {
    company: {
      legal_name: 'Example Networks LLC', short_name: 'EXN', business_address: '1 Main Street, Example City',
      contact: { primary: { name: 'Pat Lee', title: 'Network Engineer', phone: '+1 555 0100', email: 'pat@example.com' },
        authorized_signatory: { name: 'Sam Roe', title: 'President', email: 'sam@example.com' } },
    },
    allowlist: [{ ip: '198.51.100.10', description: 'NOC' }],
    snmp: { enabled: true, view_name: 'MONITOR', group_name: 'NMS' },
    snmpUsers: [{ username: 'nms', auth_password: 'auth-secret-1', priv_password: 'priv-secret-1', description: 'Monitoring' }],
    snmpAllowlist: [{ ip: '198.51.100.11', description: 'NMS' }],
    syslog: { enabled: true, format: 'rfc5424' },
    syslogHosts: [{ hostname: 'logs.example.com', port: 514, protocol: 'udp', description: 'Logs' }],
    accounts: [
      { username: 'admin', role: 'network-admin', privilege_level: 15, description: 'Admin', password: 'admin-password-1' },
      { username: 'ops', role: 'operator', privilege_level: 7, description: 'Operations', hash: `$6$opssalt$${'c'.repeat(86)}` },
    ],
    deviceSettings: { allowlistIncluded: true, authenticationMethod: 'local' },
  },
  sites: [
    siteBody('ABC-XY1', 'ABC XY1 DZD', 'XY1', 'active', { hostname: 'SW-ABC', management: INBAND,
      unsupported_transceiver: { enabled: true, vendor_name: 'ExampleOptics', unlock_code: 'k3y5ecr3' } }),
    siteBody('DEF-UV2', 'DEF UV2 DZD', 'UV2', 'active', { hostname: 'SW-DEF',
      management: { type: 'oob_dedicated', oob_ip: '192.0.2.10/30', oob_gateway: '192.0.2.9', oob_interface: 'Management1' } }),
    siteBody('GHI-ST3', 'GHI ST3 DZD', 'ST3', 'pending', { hostname: 'SW-GHI', management: INBAND }),
  ],
  fibers: [
    fiber('WAVE-ABC-DEF', 'wave', ['ABC-XY1', 'DEF-UV2'], { metadata: { name: 'ABC-DEF 100G wave', provider: 'Example Carrier', bandwidth: '100G', status: 'active' },
      circuit: { circuit_id: 'EXC-WAVE-1001', provider_reference: 'PR-1001' } }),
    fiber('DIA-ABC', 'dia', ['ABC-XY1'], { metadata: { name: 'ABC internet', provider: 'Example Transit', bandwidth: '10G' }, circuit: { circuit_id: 'EXT-DIA-2001' } }),
    fiber('DZX-ABC-1', 'dzx', ['ABC-XY1'], { metadata: { name: 'ABC exchange', provider: 'Example Colo', bandwidth: '100G' },
      circuit: { circuit_id: 'XC-3001', provider_reference: 'COLO-3001' },
      connection_relationship: { our_role: 'z_side', partner_company: 'Partner Telecom', partner_contact: { name: 'Alex Kim', title: 'NOC', phone: '', email: 'noc@partner.example' } } }),
    fiber('DZX-ABC-2', 'dzx', ['ABC-XY1'], { metadata: { name: 'ABC second exchange' }, connection_relationship: { our_role: 'z_side' } }),
    fiber('WAVE-ABC-GHI', 'wave', ['ABC-XY1', 'GHI-ST3'], { metadata: { name: 'ABC-GHI 100G wave', provider: 'Example Carrier' }, circuit: { circuit_id: 'EXC-WAVE-1002' } }),
    fiber('OOB-DEF', 'dia', ['DEF-UV2'], { metadata: { type: 'management_oob', name: 'DEF out-of-band line', provider: 'Example ISP', bandwidth: '100M' }, circuit: { circuit_id: 'ISP-OOB-4001' } }),
    fiber('DZX-DEF', 'dzx', ['DEF-UV2'], { metadata: { name: 'DEF exchange' }, connection_relationship: { our_role: 'z_side', partner_company: 'Partner Telecom' } }),
  ],
  stock: [
    optic('ABC-XY1', 'QSFP-100G-LR4', 'ABC-LR4-1', 'Ethernet 1/1'), cables('ABC-XY1', 6, 'Ethernet 1/1'),
    optic('ABC-XY1', 'QSFP-100G-LR4', 'ABC-LR4-2', 'Ethernet 2/1'),
    optic('ABC-XY1', 'QSFP-100G-LR4', 'ABC-LR4-3', 'Ethernet 3/1'),
    { site: 'ABC-XY1', item: { type: 'adapter', model: 'QSA', manufacturer: 'Arista' } },
    optic('DEF-UV2', 'QSFP-100G-LR4', 'DEF-LR4-1', 'Ethernet 1/1'), cables('DEF-UV2', 4, 'Ethernet 1/1'),
    { item: { type: 'transceiver', model: 'QSFP-100G-LR4', manufacturer: 'Arista', serial_number: 'WH-LR4-1' } },
  ],
  connections: [
    { site: 'ABC-XY1', fiber: 'WAVE-ABC-DEF', port: 'Port 1', iface: 'Ethernet 1/1', status: 'installed', description: 'Wave to DEF',
      ip: { ip_address: '10.1.2.0/31', remote_ip: '10.1.2.1/31', circuit_name: 'ABC-DEF' } },
    { site: 'ABC-XY1', fiber: 'DIA-ABC', port: 'Port 2', iface: 'Ethernet 2/1', status: 'installed',
      ip: { ip_address: '198.51.100.2/31', gateway: '198.51.100.3', provider: 'Example Transit', circuit_id: 'EXT-DIA-2001', access_control: true,
        dns_servers: [{ ip: '192.0.2.53', hostname: 'dns1.example.net' }, { ip: '192.0.2.54', hostname: 'dns2.example.net' }],
        extra_prefixes: [{ prefix: '203.0.113.16/28', next_hop: '198.51.100.3', description: 'Customer block', vlan: 100 }] } },
    { site: 'ABC-XY1', fiber: 'DZX-ABC-1', port: 'Port 3', iface: 'Ethernet 3/1', status: 'installed' },
    { site: 'ABC-XY1', fiber: 'DZX-ABC-2', port: 'Port 4', iface: 'Ethernet 4/1' },
    { site: 'ABC-XY1', fiber: 'WAVE-ABC-GHI', port: 'Port 5', iface: 'Ethernet 5/1', ip: { ip_address: '10.1.2.2/31', remote_ip: '10.1.2.3/31', circuit_name: 'ABC-GHI' } },
    { site: 'DEF-UV2', fiber: 'WAVE-ABC-DEF', port: 'Port 1', iface: 'Ethernet 1/1', status: 'installed', description: 'Wave to ABC',
      ip: { ip_address: '10.1.2.1/31', remote_ip: '10.1.2.0/31', circuit_name: 'ABC-DEF' } },
    { site: 'DEF-UV2', fiber: 'OOB-DEF', port: 'Port 2', iface: 'Management1', status: 'installed', connectorType: 'RJ45-1000BASE-T', cableType: 'Cat6' },
    { site: 'GHI-ST3', fiber: 'WAVE-ABC-GHI', port: 'Port 1', iface: 'Ethernet 1/1', ip: { ip_address: '10.1.2.3/31', remote_ip: '10.1.2.2/31', circuit_name: 'ABC-GHI' } },
  ],
};
