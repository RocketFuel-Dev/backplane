// The installation runbook as the old generator wrote it, ported to read the site output view.
//
// Source: the legacy generator's installation-runbook-partial.md template and the sections it includes, with the
// old CLI's scope presets (runbook-cli.py SCOPE_PRESETS) and the options of the old Runbooks dialog: every scope,
// and installation-custom with any of its sections. The old app always generated through a scope, so even
// installation-full gets the scope statement and the partial sign-off. Same sections, order, wording and
// checklists, rendered to the HTML the old Markdown produced, with the old stylesheet.
//
// Differences from the old output, on purpose:
// - Secrets in the configuration appendix are placeholders (renderProductionConfig), never values.
// - Interfaces are listed in natural order (Ethernet 1/1, 2/1, …), as the config lists them; the old runbook kept the
//   order the patches were entered in, which the model doesn't keep.
// - The management VRF-loopback variant isn't modelled, so its branches are left out (no site uses it).
// - Lists nest as the templates were written; the old Markdown flattened some of them.
import type { Circuit, Connection, SecretRef, SiteOutputView } from '../../../shared/outputView';
import {
  type H, type Item, b, bold, box, date, byInterface, code, consoleSetup, deviceModel, esc, field, headings, hr, inventoryVerification,
  naturalOrder, p, page, powerRequirements, quote, runOn, safeFilePart, segmentValue, table, ul, val,
} from './runbookHtml';
import { renderRackDiagram } from './renderRackDiagram';
import { renderProductionConfig } from './renderProductionConfig';

/** This app's own grouping of the sections, used by its Documents panel's custom runbook. */
export type InstallationLayer = 'rack' | 'patching' | 'configuration' | 'verification';

export interface InstallationIssue {
  category: 'missing-data' | 'path-diagnostic' | 'missing-value' | 'secret-placeholder' | 'missing-secret';
  field: string;
  message: string;
}

export class InstallationRunbookError extends Error {
  constructor(
    public readonly code: 'INVALID_SCOPE' | 'INVALID_SELECTION' | 'INVALID_VIEW' | 'CONNECTION_NOT_FOUND' | 'UNSUPPORTED_CONFIGURATION',
    message: string,
  ) {
    super(message);
    this.name = 'InstallationRunbookError';
  }
}

/** The old Runbooks dialog's installation scopes (backplane/backend/src/routes/runbooks.ts, GET /runbooks/scopes). */
export const INSTALLATION_SCOPES = ['installation-full', 'rack-and-stack', 'rack-and-dia', 'patching', 'configuration',
  'verification', 'physical-only', 'network-only', 'installation-custom'] as const;
export type InstallationScope = typeof INSTALLATION_SCOPES[number];
export const isInstallationScope = (value: unknown): value is InstallationScope =>
  typeof value === 'string' && (INSTALLATION_SCOPES as readonly string[]).includes(value);

/** The old dialog's installation sections, in its order (GET /runbooks/sections). */
export const INSTALLATION_SECTIONS = ['rack-diagram', 'physical-installation', 'power-installation', 'environmental-checks',
  'patch-matrix-full', 'patch-matrix-partial', 'installation-console-setup', 'network-config-overview', 'configuration-deployment',
  'connectivity-testing', 'management-access', 'verification-commands', 'appendix-config', 'inventory-verification'] as const;
export type InstallationSection = typeof INSTALLATION_SECTIONS[number];
const isSection = (value: unknown): value is InstallationSection =>
  typeof value === 'string' && (INSTALLATION_SECTIONS as readonly string[]).includes(value);
/** Sections the old dialog asks connections for. */
export const SECTIONS_NEEDING_CONNECTIONS: readonly InstallationSection[] = ['patch-matrix-partial', 'connectivity-testing'];

/** The old CLI's presets: the scope's description and sections. */
const SCOPES: Readonly<Record<InstallationScope, { description: string; sections: readonly InstallationSection[] }>> = {
  'installation-full': {
    description: 'Complete installation from rack to production',
    sections: ['rack-diagram', 'physical-installation', 'power-installation', 'environmental-checks', 'patch-matrix-full',
      'installation-console-setup', 'network-config-overview', 'configuration-deployment', 'connectivity-testing',
      'verification-commands', 'management-access', 'appendix-config'],
  },
  'rack-and-stack': {
    description: 'Physical device installation only (no network configuration)',
    sections: ['rack-diagram', 'physical-installation', 'power-installation', 'environmental-checks'],
  },
  'rack-and-dia': {
    description: 'Physical installation plus DIA connection for remote configuration',
    sections: ['rack-diagram', 'physical-installation', 'power-installation', 'environmental-checks', 'patch-matrix-partial',
      'connectivity-testing', 'management-access', 'appendix-config'],
  },
  patching: {
    description: 'Fiber connection installation on existing device',
    sections: ['patch-matrix-partial', 'connectivity-testing', 'verification-commands'],
  },
  configuration: {
    description: 'Network configuration deployment on installed device',
    sections: ['network-config-overview', 'configuration-deployment', 'connectivity-testing', 'verification-commands',
      'management-access', 'appendix-config'],
  },
  verification: {
    description: 'Post-deployment verification and testing',
    sections: ['verification-commands', 'management-access'],
  },
  'physical-only': {
    description: 'All physical installation tasks',
    sections: ['rack-diagram', 'physical-installation', 'power-installation', 'patch-matrix-full', 'environmental-checks'],
  },
  'network-only': {
    description: 'All network configuration tasks',
    sections: ['network-config-overview', 'patch-matrix-full', 'configuration-deployment', 'connectivity-testing',
      'verification-commands', 'management-access', 'appendix-config'],
  },
  'installation-custom': { description: 'Custom section selection', sections: [] },
};
const SCOPES_NEEDING_CONNECTIONS: readonly InstallationScope[] = ['patching', 'rack-and-dia'];

/** This app's own installation-custom picks layers; each stands for the old sections that do that work. */
const LAYER_SECTIONS: Readonly<Record<InstallationLayer, readonly InstallationSection[]>> = {
  rack: ['rack-diagram', 'physical-installation', 'power-installation', 'environmental-checks'],
  patching: ['patch-matrix-partial'],
  configuration: ['installation-console-setup', 'network-config-overview', 'configuration-deployment', 'appendix-config'],
  verification: ['connectivity-testing', 'verification-commands', 'management-access'],
};
const LAYER_ORDER: readonly InstallationLayer[] = ['rack', 'patching', 'configuration', 'verification'];

export interface InstallationRunbookOptions {
  scope: InstallationScope;
  generatedAt: string;
  /** installation-custom: the old dialog's section IDs. */
  sections?: readonly string[];
  /** installation-custom: this app's layers (its Documents panel), instead of sections. */
  layers?: readonly InstallationLayer[];
  /** The connections ticked in the dialog: they are the new work, the other installed ones context. */
  connectionIds?: readonly string[];
  /** Whether a secret is stored (it's then filled in on download, not reported as missing). */
  secretAvailable?: (ref: SecretRef) => boolean;
}

export interface InstallationRunbookResult {
  html: string;
  fileName: string;
  layers: InstallationLayer[];
  issues: InstallationIssue[];
  sections: InstallationSection[];
}

interface Context {
  view: SiteOutputView;
  scope: InstallationScope;
  description: string;
  sections: ReadonlySet<InstallationSection>;
  connections: Connection[];        // every connection, in interface order
  newConnections: Connection[];
  existingConnections: Connection[];
  config: string;                   // production config, secrets as placeholders
}

// ---------- Facts from the view ----------

const circuitOf = (view: SiteOutputView, connection: Connection): Circuit | undefined =>
  view.circuits.find(circuit => circuit.circuitId === connection.circuitId);
/** The circuit's provider ("other" included); an unknown one is "TBD", as the old fiber records wrote it. */
const provider = (circuit: Circuit) => circuit.provider ?? 'TBD';
const serviceType = (circuit: Circuit) => (circuit.legacyType ?? circuit.type).toUpperCase();
const port = (connection: Connection) => connection.panel.port.label;
const iface = (connection: Connection) => connection.switchInterface;
/** The converter a connection runs through, if any: the device the panel's segment ends at. */
const converterOf = (connection: Connection) => connection.segments.length > 1
  ? [connection.segments[0]!.a, connection.segments[0]!.b].find(end => end.kind === 'devicePort')?.device.name ?? null : null;
/** Where a connection ends, through its converter if it has one ("MC-1 → Ethernet 5/1"). */
const route = (connection: Connection) => { const via = converterOf(connection); return via ? `${via} → ${connection.switchInterface ?? ''}` : iface(connection); };
const upper = (connection: Connection) => (connection.connectionType ?? '').toUpperCase();
/** The old template's VLAN gateway: the prefix's network address plus one. */
function prefixGateway(prefix: string): { gateway: string; length: string } | null {
  const [network, length] = prefix.split('/');
  const octets = network?.split('.').map(Number);
  if (!octets || octets.length !== 4 || octets.some(octet => !Number.isInteger(octet))) return null;
  return { gateway: [...octets.slice(0, 3), octets[3]! + 1].join('.'), length: length ?? '' };
}
const accountNames = (view: SiteOutputView) => {
  const names = view.settings.accounts.map(account => account.username);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]}`;
};
const allowlist = (view: SiteOutputView) => view.settings.allowlist ?? [];

// ---------- Sections (one per old template file) ----------

const NOT_COVERED: Partial<Record<InstallationScope, { out: string[]; after?: string; prerequisites?: string[] }>> = {
  patching: { out: ['Physical device installation (already completed)', 'Full network configuration (already deployed)', 'Other connections not listed in this document'] },
  'rack-and-stack': { out: ['Network configuration deployment (will follow in separate runbook)', 'Fiber connection patching (will follow in separate runbook)'] },
  'rack-and-dia': {
    out: ['Full network configuration (will be deployed remotely via SSH)', 'Additional fiber connections (will be installed separately if planned)', 'Production traffic cutover (will be coordinated separately)'],
    after: `${b('Note:')} This runbook prepares the device for remote configuration deployment. After completion, network engineering will deploy full configuration via SSH.`,
  },
  configuration: {
    out: ['Physical device installation (already completed)', 'Power circuit installation (already completed)', 'Fiber connection patching (already completed)'],
    prerequisites: ['Device physically installed in rack', 'Power circuits connected and operational', 'All fiber connections patched and tested', 'Console or remote access available'],
  },
  verification: {
    out: ['Physical installation procedures', 'Configuration deployment (already completed)', 'Fiber connection installation'],
    prerequisites: ['Device fully configured and operational', 'All interfaces configured and enabled', 'Management access functional'],
  },
};

function overview(ctx: Context, h: H): string {
  const { view } = ctx;
  const out = [h(1, `Installation Runbook: ${esc(view.site.name)}`), h(2, 'Overview'), h(3, '⚠️ SCOPE OF WORK'),
    p(`${b('This runbook covers:')} ${esc(ctx.description)}`)];
  const notCovered = NOT_COVERED[ctx.scope];
  if (notCovered) {
    out.push(runOn(b('This runbook does NOT cover:'), notCovered.out));
    if (notCovered.after) out.push(p(notCovered.after));
    if (notCovered.prerequisites) out.push(runOn(b('Prerequisites:'), notCovered.prerequisites));
  }
  // The organisation's runbook contact (Settings: Organization); without one the line is left out.
  const contact = view.organization.runbookContact;
  if (contact) out.push(p(`${b('Questions or issues? Contact Network Engineering:')} ${esc(contact)}`));
  out.push(hr,
    p(b('Device Information:')),
    ul([`${b('Hostname:')} ${val(view.device?.hostname)}`, `${b('Serial Number:')} ${val(view.device?.serial)}`,
      `${b('Model:')} ${val(deviceModel(view))}`, `${b('OS Version:')} ${val(view.device?.osVersion)}`,
      `${b('Rack Location:')} ${val(view.site.rackLocation)}`, `${b('Power Requirements:')} ${esc(powerRequirements(view))}`]),
    runOn(b('Installation Details:'), [`${b('Installation Date:')} ${date(view.site.deployedDate)}`, `${b('Status:')} ${val(view.site.status)}`,
      `${b('Template:')} ${val(view.site.template)}`]),
    hr);
  return out.join('');
}

function rackDiagram(ctx: Context, h: H): string {
  return h(2, 'Rack Installation Diagram') + p('The following diagram shows the planned rack installation layout:') +
    p(`<img alt="Rack Installation Diagram" src="${renderRackDiagram(ctx.view)}" />`);
}

function physicalInstallation(ctx: Context, h: H): string {
  const { view } = ctx;
  return h(2, 'Physical Installation Checklist') + h(3, 'Site Preparation and Delivery') +
    ul([{ html: `[ ] ${b('Equipment Arrival')}`, items: ['Device received at site: [ ] Yes [ ] No',
      `Serial number verified: ${val(view.device?.serial)} [ ] Match [ ] No Match`,
      'Shipping damage inspection: [ ] No Damage [ ] Damage Noted', 'All accessories present: [ ] Yes [ ] No'] }]) +
    h(3, 'Rack Installation') +
    quote(`${b('Note')}: The equipment package includes both default and extended deep chassis mounting kits.<br />` +
      `${b('Rack Mounting Guide')}: <a href="https://www.arista.com/en/qsg-7280r3-series/7280r3-series-rack-mounting-the-switch">Arista 7280R3 Series Rack Mounting Guide</a>`) +
    ul([{ html: `[ ] ${b('Physical Mounting')}`, items: [
      `Rack location confirmed: ${val(view.site.rackLocation)} [ ] Correct [ ] Incorrect`,
      `Rack space availability: ${val(view.site.rackDimensions?.height)} [ ] Available [ ] Issue`,
      'Device mounted securely: [ ] Yes [ ] No', 'Cable management installed: [ ] Yes [ ] No',
      `Proper rack depth: ${val(view.site.rackDimensions?.depth)} [ ] Fits [ ] Issue`] }]) + otherEquipment(view);
}

/** The site's other devices (a media converter, another switch, a server), each to place and check. The legacy runbook had none. */
function otherEquipment(view: SiteOutputView): string {
  const others = (view.devices ?? []).filter(d => d.deviceId !== view.device?.deviceId);
  if (!others.length) return '';
  return ul([{ html: `[ ] ${b('Other Equipment')}`, items: others.map(d =>
    `${esc(d.name)} (${esc([d.manufacturer, d.model].filter(Boolean).join(' ') || d.kind)})${d.serial ? `, serial ${esc(d.serial)}` : ''}: ` +
    `${d.position ? `rack unit ${esc(d.position.replace(/^U/i, ''))}` : 'not rack-mounted'} [ ] Placed [ ] Powered [ ] Issue`) }]);
}

function powerInstallation(ctx: Context, h: H): string {
  return h(3, 'Power Connection and Testing') +
    ul([{ html: `[ ] ${b('Power Circuit Installation')}`, items: [`Required circuits: ${esc(powerRequirements(ctx.view))}`,
      'Circuit A connected: [ ] Yes [ ] No', 'Circuit B connected: [ ] Yes [ ] No', 'Power supply A operational: [ ] Yes [ ] No',
      'Power supply B operational: [ ] Yes [ ] No', 'Device powers on successfully: [ ] Yes [ ] No'] }]);
}

function environmentalChecks(_ctx: Context, h: H): string {
  return h(3, 'Environmental Checks') +
    ul([{ html: `[ ] ${b('Temperature and Airflow')}`, items: [`Initial temperature reading: ${field}°C`,
      'Temperature acceptable: [ ] Yes [ ] No (Normal: &lt;40°C)', 'Airflow unobstructed: [ ] Yes [ ] No',
      'Fan operation verified: [ ] All Operational [ ] Issues'] }]) + hr;
}

const MATRIX_HEAD = ['Patch Panel Port', 'Switch Interface', 'Circuit ID', 'Provider', 'Service Type', 'Connector Type', 'Cable Type', 'Status'];

/** One patch-matrix row: the circuit's facts, a DZX cross-connect, or (partial matrix only) the IP config's. */
function matrixRow(view: SiteOutputView, connection: Connection, partial: boolean): string[] | null {
  const circuit = circuitOf(view, connection);
  const ends = [b(val(port(connection))), b(val(route(connection)))];
  const physical = [val(segmentValue(connection, 'connectorType')), val(segmentValue(connection, 'cableType')), '[ ] Connected'];
  if (circuit) return [...ends, val(circuit.reference ?? (partial ? 'N/A' : '')), esc(provider(circuit)), esc(serviceType(circuit)), ...physical];
  if (connection.connectionType === 'dzx') return [...ends, 'DZX Cross-Connect', 'DoubleZero Exchange', 'DZX', ...physical];
  if (!partial) return null;
  if (connection.ip) return [...ends, esc(connection.ip.providerCircuitId || 'N/A'), esc(connection.ip.provider || 'N/A'), esc(upper(connection)), ...physical];
  return [...ends, 'N/A', 'N/A', esc(upper(connection)), ...physical];
}

function connectionChecklist(view: SiteOutputView, connection: Connection, h: H, partial: boolean): string {
  const circuit = circuitOf(view, connection);
  const physical = `${b('Connector Type:')} ${val(segmentValue(connection, 'connectorType'))}<br />${b('Cable Type:')} ${val(segmentValue(connection, 'cableType'))}`;
  let details = '';
  if (circuit) {
    details = p(`${b('Circuit:')} ${val(circuit.reference ?? (partial ? 'N/A' : ''))} (${esc(provider(circuit))})<br />` +
      `${b('Service:')} ${esc(serviceType(circuit))} - ${val(circuit.bandwidth)}<br />${physical}`);
  } else if (connection.connectionType === 'dzx') {
    details = p(`${b('DZX Cross-Connect:')} ${val(connection.description)}<br />${b('Service:')} DZX Exchange Connection<br />${physical}`);
  } else if (partial && connection.ip) {
    details = p(`${b('Circuit:')} ${esc(connection.ip.providerCircuitId || 'N/A')} (${esc(connection.ip.provider || 'N/A')})<br />` +
      `${b('Service:')} ${esc(upper(connection))}<br />${physical}`);
  }
  const via = converterOf(connection);
  // Through a converter, the panel side's own cabling.
  const panelSide = via ? connection.segments[0]! : null;
  const panelCabling = panelSide && (panelSide.connectorType || panelSide.cableType)
    ? p(`${b(`Panel to ${esc(via!)}:`)} ${val(panelSide.connectorType)}, ${val(panelSide.cableType)}`) : '';
  return h(4, `[ ] ${val(port(connection))} → ${val(route(connection))}`) + details + panelCabling +
    ul(['[ ] Patch cable connected', ...(via ? [`[ ] Converter ${esc(via)} powered, both sides patched and linked`] : []),
      '[ ] Fiber light levels verified: [ ] Good [ ] Poor [ ] No Light',
      '[ ] Interface status: [ ] Up/Up [ ] Down [ ] Issue']) + hr;
}

/** A circuit's facts and, from the old fiber record, the endpoint check at this site. */
function circuitDetails(circuit: Circuit, h: H, partial: boolean): string {
  const end = circuit.localEnd;
  const items: Item[] = [`${b('Provider:')} ${esc(provider(circuit))}`, `${b('Bandwidth:')} ${val(circuit.bandwidth)}`,
    `${b('Status:')} ${val(circuit.status)}`, `${b('Installed Date:')} ${date(circuit.installedDate)}`];
  if (end) {
    items.push({ html: `[ ] ${b(`${val(end.location)} Endpoint Verification`)}`, items: [`Datacenter: ${val(end.datacenter)}`,
      `Patch panel port: ${bold(val(end.port))}`, `Cable type: ${esc(end.cableType || 'N/A')}`,
      'Fiber physically connected: [ ] Yes [ ] No', 'Light power levels acceptable: [ ] Good [ ] Poor [ ] No Light'] });
  }
  return h(4, `${esc((partial ? circuit.name || circuit.code : circuit.name) ?? '')} (${val(circuit.code)})`) + ul(items);
}

function patchMatrixFull(ctx: Context, h: H): string {
  const { view } = ctx;
  const rows = ctx.connections.map(connection => matrixRow(view, connection, false)).filter((row): row is string[] => row !== null);
  // In interface order, as the patches; circuits not patched here come last.
  const patchedAt = (circuit: Circuit) => ctx.connections.find(c => c.circuitId === circuit.circuitId)?.switchInterface ?? null;
  const circuits = [...view.circuits].sort((x, y) =>
    Number(patchedAt(x) === null) - Number(patchedAt(y) === null) || naturalOrder(patchedAt(x), patchedAt(y)));
  return h(3, 'Patch Matrix and Cable Connections') + h(4, 'Physical Connection Matrix') +
    p(`${b('Critical:')} Use this table to connect patch panel ports to switch interfaces correctly.`) +
    table(MATRIX_HEAD, rows) + h(4, 'Installation Checklist - Physical Connections') +
    ctx.connections.map(connection => connectionChecklist(view, connection, h, false)).join('') +
    h(3, 'Additional Fiber Connection Details') + circuits.map(circuit => circuitDetails(circuit, h, false)).join('') + hr;
}

function patchMatrixPartial(ctx: Context, h: H): string {
  const { view } = ctx;
  let out = h(3, 'Patch Matrix and Cable Connections');
  if (ctx.existingConnections.length) {
    const rows = ctx.existingConnections.map(connection => {
      const circuit = circuitOf(view, connection);
      const [who, type] = circuit ? [esc(provider(circuit)), esc(serviceType(circuit))]
        : connection.connectionType === 'dzx' ? ['DoubleZero Exchange', 'DZX']
          : [esc(connection.ip?.provider || 'N/A'), esc(upper(connection))];
      return [val(port(connection)), val(iface(connection)), who, type, '✅ Already Installed'];
    });
    out += h(4, 'Existing Connections (Context Only)') +
      p(b('These connections are already installed. This runbook covers NEW connections only.')) +
      table(['Patch Panel Port', 'Switch Interface', 'Provider', 'Service Type', 'Status'], rows) + hr;
  }
  out += h(4, 'New Connections to Install') + p(b('This runbook covers installation of the following connections:')) +
    table(MATRIX_HEAD, ctx.newConnections.map(connection => matrixRow(view, connection, true)!)) +
    h(4, 'Installation Checklist - New Connections Only') +
    ctx.newConnections.map(connection => connectionChecklist(view, connection, h, true)).join('') +
    h(3, 'Fiber Connection Details - New Connections') +
    ctx.newConnections.map(connection => circuitOf(view, connection)).filter((circuit): circuit is Circuit => !!circuit)
      .map(circuit => circuitDetails(circuit, h, true)).join('');
  return out + hr;
}

const isWave = (connection: Connection) => connection.connectionType === 'wave';
const firstDia = (ctx: Context) => ctx.connections.find(connection => connection.connectionType === 'dia');
/** The old management type names, which the view's types stand for. */
const legacyManagementType = (view: SiteOutputView) => ({ inband: 'inband_single_ip', oob: 'oob_dedicated', unknown: '' }[view.management.type]);

function networkConfigOverview(ctx: Context, h: H): string {
  const { view } = ctx;
  const dia = firstDia(ctx);
  let out = h(2, 'Network Configuration Deployment') + h(3, 'Network Information Summary');
  if (dia) {
    if (view.management.type === 'inband') {
      out += h(4, 'Single-IP In-band Management') + ul([`${b('Public IP (data+mgmt):')} ${val(dia.ip?.address)}`]);
    }
    out += h(4, `DIA Configuration (${val(dia.ip?.provider)})`) +
      ul([`${b('Circuit ID:')} ${val(dia.ip?.providerCircuitId)}`, `${b('Interface:')} ${val(iface(dia))}`,
        `${b('IP Address:')} ${val(dia.ip?.address)}`, `${b('Gateway:')} ${val(dia.ip?.gateway)}`]);
  } else {
    out += h(4, 'Network Configuration') +
      ul([`${b('Management IP:')} ${val(view.management.routerIp)}`, `${b('Management Type:')} ${esc(legacyManagementType(view))}`]);
  }
  const waves = ctx.connections.filter(isWave);
  if (waves.length) {
    out += h(4, 'Wave/Backbone Configuration') + ul(waves.map(wave => {
      const circuit = circuitOf(view, wave);
      return wave.ip
        ? { html: b(val(wave.ip.circuitName)), items: [`${b('Interface:')} ${val(iface(wave))}`, `${b('Local IP:')} ${val(wave.ip.address)}`,
          `${b('Remote IP:')} ${val(wave.ip.remoteAddress)}`, `${b('Circuit:')} ${val(circuit?.code)}`] }
        : { html: b(`${esc(upper(wave))} - ${val(iface(wave))}`), items: [`${b('Interface:')} ${val(iface(wave))}`,
          `${b('Circuit:')} ${esc(circuit?.code || 'Not specified')}`, `${b('Status:')} ${esc(wave.segments[0]?.legacyStatus ?? wave.state)}`] };
    }));
  }
  return out;
}

function configurationDeployment(ctx: Context, h: H): string {
  const { view } = ctx;
  const hostname = view.device?.hostname ?? '';
  const interfaces = ctx.connections.flatMap(connection =>
    connection.connectionType === 'dia' ? [`${val(iface(connection))} (DIA): [ ] Up/Up [ ] Down [ ] Issue`]
      : isWave(connection) ? [`${val(iface(connection))} (${esc(connection.ip ? connection.ip.circuitName ?? '' : upper(connection))}): [ ] Up/Up [ ] Down [ ] Issue`] : []);
  return h(3, 'Configuration Verification and Deployment') +
    quote(`${b('Important:')} This device should arrive pre-configured from staging. Verify configuration first before making changes.`) +
    h(4, 'Step 1: Initial Console Connection and Login') +
    ul([{ html: `[ ] ${b('Console Connection')}`, items: ['Console connection established: [ ] Yes [ ] No',
      'Login successful with pre-configured accounts: [ ] Yes [ ] No'] }]) +
    p(b('Connect and Login:')) +
    code(['# Connect via console', '# Try logging in with staging-configured accounts:', `# Username: ${accountNames(view)}`,
      '# Use the password provided by the staging team', '', '# Enter privileged EXEC mode  ', 'enable']) +
    h(4, 'Step 2: Verify Pre-Configured State') +
    ul([{ html: `[ ] ${b('Configuration Verification')}`, items: [`Device hostname correct: [ ] ${esc(hostname)} [ ] Different`,
      'User accounts present: [ ] Yes [ ] No', 'Network interfaces configured: [ ] Yes [ ] No', 'IP addresses assigned: [ ] Yes [ ] No'] }]) +
    p(b('Configuration Check Commands:')) +
    code(['# Verify device hostname', 'show hostname', `# Expected: ${hostname}`, '', '# Check user accounts',
      'show running-config | section username', `# Expected: ${view.settings.accounts.map(account => account.username).join(', ')} accounts`, '',
      '# Verify interface configuration', 'show ip interface brief', '# Expected: Interfaces with correct IP addresses', '',
      '# Check running vs startup config', 'show running-config diff', '# Expected: No differences (config saved)']) +
    h(4, 'Step 3: Configuration Status Assessment') +
    ul([{ html: `[ ] ${b('Configuration Status')}`, items: [
      `[ ] ${b('OPTION A: Pre-configuration Present and Correct')} → Skip to connectivity testing`,
      `[ ] ${b('OPTION B: Configuration Missing or Incorrect')} → Apply production configuration below`] }]) +
    h(4, 'Step 4A: If Configuration Already Correct') +
    code(['# If configuration is already present and correct, proceed to interface verification', 'show interfaces status', 'show system environment all']) +
    h(4, 'Step 4B: If Configuration Needs to be Applied') +
    quote(b('Only perform this step if the device configuration is missing or incorrect')) +
    ul([{ html: `[ ] ${b('Apply Production Configuration')}`, items: ['Configuration mode entered: [ ] Yes [ ] No',
      'Production configuration applied: [ ] Yes [ ] No', 'Configuration saved: [ ] Yes [ ] No'] }]) +
    code(['# Enter configuration mode', 'configure terminal', '', '# Apply production configuration (see Appendix A for complete config)',
      '# Paste complete configuration from Appendix A', '', '# Exit configuration mode', 'exit', '', '# Save configuration',
      'copy running-config startup-config', '', '# Verify save successful', 'show startup-config | begin hostname']) +
    ul([{ html: `[ ] ${b('Interface Verification')}`, items: interfaces }]) +
    h(3, 'Configuration Verification Commands') + ul([`[ ] ${b('Pre-Configuration Verification')}`]) +
    code(['# Show current configuration before changes', 'show running-config', '', '# Show interface status', 'show interfaces status',
      '', '# Show IP interface brief', 'show ip interface brief']);
}

function connectivityTesting(ctx: Context, h: H): string {
  const items = ctx.connections.flatMap((connection): string[] => {
    if (connection.connectionType === 'dia') {
      if (!connection.ip) return ['[ ] Physical connection verified (no IP configuration yet)'];
      return [`Ping DIA gateway (${val(connection.ip.gateway)}): [ ] Success [ ] Fail`,
        ...connection.ip.dnsServers.map(dns => `Ping DNS server (${esc(dns.ip)}): [ ] Success [ ] Fail`),
        ...connection.ip.extraPrefixes.flatMap(prefix => {
          const gateway = prefixGateway(prefix.prefix);
          return gateway ? [`Ping VLAN${esc(prefix.vlan ?? '')} gateway (${esc(gateway.gateway)}): [ ] Success [ ] Fail`] : [];
        })];
    }
    if (isWave(connection)) {
      return connection.ip ? [`Ping wave neighbor (${val(connection.ip.remoteAddress)}): [ ] Success [ ] Fail`]
        : ['[ ] Physical connection verified (no IP configuration yet)'];
    }
    return [];
  });
  return h(3, 'Basic Connectivity Testing') + ul([{ html: `[ ] ${b('Network Connectivity')}`, items }]);
}

function managementAccess(ctx: Context, h: H): string {
  const { view } = ctx;
  return h(3, 'Management Access Verification') +
    quote(`${b('Note:')} SSH access should already be configured from staging. Network engineering should verify remote SSH access from the authorized management IPs.`) +
    p(`${b('Management Target IP:')} <code>${val(view.management.routerIp)}</code>`) +
    p(b('Authorized Management IPs:')) +
    ul(allowlist(view).map(entry => `${b(esc(entry.ip))} - ${val(entry.description)}`)) +
    p(b('User Accounts Configured:')) +
    ul(view.settings.accounts.map(account => `${b(esc(account.username))} (${val(account.role)}) - Privilege Level ${val(account.privilegeLevel)}`)) +
    ul([{ html: `[ ] ${b('Remote SSH Access Verification (Network Engineering)')}`, items: [
      'SSH access tested from any/all authorized management IPs: [ ] Yes [ ] No', 'All user accounts accessible and operational: [ ] Yes [ ] No',
      'User privilege levels verified as expected: [ ] Yes [ ] No', 'Management access fully functional: [ ] Yes [ ] No'] },
    `[ ] ${b('Configuration Status Verification')}`]) +
    code(['# Verify configuration was applied correctly', 'show running-config', '',
      '# Confirm startup configuration matches running configuration', 'show startup-config', '',
      '# Check configuration differences (should show no differences after save)', 'show running-config diff']) + hr;
}

function verificationCommands(ctx: Context, h: H): string {
  const { view } = ctx;
  const withIp = ctx.connections.filter(connection => connection.ip);
  const dias = ctx.connections.filter(connection => connection.connectionType === 'dia' && connection.ip);
  const prefixes = dias.flatMap(dia => dia.ip!.extraPrefixes);
  const target = view.management.routerIp ?? '';
  const interfaceLines = [...withIp.flatMap(connection => [`show interfaces ${iface(connection) ?? ''}`,
    `! Expected: Interface up, correct IP address ${connection.ip!.address ?? ''}`, '']),
  '# Verify SVI interfaces (extra IP blocks)',
  ...prefixes.flatMap(prefix => {
    const gateway = prefixGateway(prefix.prefix);
    return gateway ? [`show interfaces Vlan${prefix.vlan ?? ''}`, `! Expected: Interface up, IP address ${gateway.gateway}/${gateway.length}`, '',
      `show vlan ${prefix.vlan ?? ''}`, `! Expected: VLAN active with name "${prefix.description ?? ''}"`, ''] : [];
  })];
  // Pings: each DIA's gateway, DNS servers and VLAN gateways. (The old template pinged "backbone" neighbours, a type no
  // connection has, so wave neighbours aren't pinged here either.)
  const pings = dias.flatMap(dia => [
    `ping ${dia.ip!.gateway ?? ''}`, '! Expected: 100% success rate', '',
    ...dia.ip!.dnsServers.flatMap(dns => [`ping ${dns.ip}`, `! Expected: 100% success rate (${dns.hostname ?? ''})`, '']),
    ...dia.ip!.extraPrefixes.flatMap(prefix => {
      const gateway = prefixGateway(prefix.prefix);
      return gateway ? [`ping ${gateway.gateway}`, `! Expected: 100% success rate (VLAN${prefix.vlan ?? ''} gateway for ${prefix.prefix})`, ''] : [];
    })]);
  const sshTests = allowlist(view).flatMap(entry => [`# From ${entry.ip} (${entry.description ?? ''}):`,
    ...view.settings.accounts.flatMap(account => [`# ssh ${account.username}@${target}`,
      `# Expected: Successful SSH connection with ${account.role ?? ''} privileges`])]);
  return h(2, 'Validation Commands and Expected Results') +
    h(3, 'System Status Verification') +
    code(['# Check overall system status', 'show version', `! Expected: Correct EOS version (${view.device?.osVersion ?? ''})`, '',
      '# Verify hostname', 'show hostname', `! Expected: ${view.device?.hostname ?? ''}`, '',
      '# Check system uptime and health', 'show system environment all', '! Expected: All power supplies, fans, and temperatures normal']) +
    h(3, 'Interface Status Verification') +
    code(['# Check physical interface status', 'show interfaces status', '! Expected: All configured interfaces in "connected" state', '',
      '# Verify IP interface configuration', 'show ip interface brief', '! Expected: All IP interfaces showing correct IPs and "up/up" status', '',
      '# Detailed interface verification', ...interfaceLines]) +
    h(3, 'Connectivity Testing') + code(pings) +
    h(3, 'Access Control List Verification') +
    code(['# Verify ACL configuration', 'show ip access-lists DIA-INBOUND', '! Expected: ACL configured with management IP permits and SSH deny rule', '',
      '# Check ACL application to interfaces',
      ...dias.filter(dia => dia.ip!.accessControl).flatMap(dia => [`show ip access-lists interface ${iface(dia) ?? ''}`, '! Expected: DIA-INBOUND ACL applied inbound'])]) +
    h(3, 'Routing Table Verification') +
    code(['show ip route', '! Expected: Default route and any static routes present', '', '# Verify specific routes',
      ...dias.filter(dia => dia.ip!.gateway).flatMap(dia => ['show ip route 0.0.0.0/0', `! Expected: Default route via ${dia.ip!.gateway}`, '']),
      '# Verify extra prefix connected routes (should appear automatically)',
      ...prefixes.flatMap(prefix => [`show ip route ${prefix.prefix}`, `! Expected: Connected route via Vlan${prefix.vlan ?? ''}`])]) +
    h(3, 'SSH Service Verification') +
    code(['# Verify SSH server is enabled', 'show management ssh', '! Expected: SSH server enabled and running', '',
      '# Check SSH configuration', 'show running-config | section ssh', '! Expected: SSH server version 2', '',
      '# Verify user account configuration', 'show running-config | section username', '! Expected: All user accounts configured with correct privilege levels', '',
      '# Verify AAA configuration', 'show running-config | section aaa', '! Expected: Local authentication and authorization configured', '',
      '# Verify SSH connectivity from management IPs (test from remote)', ...sshTests]) +
    h(3, 'Final Configuration Verification') +
    code(['# Show complete running configuration for review', 'show running-config', '', '# Verify configuration matches expected template',
      '# Compare against the production configuration in this document', '', '# Check for any uncommitted changes', 'show running-config diff',
      '! Expected: No output (no uncommitted changes)', '', '# Confirm startup configuration is saved', 'show startup-config | begin hostname',
      '! Expected: Configuration matches running config']) + hr;
}

const CHECKLIST: Partial<Record<InstallationScope, string[]>> = {
  patching: ['All new fiber connections installed successfully', 'Light levels verified for new connections',
    'Interface status confirmed for new connections', 'Basic connectivity tested', 'No impact to existing services'],
  'rack-and-stack': ['Device physically mounted securely', 'Power circuits connected and tested', 'Environmental checks completed',
    'Ready for network configuration phase'],
  'rack-and-dia': ['Device physically mounted securely', 'Power circuits connected and tested', 'DIA connection installed and tested',
    'Light levels verified for DIA connection', 'Gateway connectivity confirmed (ping test)', 'Device ready for remote configuration via SSH'],
  configuration: ['Configuration deployed successfully', 'All interfaces operational', 'Connectivity testing completed',
    'Management access verified', 'Configuration saved to startup-config'],
  verification: ['All verification commands executed', 'All tests passed successfully', 'Management access confirmed', 'Documentation updated'],
  'physical-only': ['All physical installation completed', 'Power circuits connected and operational', 'All fiber connections patched',
    'Environmental checks passed', 'Ready for network configuration'],
  'network-only': ['Network configuration deployed', 'All connections configured and tested', 'Connectivity tests passed',
    'Management access verified', 'Ready for production'],
};
const NEXT_STEPS: Partial<Record<InstallationScope, string>> = {
  'rack-and-dia': 'Network engineering will deploy full configuration remotely via SSH.',
  'rack-and-stack': 'Network configuration will be deployed in a separate runbook.',
  verification: 'Site is verified and ready for production traffic.',
};

/** The old _sign-off-partial.md, which the old app used for every scope it offered. */
function signOff(ctx: Context, h: H): string {
  const photos: Item | null = ctx.scope === 'patching'
    ? { html: `[ ] ${b('Documentation Photos (New Connections Only)')}`, items: ['New fiber connections installed: [ ] Taken', 'Patch panel ports: [ ] Taken'] }
    : ['rack-and-stack', 'rack-and-dia', 'physical-only'].includes(ctx.scope)
      ? { html: `[ ] ${b('Documentation Photos')}`, items: ['Device in rack: [ ] Taken', 'Power connections: [ ] Taken', 'Front panel: [ ] Taken', 'Cable management: [ ] Taken'] }
      : null;
  const next = NEXT_STEPS[ctx.scope];
  return h(2, 'Installation Sign-off') + h(3, 'Scope Completed') + p(`${b('This runbook covered:')} ${esc(ctx.description)}`) +
    ul((CHECKLIST[ctx.scope] ?? []).map(item => `[ ] ${item}`)) +
    h(3, 'Installation Photos') + (photos ? ul([photos]) : '') +
    h(3, 'Technician Sign-off') + p(`${b('Technician Name:')} ${field}`) + p(`${b('Date:')} ${field}`) +
    p(`${b('Signature:')} <span class="signature-line"></span>`) +
    p(b('Issues Encountered:')) + box(60) + p(b('Resolutions Applied:')) + box(60) + hr +
    p(`${b('Work Status:')} [ ] COMPLETE [ ] ISSUES - SEE NOTES`) +
    (next ? quote(`${b('Next Steps:')} ${next}`) : '');
}

function appendixConfig(ctx: Context, h: H): string {
  return hr + h(2, 'Appendix A: Production Configuration Template') +
    quote(b('Use this section only if device configuration is missing or incorrect during installation')) +
    h(3, 'Complete Production Configuration') + code(ctx.config.replace(/\n$/, '').split('\n')) +
    p(b('Configuration Application Instructions:')) +
    `<ol><li>Enter configuration mode: <code>configure terminal</code></li><li>Copy and paste the complete configuration above</li>` +
    `<li>Exit configuration mode: <code>exit</code></li><li>Save configuration: <code>copy running-config startup-config</code></li>` +
    `<li>Verify save: <code>show startup-config | begin hostname</code></li></ol>` + hr + p(b('END OF INSTALLATION RUNBOOK'));
}

// ---------- Assembly ----------

/** The old partial template's order; each section is included when the scope has it. */
const ORDER: readonly { section: InstallationSection; render: (ctx: Context, h: H) => string }[] = [
  { section: 'rack-diagram', render: rackDiagram },
  { section: 'physical-installation', render: physicalInstallation },
  { section: 'power-installation', render: powerInstallation },
  { section: 'environmental-checks', render: environmentalChecks },
  { section: 'patch-matrix-full', render: patchMatrixFull },
  { section: 'patch-matrix-partial', render: patchMatrixPartial },
  { section: 'installation-console-setup', render: (ctx, h) => consoleSetup(ctx.view, h) },
  { section: 'network-config-overview', render: networkConfigOverview },
  { section: 'configuration-deployment', render: configurationDeployment },
  { section: 'connectivity-testing', render: connectivityTesting },
  { section: 'management-access', render: managementAccess },
  { section: 'inventory-verification', render: (ctx, h) => inventoryVerification(ctx.view, h) },
  { section: 'verification-commands', render: verificationCommands },
];

/** The sections a request covers (a scope's preset, or the custom selection); throws on an invalid one. */
export function resolveInstallationSections(options: InstallationRunbookOptions): InstallationSection[] {
  if (!isInstallationScope(options.scope)) throw new InstallationRunbookError('INVALID_SCOPE', `Unsupported installation scope: ${String(options.scope)}`);
  if (options.scope !== 'installation-custom') {
    if (options.sections !== undefined || options.layers !== undefined) throw new InstallationRunbookError('INVALID_SELECTION', 'sections and layers are accepted only for installation-custom');
    return [...SCOPES[options.scope].sections];
  }
  if (options.sections !== undefined && options.layers !== undefined) throw new InstallationRunbookError('INVALID_SELECTION', 'Choose sections or layers, not both');
  const requested: readonly string[] = options.sections ?? (options.layers ?? []).flatMap(layer => {
    if (!LAYER_ORDER.includes(layer)) throw new InstallationRunbookError('INVALID_SELECTION', `Unknown installation layer: ${String(layer)}`);
    return LAYER_SECTIONS[layer];
  });
  if (!requested.length) throw new InstallationRunbookError('INVALID_SELECTION', 'Please select at least one section for the custom runbook.');
  if (options.sections && new Set(requested).size !== requested.length) throw new InstallationRunbookError('INVALID_SELECTION', 'Installation sections must be unique');
  for (const section of requested) if (!isSection(section)) throw new InstallationRunbookError('INVALID_SELECTION', `Unknown installation section: ${section}`);
  // In the old template's order, as rendered.
  return [...ORDER.map(entry => entry.section), 'appendix-config' as const].filter(section => requested.includes(section));
}

/**
 * New and existing connections as the old CLI split them: the ticked ones are new and the other installed ones are
 * context; without a selection, everything not installed is new. Patching, rack-and-dia and the partial patch matrix
 * need at least one.
 */
function splitConnections(scope: InstallationScope, sections: ReadonlySet<InstallationSection>, ids: readonly string[], connections: Connection[]):
  { newConnections: Connection[]; existingConnections: Connection[] } {
  // The old dialog also asks for connections with connectivity testing, which lists every connection either way.
  const needed = SCOPES_NEEDING_CONNECTIONS.includes(scope) || (scope === 'installation-custom' && sections.has('patch-matrix-partial'));
  if (needed && !ids.length) throw new InstallationRunbookError('INVALID_SELECTION', `The "${scope}" scope requires selecting at least one connection.`);
  if (new Set(ids).size !== ids.length) throw new InstallationRunbookError('INVALID_SELECTION', 'Connection IDs must be unique');
  for (const id of ids) if (!connections.some(connection => connection.id === id)) throw new InstallationRunbookError('CONNECTION_NOT_FOUND', `Selected connection was not found: ${id}`);
  if (!ids.length) return { newConnections: connections.filter(c => c.state !== 'installed'), existingConnections: connections.filter(c => c.state === 'installed') };
  const chosen = new Set(ids);
  return { newConnections: connections.filter(c => chosen.has(c.id)), existingConnections: connections.filter(c => c.state === 'installed' && !chosen.has(c.id)) };
}

/** This app's layers for the sections, for the generation record. */
export const layersOf = (sections: readonly InstallationSection[]) =>
  LAYER_ORDER.filter(layer => LAYER_SECTIONS[layer].some(section => sections.includes(section)));

/** Renders the installation runbook from the old templates, for any scope or sections the old dialog offered. */
export function renderInstallationRunbook(view: SiteOutputView, options: InstallationRunbookOptions): InstallationRunbookResult {
  if ((view as { version?: unknown }).version !== 5) throw new InstallationRunbookError('INVALID_VIEW', 'Site output view version must be 5');
  const resolved = resolveInstallationSections(options);
  const scope = options.scope;
  const sections = new Set(resolved);
  const connections = byInterface(view.connections);
  const split = splitConnections(scope, sections, options.connectionIds ?? [], connections);

  // Reported with the generation, not printed: the old runbooks had no warnings box.
  const issues: InstallationIssue[] = [];
  if (!view.site.location && !view.facility.address) issues.push({ category: 'missing-data', field: 'site.location', message: 'Site location is not recorded' });
  for (const [index, diagnostic] of view.connectionDiagnostics.entries()) {
    issues.push({ category: 'path-diagnostic', field: `connectionDiagnostics[${index}]`,
      message: `Incomplete physical path (${diagnostic.patchIds.join(', ') || 'no patch ID'}): ${diagnostic.reasons.join(', ')}` });
  }
  let config = '';
  if (sections.has('appendix-config')) {
    try {
      const rendered = renderProductionConfig(view, { generatedAt: options.generatedAt, secretAvailable: options.secretAvailable ?? (() => false) });
      issues.push(...rendered.issues.map(issue => ({ category: issue.category, field: issue.field, message: issue.message })));
      config = rendered.content;
    } catch (error) {
      throw new InstallationRunbookError('UNSUPPORTED_CONFIGURATION', error instanceof Error ? error.message : 'Production configuration is unavailable');
    }
  }

  const ctx: Context = { view, scope, description: SCOPES[scope].description, sections, connections, ...split, config };
  const h = headings();
  const body = [overview(ctx, h),
    ...ORDER.filter(entry => sections.has(entry.section) && !(entry.section === 'patch-matrix-partial' && sections.has('patch-matrix-full')))
      .map(entry => entry.render(ctx, h)),
    signOff(ctx, h),
    sections.has('appendix-config') ? appendixConfig(ctx, h) : ''].join('\n');
  const siteName = view.site.displayName ?? view.site.name;
  const runbookScope = scope === 'installation-custom' ? 'custom' : scope;
  return { html: page(`Runbook - ${view.site.name} - ${runbookScope}`, body, options.generatedAt, view.organization), layers: layersOf(resolved), sections: resolved, issues,
    fileName: `${safeFilePart(siteName)}-${scope}-${options.generatedAt.slice(0, 10)}.html` };
}
