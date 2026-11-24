import { recordHandoff } from '../src/canonical/circuit-store';
import { change } from './fixtures/model';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fiber, site, storeWith, type Deployment } from './fixtures/build';
import { loadModel } from '../src/views/model';
import { siteConnections } from '../src/views/sites';
import { assignPort, editConnection, setConnectionStatus, unassignPort } from '../src/services/patchMatrix';

const deployment: Deployment = {
  sites: [site('AAA-1', 'AAA One', { devices: [{ kind: 'switch', hostname: 'SW-AAA', serial: 'SN-A', model: 'Arista 7280CR3A-32S' }] })],
  fibers: [fiber('WAVE-1', 'wave', ['AAA-1'], { metadata: { name: 'Wave' } }), fiber('DZX-2', 'dzx', ['AAA-1'], { metadata: { name: 'DZX' } })],
  connections: [{ site: 'AAA-1', fiber: 'WAVE-1', port: 'Port 1', iface: 'Ethernet 1/1', status: 'installed', description: 'Kept on the row' }],
};

test('a decommissioned connection stays in the matrix until set back, unassigned or replaced', () => {
  const store = storeWith(deployment);
  try {
    const site = loadModel(store).siteByCode.get('aaa-1')!;
    const rows = () => siteConnections(loadModel(store), site).map(r => `${r.patch_panel_port}|${r.switch_interface}|${r.fiber_ref}|${r.status}`);
    assert.deepEqual(rows(), ['Port 1|Ethernet 1/1|WAVE-1|installed']);

    setConnectionStatus(store, site, 'Ethernet 1/1', 'decommissioned');
    assert.deepEqual(rows(), ['Port 1|Ethernet 1/1|WAVE-1|decommissioned']);
    assert.throws(() => editConnection(store, site, 'Ethernet 1/1', { description: 'x' }), /decommissioned; set it back/);

    // Set back: planned again on the same ports with its details, then installed.
    setConnectionStatus(store, site, 'Ethernet 1/1', 'installed');
    assert.deepEqual(rows(), ['Port 1|Ethernet 1/1|WAVE-1|installed']);
    assert.equal(siteConnections(loadModel(store), site)[0]!.description, 'Kept on the row');

    // Setting it back follows where the fiber is delivered now: not on a port another fiber holds.
    setConnectionStatus(store, site, 'Ethernet 1/1', 'decommissioned');
    assignPort(store, site, { fiberId: 'DZX-2', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 2/1' });
    unassignPort(store, site, 'DZX-2', false);
    const m = loadModel(store);
    const wave = m.s.endpoints.find(e => m.circuitCode.get(e.circuitId) === 'WAVE-1' && e.siteId === site)!;
    const port = (label: string) => m.s.ports.find(p => p.label === label)!.id;
    change(store, recordHandoff, { endpointId: wave.id, portIds: [port('Port 3')] });
    setConnectionStatus(store, site, 'Ethernet 1/1', 'planned');
    assert.equal(loadModel(store).s.handoffs.find(h => h.endpointId === wave.id)!.portIds[0], port('Port 1'), 'the handoff follows the row back');
    setConnectionStatus(store, site, 'Ethernet 1/1', 'installed');

    // Unassigning a decommissioned row takes it off the matrix.
    setConnectionStatus(store, site, 'Ethernet 1/1', 'decommissioned');
    unassignPort(store, site, 'WAVE-1', false);
    assert.deepEqual(rows(), []);

    // Another fiber can't be assigned where WAVE-1 is still delivered.
    assert.throws(() => assignPort(store, site, { fiberId: 'DZX-2', patchPanelPort: 'Port 1', switchInterface: 'Ethernet 2/1' }),
      /Port 1 is where WAVE-1 is delivered. To free it, disconnect that fiber with "Also remove fiber connection from this site" ticked/);

    // A new assignment on the same interface replaces the decommissioned row.
    assignPort(store, site, { fiberId: 'WAVE-1', patchPanelPort: 'Port 1', switchInterface: 'Ethernet 1/1' });
    setConnectionStatus(store, site, 'Ethernet 1/1', 'decommissioned');
    assignPort(store, site, { fiberId: 'DZX-2', patchPanelPort: 'Port 2', switchInterface: 'Ethernet 1/1' });
    assert.deepEqual(rows(), ['Port 2|Ethernet 1/1|DZX-2|planned']);
    // …and stays replaced when that one is unassigned.
    unassignPort(store, site, 'DZX-2', false);
    assert.deepEqual(rows(), []);
  } finally { store.close(); }
});
