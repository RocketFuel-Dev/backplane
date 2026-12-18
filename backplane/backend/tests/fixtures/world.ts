import { CanonicalStore } from '../../src/canonical/store';
import { loadModel, type Model } from '../../src/views/model';
import { build, fiber, site, type Deployment } from './build';

/**
 * A small deployment:
 * - AAA-1 is active, with a 4-port panel and an installed 32S switch. WAVE-1 is installed there on Port 1 /
 *   Ethernet 1/1; DIA-1 and DZX-2 are at the site but not patched yet. Its stock has a transceiver, an adapter and
 *   five LC/LC cables.
 * - BBB-2 is pending, with a 2-port panel and a switch that is only planned there.
 * - The warehouse has a transceiver and ten LC/LC cables.
 */
export const world: Deployment = {
  sites: [
    site('AAA-1', 'AAA One', { devices: [{ kind: 'switch', hostname: 'SW-AAA', serial: 'SN-A', model: 'Arista 7280CR3A-32S', rack_unit: '20' }] }),
    site('BBB-2', 'BBB Two', { status: 'pending', ports: 2, devices: [{ kind: 'switch', hostname: 'SW-BBB', serial: 'SN-B', model: 'Arista 7280CR3A-32S' }] }),
  ],
  fibers: [
    fiber('WAVE-1', 'wave', ['AAA-1', 'BBB-2'], { metadata: { name: 'Wave AAA' } }),
    fiber('DIA-1', 'dia', ['AAA-1'], { metadata: { name: 'AAA internet', provider: 'Transit Co' } }),
    fiber('DZX-2', 'dzx', ['AAA-1'], { metadata: { name: 'AAA exchange' }, connection_relationship: { partner_company: 'Partner Inc' } }),
  ],
  stock: [
    { site: 'AAA-1', item: { type: 'transceiver', model: 'QSFP-100G-LR4', serial_number: 'T-AAA-1' } },
    { site: 'AAA-1', item: { type: 'adapter', model: 'QSA', serial_number: 'A-AAA-1' } },
    { site: 'AAA-1', item: { type: 'cable', model: 'LC/LC', total_quantity: 5 } },
    { item: { type: 'transceiver', model: 'QSFP-100G-LR4', serial_number: 'T-WH-1' } },
    { item: { type: 'cable', model: 'LC/LC', total_quantity: 10 } },
  ],
  connections: [{ site: 'AAA-1', fiber: 'WAVE-1', port: 'Port 1', iface: 'Ethernet 1/1', status: 'installed' }],
};

export interface World { store: CanonicalStore; m: () => Model; site: (code: string) => string; circuit: (code: string) => string }

/** Runs `fn` against a fresh in-memory copy of the world. */
function worldIn(store: CanonicalStore): World {
  build(store, world);
  const m = () => loadModel(store);
  return { store, m, site: code => m().siteByCode.get(code.toLowerCase())!, circuit: code => m().circuitByCode.get(code.toLowerCase())! };
}

export function withWorld(fn: (w: World) => void): void {
  const store = new CanonicalStore(':memory:');
  try { fn(worldIn(store)); } finally { store.close(); }
}

/** withWorld for a test that awaits (requests to the app, say). */
export async function withWorldAsync(fn: (w: World) => Promise<void>): Promise<void> {
  const store = new CanonicalStore(':memory:');
  try { await fn(worldIn(store)); } finally { store.close(); }
}
