import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validatePatchMatrixUpdate } from '../src/middleware/validation';

const connection = {
  patch_panel_port: '', switch_interface: '', fiber_ref: 'synthetic-circuit',
  connection_type: 'wave', connector_type: 'LC', cable_type: 'LC/LC',
  description: 'Planned, unpatched synthetic connection', status: 'planned',
  breakout_notes: 'preserve', assigned_inventory: { transceiver_id: 'synthetic-optic' },
  latency_nominal_ms: 10, latency_tolerance_ms: 2,
};

test('patch-matrix validation preserves existing connection fields and unassigned ports', () => {
  const req = { params: { id: 'TEST' }, body: { connections: [structuredClone(connection)] } };
  let error: unknown;
  validatePatchMatrixUpdate(req as any, {} as any, (e?: unknown) => { error = e; });
  assert.equal(error, undefined);
  assert.deepEqual(req.body.connections, [connection]);
});

function validate(value: Record<string, unknown>) {
  const req = { params: { id: 'TEST' }, body: { connections: [value] } };
  let error: unknown;
  validatePatchMatrixUpdate(req as any, {} as any, (e?: unknown) => { error = e; });
  return { body: req.body, error };
}

test('nested IP config round-trips and omitted cable type retains its legacy default', () => {
  const { cable_type, ...base } = connection;
  const ip_config = { ip_address: '192.0.2.2/31', gateway: '192.0.2.3',
    access_control: false, dns_servers: [{ ip: '192.0.2.53', hostname: 'synthetic' }],
    extra_prefixes: [{ prefix: '198.51.100.0/24', next_hop: '192.0.2.3', description: 'fixture', vlan: 123 }] };
  const result = validate({ ...base, ip_config });
  assert.equal(result.error, undefined);
  assert.deepEqual(result.body.connections, [{ ...connection, ip_config }]);
});

for (const [field, value] of [
  ['status', 'not-a-status'], ['connection_type', 'not-a-type'],
  ['fiber_count', 0], ['fiber_count', -1], ['fiber_count', '2'],
  ['latency_nominal_ms', 0], ['latency_tolerance_ms', -1],
  ['assigned_inventory', { transceiver_id: 123 }],
  ['ip_config', { ip_address: 123 }],
] as const) {
  test(`rejects invalid domain field ${field}=${JSON.stringify(value)}`, () => {
    assert.ok(validate({ ...connection, [field]: value }).error);
  });
}
