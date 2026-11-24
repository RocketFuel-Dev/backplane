import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SiteOutputView } from '../../shared/outputView';
import { renderStagingRunbook, type StagingRunbookOptions } from '../src/outputs/renderStagingRunbook';
import { renderStagingRunbookPdf } from '../src/outputs/renderStagingRunbookPdf';

const generatedAt = '2026-10-12T09:00:00.000Z';

function fixture(): SiteOutputView {
  const panel = { kind: 'panelPort' as const, panel: { id: 'panel-a', name: 'Panel <A>' }, port: { id: 'panel-a-1', label: 'A-01' } };
  const terminal = { kind: 'devicePort' as const, device: { id: 'switch-a', name: 'Switch & Core' }, port: { id: 'switch-a-1', label: 'Port 1' } };
  return {
    version: 5,
    source: { siteId: 'site-a' },
    organization: { legalName: 'Example Networks', shortName: 'EX', address: null, primaryContact: null, signatory: null },
    site: { name: 'Site <One>', code: 'AAA-A1', displayName: 'Site <One>', location: 'Lab & One', rackLocation: 'Rack 7', rackDimensions: null, deployedDate: '2026-11-01', status: 'planned' },
    facility: { provider: 'Facility Co', facilityId: null, address: '1 Example Way', cage: null, cabinet: null, demarcPanel: null },
    power: { circuitType: 'redundant', circuitSpecification: '230V 16A', pduModel: null, outletType: null, pduRackPosition: null },
    device: { deviceId: 'switch-a', hostname: 'switch-a', manufacturer: 'Arista', model: '7280CR3A-32S', serial: 'SERIAL-1', hardwareProfile: 'arista-7280cr3a-32s-physical@1', position: 'U37', installed: false, osVersion: '4.33.1F', osImageUrl: 'https://images.invalid/EOS.swi', unsupportedTransceiver: null },
    panels: [{ panelId: 'panel-a', name: 'Panel <A>', portLabels: ['A-01'] }],
    connections: [{
      id: 'path-a', panel, terminal, state: 'planned', circuitId: 'circuit-a', connectionType: 'dia', description: 'Primary DIA', switchInterface: 'Ethernet 1/1',
      segments: [{ patchId: 'patch-a', state: 'planned', inProgress: false, legacyStatus: null, a: panel, b: terminal, connectorType: 'LC', cableType: 'SMF', mediaType: 'single-mode', latency: null, assignedItems: [] }],
      ip: { address: '192.0.2.2/31', remoteAddress: null, gateway: '192.0.2.3', provider: 'Transit Co', providerCircuitId: 'DIA-1', circuitName: null, accessControl: null, dnsServers: [], extraPrefixes: [] },
    }],
    connectionDiagnostics: [],
    circuits: [{ circuitId: 'circuit-a', code: null, type: 'dia', name: 'DIA', legacyType: null, reference: 'DIA-1', provider: 'Transit Co', providerReference: null, bandwidth: '10G', status: 'planned', installedDate: null, ourRole: 'a_side', partner: { company: null, contact: null }, endpoints: [] }],
    management: { type: 'inband', routerIp: '192.0.2.1', oob: null },
    settings: { accounts: [], allowlist: null, snmp: null, syslog: null },
    inventory: [{ kind: 'asset', type: 'transceiver', model: 'QSFP-100G-LR4', serial: 'OPTIC-1', quantity: 1, inUse: 0, condition: 'new' }],
  };
}

const render = (scope: StagingRunbookOptions['scope']) => renderStagingRunbook(fixture(), { scope, generatedAt });

test('PDF uses the same rendered HTML and preserves section metadata', async () => {
  let received = '';
  const browserProvider = async () => ({
    newContext: async () => ({
      newPage: async () => ({
        route: async () => undefined,
        setDefaultTimeout: () => undefined,
        setContent: async (html: string) => { received = html; },
        pdf: async () => Buffer.from('%PDF-staging'),
        close: async () => undefined,
      }),
      close: async () => undefined,
    }),
    close: async () => undefined,
  });
  const rendered = render('staging-minimal');
  const pdf = await renderStagingRunbookPdf(fixture(), { scope: 'staging-minimal', generatedAt, rendered, browserProvider: browserProvider as any });
  assert.equal(received, rendered.html);
  assert.equal(pdf.buffer.toString(), '%PDF-staging');
  assert.deepEqual(pdf.sections, rendered.sections);
  assert.match(pdf.fileName, /staging-minimal-2026-10-12\.pdf$/);
});
