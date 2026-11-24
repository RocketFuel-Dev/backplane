// The staging runbook as the old generator wrote it, ported to read the site output view.
//
// Source: the legacy generator's staging-runbook-partial.md template and the sections it includes, with the old
// CLI's staging presets and the old Runbooks dialog's options: every staging scope, and staging-custom with any of
// its sections. Same sections, order, wording and checklists, in the HTML the old Markdown produced.
//
// Differences from the old output, on purpose:
// - Secrets in the production configuration are placeholders (renderProductionConfig), never values.
// - Patches are listed in natural interface order.
// - Shipments aren't in the model yet, so the shipment bill of materials never has a shipment to show; the old one
//   showed it only for a shipment picked in the dialog.
// - The management VRF-loopback variant isn't modelled, so its line is left out (no site uses it).
import type { Connection, SecretRef, SiteOutputView } from '../../../shared/outputView';
import {
  type H, b, box, byInterface, date, code, consoleSetup, deviceModel, esc, field, headings, hr, inventoryVerification, p, page,
  powerRequirements, quote, safeFilePart, segmentValue, ul, val,
} from './runbookHtml';
import { EOS_NAME } from '../../../shared/deviceSettings';
import { renderProductionConfig } from './renderProductionConfig';

/** The old Runbooks dialog's staging scopes (GET /runbooks/scopes). */
export const STAGING_SCOPES = ['staging-full', 'staging-minimal', 'staging-config-only', 'staging-with-shipment',
  'staging-eos-update', 'staging-custom'] as const;
export type StagingScope = typeof STAGING_SCOPES[number];
export const isStagingScope = (value: unknown): value is StagingScope =>
  typeof value === 'string' && (STAGING_SCOPES as readonly string[]).includes(value);

/** The old dialog's staging sections (GET /runbooks/sections), and inventory-verification, which the template has. */
export const STAGING_SECTIONS = ['staging-overview', 'console-setup', 'hardware-verification', 'shipment-bom',
  'cable-inventory-testing', 'eos-management', 'production-config-deployment', 'config-backup-usb', 'staging-verification',
  'installation-handoff', 'staging-signoff', 'inventory-verification'] as const;
export type StagingSection = typeof STAGING_SECTIONS[number];
const isSection = (value: unknown): value is StagingSection =>
  typeof value === 'string' && (STAGING_SECTIONS as readonly string[]).includes(value);

const SCOPES: Readonly<Record<StagingScope, { description: string; sections: readonly StagingSection[] }>> = {
  'staging-full': {
    description: 'Complete staging workflow with all preparation steps',
    sections: ['console-setup', 'hardware-verification', 'shipment-bom', 'cable-inventory-testing', 'eos-management',
      'production-config-deployment', 'config-backup-usb', 'staging-verification', 'installation-handoff'],
  },
  'staging-minimal': {
    description: 'Minimal staging: console setup and hardware verification only',
    sections: ['console-setup', 'hardware-verification', 'staging-verification'],
  },
  'staging-config-only': {
    description: 'Staging: configuration deployment and backup only',
    sections: ['console-setup', 'production-config-deployment', 'config-backup-usb', 'staging-verification'],
  },
  'staging-with-shipment': {
    description: 'Staging with shipment preparation',
    sections: ['console-setup', 'hardware-verification', 'eos-management', 'production-config-deployment', 'config-backup-usb',
      'shipment-bom', 'staging-verification'],
  },
  'staging-eos-update': {
    description: 'Staging: EOS update and configuration only',
    sections: ['console-setup', 'eos-management', 'production-config-deployment', 'staging-verification'],
  },
  'staging-custom': { description: 'Custom section selection', sections: [] },
};

export interface StagingRunbookOptions {
  scope: StagingScope;
  generatedAt: string;
  /** staging-custom: the old dialog's section IDs. */
  sections?: readonly string[];
  /** Whether a secret is stored (it's then filled in on download, not reported as missing). */
  secretAvailable?: (ref: SecretRef) => boolean;
}

export interface StagingIssue { category: string; field: string; message: string }

export interface StagingRunbookResult {
  html: string;
  fileName: string;
  sections: StagingSection[];
  issues: StagingIssue[];
}

export class StagingRunbookError extends Error {
  constructor(public readonly code: 'INVALID_SCOPE' | 'INVALID_SELECTION' | 'INVALID_VIEW' | 'INVALID_COMMAND_DATA' | 'UNSUPPORTED_CONFIGURATION', message: string) {
    super(message);
    this.name = 'StagingRunbookError';
  }
}

interface Context {
  view: SiteOutputView;
  scope: StagingScope;
  description: string;
  connections: Connection[];
  config: string;
}

const hostname = (view: SiteOutputView) => view.device?.hostname ?? '';
const version = (view: SiteOutputView) => view.device?.osVersion ?? '';

function overview(ctx: Context, h: H): string {
  const { view } = ctx;
  return h(1, `Staging Runbook: ${esc(view.site.name)}`) + h(2, 'Overview') +
    p(`This staging runbook covers pre-deployment preparation for ${val(deviceModel(view))} at ${val(view.site.location)} (${val(view.site.displayName)}).`) +
    p(b('Device Information:')) +
    ul([`${b('Hostname:')} ${val(view.device?.hostname)}`, `${b('Serial Number:')} ${val(view.device?.serial)}`,
      `${b('Model:')} ${val(deviceModel(view))}`, `${b('OS Version:')} ${val(view.device?.osVersion)}`,
      `${b('EOS Image:')} ${val(view.device?.osImageUrl)}`, `${b('Power Requirements:')} ${esc(powerRequirements(view))}`]) +
    p(b('Staging Details:')) +
    ul([`${b('Deployment Date:')} ${date(view.site.deployedDate)}`, `${b('Status:')} ${val(view.site.status)}`, `${b('Template:')} ${val(view.site.template)}`]) +
    p(`${b('Scope of Work:')} ${esc(ctx.description)}`) + hr;
}

function hardwareVerification(ctx: Context, h: H): string {
  return h(2, 'Physical Hardware Verification') + h(3, 'Pre-Staging Checklist') +
    ul([{ html: `[ ] ${b('Power Supply Testing')}`, items: [`Power requirement: ${esc(powerRequirements(ctx.view))}`,
      'Power supply test: [ ] Pass [ ] Fail', 'Both PSUs operational: [ ] Yes [ ] No'] },
    { html: `[ ] ${b('Temperature Monitoring Setup')}`, items: [`Initial temperature reading: ${field}°C`,
      'Temperature within normal range: [ ] Yes [ ] No', 'Fan operation verified: [ ] Yes [ ] No'] }]) + hr;
}

function cableInventoryTesting(ctx: Context, h: H): string {
  return h(2, 'Cable Inventory and Testing') + h(3, 'Interface Optics and Cables Required') +
    ctx.connections.map(connection => h(4, `[ ] ${val(connection.switchInterface)} - ${val(connection.description)}`) +
      p(`${b('Connection Type:')} ${esc((connection.connectionType ?? '').toUpperCase())}<br />${b('Interface Optic:')} ${val(segmentValue(connection, 'connectorType'))}<br />` +
        `${b('Cable Type:')} ${val(segmentValue(connection, 'cableType'))}`) +
      ul(['[ ] Optic available', '[ ] Optic tested: [ ] Pass [ ] Fail', '[ ] Cable available', '[ ] Cable tested: [ ] Pass [ ] Fail']) + hr).join('') +
    h(3, 'Additional Optics Inventory') +
    ul([{ html: `[ ] ${b('Spare Optics Available')}`, items: [`QSFP-100G-LR4 (qty): ${field}`, `SFP-10G-LR (qty): ${field}`,
      `LC/LC cables (qty): ${field}`, `Other optics: ${field}`] }]) + hr;
}

function eosManagement(ctx: Context, h: H): string {
  const { view } = ctx;
  const image = `EOS-${version(view)}.swi`;
  return h(2, 'EOS Software Management') + h(3, 'EOS Image Download and Preparation') +
    p(b('EOS Image Information:')) +
    ul([`${b('EOS Image URL:')} ${val(view.device?.osImageUrl)}`, `${b('Target Version:')} ${esc(version(view))}`,
      `${b('Image File Name:')} ${esc(image)}`, `${b('File Size:')} Approximately 1.2-1.5 GB`]) +
    p(b('Download Checklist:')) + ul(['[ ] Downloaded to local machine', '[ ] File integrity verified']) +
    h(4, 'USB Drive Preparation for Staging') + p(b('USB Setup Checklist:')) +
    ul(['[ ] USB Drive (minimum 4GB) obtained', '[ ] USB Drive formatted (FAT32)', '[ ] EOS image copied to USB root directory']) +
    h(4, 'File Verification') + p(b('Verify downloaded EOS image integrity:')) +
    code(['# Verify file size and integrity', `ls -lh ${image}`, '', '# Calculate checksum (if hash provided)  ', `sha256sum ${image}`]) +
    p(b('File Verification Checklist:')) + ul(['[ ] File size correct (~1.2-1.5 GB)', '[ ] File accessible and not corrupted']) +
    h(3, 'Current EOS Version Assessment') + p(b('Check current EOS version:')) +
    code(['# Check current EOS version', 'show version | include Software image version']) +
    p(b('Version Assessment:')) +
    ul([`[ ] ${b('Current Version:')} ${field}`, `[ ] ${b('Expected Version:')} ${esc(version(view))}`, `[ ] ${b('Update Required:')} [ ] Yes [ ] No`]) +
    h(3, 'EOS Update Procedure (If Required)') + h(4, 'USB-Based EOS Update') +
    p(b('Step 1: Insert and Verify USB Drive')) + code(['# Verify USB detection', 'dir usb1:']) +
    p(b('USB Detection Checklist:')) + ul(['[ ] USB drive inserted into switch', '[ ] USB drive detected', `[ ] ${esc(image)} file visible`]) +
    p(b('Step 2: Copy EOS Image to Flash')) +
    code(['# Copy EOS image from USB to switch flash', `copy usb1:${image} flash:`, '', '# Verify copy completed successfully', `dir flash: | include ${image}`]) +
    p(b('Copy Verification Checklist:')) + ul(['[ ] EOS image copy completed successfully']) +
    p(b('Step 3: Configure Boot Image')) +
    code(['# Configure new boot image', 'configure terminal', `boot system flash:${image}`, 'exit', '', '# Verify boot configuration', 'show boot-config']) +
    p(b('Boot Configuration Checklist:')) + ul(['[ ] Boot image configured correctly']) +
    p(b('Step 4: Save and Reload')) + code(['# Save configuration and reload', 'copy running-config startup-config', 'reload now']) +
    p(b('Save and Reload Checklist:')) + ul(['[ ] Configuration saved and system reloaded']) +
    h(4, 'Post-Update Verification') + p(b('Verify EOS Version After Reboot:')) +
    code(['# After reboot, verify new EOS version', 'show version | include Software image version']) +
    p(b('Post-Update Checklist:')) + ul([`[ ] ${b('Current Version After Update:')} ${field}`, `[ ] ${b('Update Successful:')} [ ] Yes [ ] No`]) + hr;
}

function productionConfigDeployment(ctx: Context, h: H): string {
  const { view } = ctx;
  const interfaces = ctx.connections.flatMap(connection =>
    connection.connectionType === 'dia' ? [`${val(connection.switchInterface)} (DIA): ${val(connection.ip?.address)} [ ] Configured [ ] Issue`]
      : connection.connectionType === 'wave' ? [`${val(connection.switchInterface)} (${val(connection.ip?.circuitName)}): ${val(connection.ip?.address)} [ ] Configured [ ] Issue`] : []);
  return h(2, 'Production Configuration Deployment') + h(3, 'Complete Production Configuration') +
    p(b('Deploy Production Configuration:')) +
    code(['# Enter configuration mode', 'configure terminal', '', '# Paste the complete production configuration below',
      '# This includes all user accounts, interfaces, routing, and security settings']) +
    p(b('Configuration Deployment Checklist:')) +
    ul(['[ ] Entered configuration mode successfully', '[ ] Pasted complete production configuration ', '[ ] Configuration applied without errors']) +
    h(3, 'Production Configuration Template') + p(b('Apply Complete Production Configuration:')) +
    code(['# Enter configuration mode and apply production config', 'configure terminal', '', '# Copy and paste the complete production configuration:',
      ...ctx.config.replace(/\n$/, '').split('\n'), '', '# Exit configuration mode', 'exit']) +
    p(b('Save Configuration:')) +
    code(['# Save the production configuration', 'copy running-config startup-config', '', '# Verify save was successful', 'show startup-config | begin hostname']) +
    p(b('Save Configuration Checklist:')) + ul(['[ ] Configuration saved to startup-config', '[ ] Save operation completed successfully']) +
    h(3, 'Production Configuration Verification') +
    ul([{ html: `[ ] ${b('System Configuration Check')}`, items: [`Hostname configured correctly: [ ] ${esc(hostname(view))} [ ] Issue`,
      'AAA authentication configured: [ ] Yes [ ] No', 'All user accounts created: [ ] Yes [ ] No'] },
    { html: `[ ] ${b('Network Interface Verification')}`, items: interfaces }]) + hr;
}

function configBackupUsb(ctx: Context, h: H): string {
  const { view } = ctx;
  return h(2, 'Final Configuration Backup and USB Preparation') + h(3, 'Configuration Backup') +
    p(b('Create Production Configuration Backup:')) +
    code(['# Backup final production configuration', `copy running-config flash:${hostname(view)}-production-config.cfg`,
      `copy startup-config flash:${hostname(view)}-startup-config.cfg`, '', '# Verify backup files', `dir flash: | include ${hostname(view)}`]) +
    p(b('Configuration Backup Checklist:')) + ul(['[ ] Configuration backup completed', '[ ] Backup files verified']) +
    h(3, 'USB Drive for Installation Team') +
    ul([{ html: `[ ] ${b('Prepare Installation USB Drive')}`, items: [`${b('Clean USB drive formatted (FAT32):')} [ ] Yes [ ] No`,
      { html: b('Create folder structure on USB:'), items: [`<code>/EOS-Images/</code> - Contains EOS-${esc(version(view))}.swi`,
        '<code>/Configs/</code> - Contains production configuration backup', '<code>/Documentation/</code> - Contains installation runbook'] },
      { html: b('Copy files to USB:'), items: ['EOS image: [ ] Copied [ ] Verified', 'Production config backup: [ ] Copied [ ] Verified',
        'Installation runbook PDF: [ ] Copied [ ] Verified'] },
      `${b('USB drive labeled:')} "${val(view.site.displayName)} - Installation Kit" [ ] Yes [ ] No`] }]) +
    h(3, 'Installation Package Preparation') +
    ul([{ html: `[ ] ${b('Required Installation Materials')}`, items: ['USB drive with complete installation kit: [ ] Prepared',
      'Console cable (RJ45-to-DB9 or USB): [ ] Included', 'Power cables (if required): [ ] Included',
      'Installation runbook (printed backup): [ ] Included', 'Device labels and asset tags: [ ] Included'] }]) + hr;
}

function stagingVerification(ctx: Context, h: H): string {
  const { view } = ctx;
  return h(2, 'Pre-Dispatch Verification') + h(3, 'Final System Check') + p(b('Final System Health Verification:')) +
    code(['# Final system health check', 'show version', 'show system environment all', 'show interfaces status', 'show running-config | include hostname']) +
    p(b('System Verification Checklist:')) +
    ul([`[ ] EOS version correct: ${esc(version(view))}`, '[ ] All interfaces operational', `[ ] Hostname configured: ${esc(hostname(view))} `, '[ ] System temperature normal']) +
    h(3, 'Staging Completion Checklist') + p(b('All Staging Tasks Verification:')) +
    ul(['[ ] Serial number verified', '[ ] EOS updated (if required) - [ ] Yes [ ] No [ ] N/A', '[ ] Production configuration deployed',
      '[ ] User accounts tested', '[ ] USB installation kit prepared  ', '[ ] Documentation package complete']) + hr;
}

function installationHandoff(ctx: Context, h: H): string {
  const { view } = ctx;
  return h(2, 'Installation Team Handoff') + h(3, 'Deployment Information') +
    ul([`${b('Destination:')} ${val(view.site.location)}`, `${b('Rack Location:')} ${val(view.site.rackLocation)}`,
      `${b('Installation Date:')} ${date(view.site.deployedDate)}`, `${b('Device Status:')} Pre-configured with production settings`]) +
    h(3, 'Critical Information for Installation Team') +
    // A numbered list straight under the line in the old blockquote: Python-Markdown kept it in the paragraph.
    `<blockquote>${p([`${b('Important:')} This device is pre-configured with production settings. The installation team only needs to:`,
      '1. Physically install and cable the device', '2. Power on and verify configuration loads correctly',
      '3. Test connectivity and management access', '4. Complete sign-off procedures'].join('\n'))}</blockquote>` + hr;
}

function signOff(_ctx: Context, h: H): string {
  return h(2, 'Staging Sign-off') + h(3, 'Staging Completion Verification') +
    ul([`[ ] ${b('All staging procedures completed successfully')}`, `[ ] ${b('Device ready for field deployment')}`,
      `[ ] ${b('Installation team briefed on pre-configuration')}`, `[ ] ${b('All materials prepared and packaged')}`]) +
    h(3, 'Staging Technician Sign-off') + p(`${b('Technician Name:')} ${field}`) + p(`${b('Date:')} ${field}`) +
    p(`${b('Signature:')} <span class="signature-line"></span>`) +
    h(3, 'Staging Notes') + p(`${b('EOS Version Installed:')} ${field}`) +
    p(b('Issues Encountered:')) + box(80) + p(b('Resolutions Applied:')) + box(80) +
    p(b('Special Instructions for Installation Team:')) + box(80) + p(b('Additional Notes:')) + box(80) + hr;
}

/** The old staging template's order. The shipment BOM is shown only for a shipment, which the model doesn't have. */
const ORDER: readonly { section: StagingSection; render: (ctx: Context, h: H) => string }[] = [
  { section: 'console-setup', render: (ctx, h) => consoleSetup(ctx.view, h) },
  { section: 'hardware-verification', render: hardwareVerification },
  { section: 'inventory-verification', render: (ctx, h) => inventoryVerification(ctx.view, h) },
  { section: 'cable-inventory-testing', render: cableInventoryTesting },
  { section: 'eos-management', render: eosManagement },
  { section: 'production-config-deployment', render: productionConfigDeployment },
  { section: 'config-backup-usb', render: configBackupUsb },
  { section: 'staging-verification', render: stagingVerification },
  { section: 'installation-handoff', render: installationHandoff },
];

/** The sections a request covers (a scope's preset, or the custom selection); throws on an invalid one. */
export function resolveStagingSections(options: StagingRunbookOptions): StagingSection[] {
  if (!isStagingScope(options.scope)) throw new StagingRunbookError('INVALID_SCOPE', `Unsupported staging scope: ${String(options.scope)}`);
  if (options.scope !== 'staging-custom') {
    if (options.sections !== undefined) throw new StagingRunbookError('INVALID_SELECTION', 'sections is accepted only for staging-custom');
    return [...SCOPES[options.scope].sections];
  }
  const requested = options.sections ?? [];
  if (!requested.length) throw new StagingRunbookError('INVALID_SELECTION', 'Please select at least one section for the custom runbook.');
  if (new Set(requested).size !== requested.length) throw new StagingRunbookError('INVALID_SELECTION', 'Staging sections must be unique');
  for (const section of requested) if (!isSection(section)) throw new StagingRunbookError('INVALID_SELECTION', `Unknown staging section: ${section}`);
  return TEMPLATE_ORDER.filter(section => requested.includes(section));
}
/** The old staging template's order (the overview and sign-off are always there). */
const TEMPLATE_ORDER: readonly StagingSection[] = ['staging-overview', 'console-setup', 'hardware-verification', 'inventory-verification',
  'cable-inventory-testing', 'eos-management', 'production-config-deployment', 'config-backup-usb', 'shipment-bom', 'staging-verification',
  'installation-handoff', 'staging-signoff'];

/** Renders the staging runbook from the old templates, for any scope or sections the old dialog offered. */
export function renderStagingRunbook(view: SiteOutputView, options: StagingRunbookOptions): StagingRunbookResult {
  if ((view as { version?: unknown }).version !== 5) throw new StagingRunbookError('INVALID_VIEW', 'Site output view version must be 5');
  const sections = resolveStagingSections(options);
  const included = new Set(sections);
  // The hostname and EOS version go into commands the technician pastes (backup, boot image): refuse values that
  // would add commands of their own (as this app's staging runbook does; the old one didn't check).
  const { hostname, osVersion } = { hostname: view.device?.hostname, osVersion: view.device?.osVersion };
  if ((hostname && !EOS_NAME.test(hostname)) || (osVersion && !/^[\w.()-]+$/.test(osVersion))) {
    throw new StagingRunbookError('INVALID_COMMAND_DATA', 'Staging command data is invalid');
  }
  const issues: StagingIssue[] = [];
  let config = '';
  if (included.has('production-config-deployment')) {
    try {
      const rendered = renderProductionConfig(view, { generatedAt: options.generatedAt, secretAvailable: options.secretAvailable ?? (() => false) });
      issues.push(...rendered.issues.map(issue => ({ category: issue.category, field: issue.field, message: issue.message })));
      config = rendered.content;
    } catch (error) {
      throw new StagingRunbookError('UNSUPPORTED_CONFIGURATION', error instanceof Error ? error.message : 'Production configuration is unavailable');
    }
  }
  const ctx: Context = { view, scope: options.scope, description: SCOPES[options.scope].description, connections: byInterface(view.connections), config };
  const h = headings();
  const body = [overview(ctx, h), ...ORDER.filter(entry => included.has(entry.section)).map(entry => entry.render(ctx, h)), signOff(ctx, h)].join('\n');
  const siteName = view.site.displayName ?? view.site.name;
  const runbookScope = options.scope === 'staging-custom' ? 'custom' : options.scope;
  return { html: page(`Runbook - ${view.site.name} - ${runbookScope}`, body, options.generatedAt, view.organization), sections, issues,
    fileName: `${safeFilePart(siteName)}-${options.scope}-${options.generatedAt.slice(0, 10)}.html` };
}
