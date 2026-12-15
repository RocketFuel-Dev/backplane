import { createHash, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SiteOutputView } from '../../../shared/outputView';

export type OutputKind = 'config' | 'installation' | 'staging' | 'loa';
export type OutputFormat = 'txt' | 'html' | 'pdf' | 'markdown';
export type OutputStatus = 'pending' | 'completed' | 'incomplete' | 'failed';

export interface OutputFileInput {
  id: string;
  format: OutputFormat;
  filename: string;
  content: Buffer;
}

export interface OutputGenerationInput {
  id: string;
  kind: OutputKind;
  siteId: string;
  siteName: string;
  circuitId: string | null;
  scope: string | null;
  formats: OutputFormat[];
  options: Record<string, unknown>;
  source: SiteOutputView;
  templateVersion: string;
  profileVersion: string | null;
  createdAt: string;
}

export interface FailedOutputGenerationInput extends Omit<OutputGenerationInput, 'source'> {
  code: string;
  message: string;
  issues: unknown[];
}

export interface OutputFileMetadata {
  id: string;
  generationId: string;
  format: OutputFormat;
  filename: string;
  mimeType: string;
  size: number;
  sha256: string;
  createdAt: string;
}

export interface OutputFileRecord extends OutputFileMetadata { content: Buffer }

export interface OutputGenerationRecord {
  id: string;
  kind: OutputKind;
  siteId: string;
  siteName: string;
  circuitId: string | null;
  scope: string | null;
  formats: OutputFormat[];
  options: Record<string, unknown>;
  status: OutputStatus;
  issues: unknown[];
  error: { code: string; message: string } | null;
  source: SiteOutputView | null;
  sourceRevision: string | null;
  sourceVersion: number;
  templateVersion: string;
  profileVersion: string | null;
  createdAt: string;
  completedAt: string | null;
  updatedAt: string;
  files: OutputFileMetadata[];
}

export interface OutputGenerationPage { items: OutputGenerationRecord[]; nextCursor: string | null }

export class OutputHistoryCorruptError extends Error {
  constructor() { super('Stored output history is invalid'); }
}
export class OutputHistoryInvalidRequestError extends Error {
  constructor() { super('Invalid output history request'); }
}

const KINDS = new Set<OutputKind>(['config', 'installation', 'staging', 'loa']);
const STATUSES = new Set<OutputStatus>(['pending', 'completed', 'incomplete', 'failed']);
const FORMATS = new Set<OutputFormat>(['txt', 'html', 'pdf', 'markdown']);
const ERROR_CODES = new Set([
  'INVALID_SCOPE', 'INVALID_SELECTION', 'INVALID_VIEW', 'CONNECTION_NOT_FOUND', 'UNSUPPORTED_CONFIGURATION',
  'INVALID_COMMAND_DATA', 'LOA_BLOCKED', 'GENERATION_FAILED', 'GENERATION_INTERRUPTED', 'HISTORY_STORAGE_FAILED',
]);
const ERROR_MESSAGES: Record<OutputKind, Partial<Record<string, string>>> = {
  config: {
    UNSUPPORTED_CONFIGURATION: 'Configuration output is not supported for this selection',
    GENERATION_FAILED: 'Config output generation failed', GENERATION_INTERRUPTED: 'Output generation was interrupted',
    HISTORY_STORAGE_FAILED: 'Output history could not be saved',
  },
  installation: {
    INVALID_SCOPE: 'Installation scope is invalid', INVALID_SELECTION: 'Installation selection is invalid',
    INVALID_VIEW: 'Output source is invalid', CONNECTION_NOT_FOUND: 'Selected connection was not found',
    UNSUPPORTED_CONFIGURATION: 'Configuration output is not supported for this selection',
    GENERATION_FAILED: 'Installation output generation failed', GENERATION_INTERRUPTED: 'Output generation was interrupted',
    HISTORY_STORAGE_FAILED: 'Output history could not be saved',
  },
  staging: {
    INVALID_SCOPE: 'Staging scope is invalid', INVALID_SELECTION: 'Staging selection is invalid',
    INVALID_VIEW: 'Output source is invalid', INVALID_COMMAND_DATA: 'Staging command data is invalid',
    UNSUPPORTED_CONFIGURATION: 'Configuration output is not supported for this selection',
    GENERATION_FAILED: 'Staging output generation failed', GENERATION_INTERRUPTED: 'Output generation was interrupted',
    HISTORY_STORAGE_FAILED: 'Output history could not be saved',
  },
  loa: {
    INVALID_SELECTION: 'LOA selection is invalid', INVALID_VIEW: 'Output source is invalid',
    LOA_BLOCKED: 'LOA cannot be generated for the selected circuit', GENERATION_FAILED: 'LOA output generation failed',
    GENERATION_INTERRUPTED: 'Output generation was interrupted', HISTORY_STORAGE_FAILED: 'Output history could not be saved',
  },
};
const ISSUE_CATEGORIES = new Set(['missing-data', 'path-diagnostic', 'missing-value', 'secret-placeholder', 'missing-secret']);
// The old Runbooks dialog's scopes and sections (renderInstallationRunbook, renderStagingRunbook).
const INSTALLATION_SCOPES = new Set(['installation-full', 'rack-and-stack', 'rack-and-dia', 'patching', 'configuration', 'verification',
  'physical-only', 'network-only', 'installation-custom']);
const INSTALLATION_SECTIONS = new Set(['rack-diagram', 'physical-installation', 'power-installation', 'environmental-checks',
  'patch-matrix-full', 'patch-matrix-partial', 'installation-console-setup', 'network-config-overview', 'configuration-deployment',
  'connectivity-testing', 'management-access', 'verification-commands', 'appendix-config', 'inventory-verification']);
const STAGING_SCOPES = new Set(['staging-full', 'staging-minimal', 'staging-config-only', 'staging-eos-update', 'staging-custom']);
const STAGING_SECTIONS = new Set([
  'staging-overview', 'console-setup', 'hardware-verification', 'cable-inventory-testing', 'eos-management',
  'production-config-deployment', 'config-backup-usb', 'staging-verification', 'installation-handoff', 'staging-signoff', 'inventory-verification',
]);
const DIAGNOSTIC_REASONS = new Set([
  'orphan', 'disconnected', 'branched', 'duplicate', 'unsupported-device', 'conflicting-circuit',
  'duplicate-circuit', 'conflicting-connection-type', 'conflicting-details', 'ambiguous-terminal-network',
]);
const MIME: Record<OutputFormat, string> = {
  txt: 'text/plain; charset=utf-8', html: 'text/html; charset=utf-8', pdf: 'application/pdf', markdown: 'text/markdown; charset=utf-8',
};
const GENERATION_COLUMNS = `id, kind, site_id, site_name, circuit_id, scope, requested_formats, options, status, issues, issues_sha256,
  error_code, error_message, source_revision, source_version, template_version, profile_version, created_at, completed_at, updated_at,
  source_view IS NULL AS source_missing, source_revision IS NULL AS revision_missing`;
const sha256 = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');
const canonicalTimestampSql = (column: string): string =>
  `coalesce(${column} = strftime('%Y-%m-%dT%H:%M:%fZ', ${column}, '+0 days'), 0)`;
const canonicalTimestamp = (value: unknown): value is string => typeof value === 'string' &&
  /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/.test(value) &&
  new Date(value).toISOString() === value;
const safeFilename = (value: string): boolean => value.length > 0 && value.length <= 255 &&
  !/[\x00-\x1f\x7f/\\"']/.test(value) && value !== '.' && value !== '..' && !value.includes('..');
const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const nullableString = (value: unknown): value is string | null => value === null || typeof value === 'string';
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const nullableFinite = (value: unknown): value is number | null => value === null || finite(value);
const plain = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const exact = (value: unknown, keys: readonly string[]): value is Record<string, unknown> => plain(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
/** `keys`, plus any of `optional` (fields added to the view later, absent from older stored views). */
const exactWith = (value: unknown, keys: readonly string[], optional: readonly string[]): value is Record<string, unknown> => plain(value) &&
  keys.every(key => Object.prototype.hasOwnProperty.call(value, key)) && Object.keys(value).every(key => keys.includes(key) || optional.includes(key));
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const uniqueStrings = (value: unknown, allowed?: Set<string>): value is string[] => strings(value) &&
  new Set(value).size === value.length && (!allowed || value.every(item => allowed.has(item)));
const nullableContact = (value: unknown): boolean => value === null || exact(value, ['name', 'title', 'phone', 'email']) &&
  nullableString(value.name) && nullableString(value.title) && nullableString(value.phone) && nullableString(value.email);
const secretRef = (value: unknown): boolean => exact(value, ['kind', 'key']) && value.kind === 'secret' && nonEmpty(value.key);

function patchEnd(value: unknown): boolean {
  if (!plain(value) || !['panelPort', 'devicePort'].includes(String(value.kind))) return false;
  if (value.kind === 'panelPort') return exact(value, ['kind', 'panel', 'port']) &&
    exact(value.panel, ['id', 'name']) && nonEmpty(value.panel.id) && typeof value.panel.name === 'string' &&
    exact(value.port, ['id', 'label']) && nonEmpty(value.port.id) && typeof value.port.label === 'string';
  return exact(value, ['kind', 'device', 'port']) && exact(value.device, ['id', 'name']) &&
    nonEmpty(value.device.id) && typeof value.device.name === 'string' && exact(value.port, ['id', 'label']) &&
    nonEmpty(value.port.id) && typeof value.port.label === 'string';
}
function segment(value: unknown): boolean {
  return exact(value, ['patchId', 'state', 'inProgress', 'legacyStatus', 'a', 'b', 'connectorType', 'cableType', 'mediaType', 'latency', 'assignedItems']) &&
    nonEmpty(value.patchId) && ['planned', 'installed'].includes(String(value.state)) && typeof value.inProgress === 'boolean' &&
    nullableString(value.legacyStatus) && patchEnd(value.a) && patchEnd(value.b) && nullableString(value.connectorType) &&
    nullableString(value.cableType) && nullableString(value.mediaType) &&
    (value.latency === null || exact(value.latency, ['nominalMs', 'toleranceMs']) && nullableFinite(value.latency.nominalMs) && nullableFinite(value.latency.toleranceMs)) &&
    Array.isArray(value.assignedItems) && value.assignedItems.every(item => exact(item, ['kind', 'model', 'serial', 'quantity']) &&
      ['asset', 'bulkStock'].includes(String(item.kind)) && nullableString(item.model) && nullableString(item.serial) && finite(item.quantity));
}
function connectionIp(value: unknown): boolean {
  return value === null || exact(value, ['address', 'remoteAddress', 'gateway', 'provider', 'providerCircuitId', 'circuitName', 'accessControl', 'dnsServers', 'extraPrefixes']) &&
    nullableString(value.address) && nullableString(value.remoteAddress) && nullableString(value.gateway) && nullableString(value.provider) &&
    nullableString(value.providerCircuitId) && nullableString(value.circuitName) && (value.accessControl === null || typeof value.accessControl === 'boolean') &&
    Array.isArray(value.dnsServers) && value.dnsServers.every(item => exact(item, ['ip', 'hostname']) && typeof item.ip === 'string' && nullableString(item.hostname)) &&
    Array.isArray(value.extraPrefixes) && value.extraPrefixes.every(item => exact(item, ['prefix', 'nextHop', 'description', 'vlan']) &&
      typeof item.prefix === 'string' && nullableString(item.nextHop) && nullableString(item.description) && nullableFinite(item.vlan));
}
function connection(value: unknown): boolean {
  return exact(value, ['id', 'panel', 'terminal', 'state', 'segments', 'switchInterface', 'circuitId', 'connectionType', 'description', 'ip']) &&
    nonEmpty(value.id) && patchEnd(value.panel) && plain(value.panel) && value.panel.kind === 'panelPort' && patchEnd(value.terminal) &&
    plain(value.terminal) && value.terminal.kind === 'devicePort' && ['planned', 'installed'].includes(String(value.state)) &&
    Array.isArray(value.segments) && value.segments.every(segment) && nullableString(value.switchInterface) && nullableString(value.circuitId) &&
    (value.connectionType === null || ['wave', 'dia', 'dzx', 'management_oob'].includes(String(value.connectionType))) &&
    nullableString(value.description) && connectionIp(value.ip);
}
function diagnostic(value: unknown): boolean {
  return exact(value, ['id', 'patchIds', 'segments', 'reasons', 'panels']) && nonEmpty(value.id) && uniqueStrings(value.patchIds) &&
    Array.isArray(value.segments) && value.segments.every(segment) && uniqueStrings(value.reasons, DIAGNOSTIC_REASONS) &&
    Array.isArray(value.panels) && value.panels.every(item => exact(item, ['patchId', 'id', 'name', 'port', 'circuitId']) &&
      nonEmpty(item.patchId) && nonEmpty(item.id) && typeof item.name === 'string' && exact(item.port, ['id', 'label']) &&
      nonEmpty(item.port.id) && typeof item.port.label === 'string' && nullableString(item.circuitId));
}
function circuit(value: unknown): boolean {
  return exactWith(value, ['circuitId', 'code', 'type', 'name', 'legacyType', 'reference', 'provider', 'providerReference', 'bandwidth', 'status', 'installedDate', 'ourRole', 'partner', 'endpoints'], ['localEnd']) &&
    (value.localEnd === undefined || value.localEnd === null || exact(value.localEnd, ['location', 'datacenter', 'port', 'cableType']) &&
      [value.localEnd.location, value.localEnd.datacenter, value.localEnd.port, value.localEnd.cableType].every(nullableString)) &&
    nonEmpty(value.circuitId) && nullableString(value.code) && ['wave', 'dia', 'dzx'].includes(String(value.type)) && typeof value.name === 'string' &&
    nullableString(value.legacyType) && nullableString(value.reference) && nullableString(value.provider) && nullableString(value.providerReference) &&
    nullableString(value.bandwidth) && nullableString(value.status) && nullableString(value.installedDate) &&
    (value.ourRole === null || ['a_side', 'z_side'].includes(String(value.ourRole))) && exact(value.partner, ['company', 'contact']) &&
    nullableString(value.partner.company) && nullableContact(value.partner.contact) && Array.isArray(value.endpoints) && value.endpoints.every(item =>
      exact(item, ['slot', 'ownership', 'siteName', 'externalName']) && ['A', 'Z'].includes(String(item.slot)) &&
      ['owned', 'external'].includes(String(item.ownership)) && nullableString(item.siteName) && nullableString(item.externalName));
}
function siteOutputView(value: unknown): value is SiteOutputView {
  if (!exactWith(value, ['version', 'source', 'organization', 'site', 'facility', 'power', 'device', 'panels', 'connections', 'connectionDiagnostics', 'circuits', 'management', 'settings', 'inventory'], ['inventoryItems', 'devices']) || value.version !== 5) return false;
  if (value.inventoryItems !== undefined && !(Array.isArray(value.inventoryItems) && value.inventoryItems.every(item =>
    exact(item, ['id', 'type', 'model', 'serialNumber', 'status', 'notes', 'assignedInterface', 'totalQuantity', 'availableQuantity', 'inUseQuantity']) &&
    nonEmpty(item.id) && [item.type, item.model, item.serialNumber, item.status, item.notes, item.assignedInterface].every(nullableString) &&
    [item.totalQuantity, item.availableQuantity, item.inUseQuantity].every(nullableFinite)))) return false;
  if (value.devices !== undefined && !(Array.isArray(value.devices) && value.devices.every(item =>
    exact(item, ['deviceId', 'name', 'kind', 'manufacturer', 'model', 'serial', 'position', 'installed', 'ports']) && nonEmpty(item.deviceId) &&
    typeof item.name === 'string' && ['switch', 'converter', 'server', 'other'].includes(String(item.kind)) &&
    [item.manufacturer, item.model, item.serial, item.position].every(nullableString) && typeof item.installed === 'boolean' && strings(item.ports)))) return false;
  // Documents generated before the import was removed also carry the imported file's hash.
  const legacySha256 = (value.source as { legacySha256?: unknown } | undefined)?.legacySha256;
  if (!exactWith(value.source, ['siteId'], ['legacySha256']) || !nonEmpty(value.source.siteId) ||
      !(legacySha256 === undefined || legacySha256 === null || typeof legacySha256 === 'string' && /^[0-9a-f]{64}$/.test(legacySha256))) return false;
  if (!exactWith(value.organization, ['legalName', 'shortName', 'address', 'primaryContact', 'signatory'], ['runbookContact']) ||
      !(value.organization.runbookContact === undefined || nullableString(value.organization.runbookContact)) ||
      !nullableString(value.organization.legalName) || !nullableString(value.organization.shortName) || !nullableString(value.organization.address) ||
      !nullableContact(value.organization.primaryContact) || !nullableContact(value.organization.signatory)) return false;
  if (!exactWith(value.site, ['name', 'code', 'displayName', 'location', 'rackLocation', 'rackDimensions', 'deployedDate', 'status'], ['template', 'patchPanel']) ||
      !(value.site.template === undefined || nullableString(value.site.template)) ||
      !(value.site.patchPanel === undefined || value.site.patchPanel === null || exact(value.site.patchPanel, ['rackUnit', 'customPorts']) &&
        nullableString(value.site.patchPanel.rackUnit) && (value.site.patchPanel.customPorts === null || strings(value.site.patchPanel.customPorts))) ||
      typeof value.site.name !== 'string' || !nullableString(value.site.code) || !nullableString(value.site.displayName) || !nullableString(value.site.location) ||
      !nullableString(value.site.rackLocation) || !(value.site.rackDimensions === null || exact(value.site.rackDimensions, ['height', 'width', 'depth']) &&
        nullableString(value.site.rackDimensions.height) && nullableString(value.site.rackDimensions.width) && nullableString(value.site.rackDimensions.depth)) ||
      !nullableString(value.site.deployedDate) || !nullableString(value.site.status)) return false;
  if (!exact(value.facility, ['provider', 'facilityId', 'address', 'cage', 'cabinet', 'demarcPanel']) ||
      ![value.facility.provider, value.facility.facilityId, value.facility.address, value.facility.cage, value.facility.cabinet, value.facility.demarcPanel].every(nullableString)) return false;
  if (!(value.power === null || exact(value.power, ['circuitType', 'circuitSpecification', 'pduModel', 'outletType', 'pduRackPosition']) &&
      [value.power.circuitType, value.power.circuitSpecification, value.power.pduModel, value.power.outletType, value.power.pduRackPosition].every(nullableString))) return false;
  if (!(value.device === null || exact(value.device, ['deviceId', 'hostname', 'manufacturer', 'model', 'serial', 'hardwareProfile', 'position', 'installed', 'osVersion', 'osImageUrl', 'unsupportedTransceiver']) &&
      nonEmpty(value.device.deviceId) && typeof value.device.hostname === 'string' && nullableString(value.device.manufacturer) && nullableString(value.device.model) &&
      nullableString(value.device.serial) && nullableString(value.device.hardwareProfile) && nullableString(value.device.position) && typeof value.device.installed === 'boolean' &&
      nullableString(value.device.osVersion) && nullableString(value.device.osImageUrl) && (value.device.unsupportedTransceiver === null ||
        exact(value.device.unsupportedTransceiver, ['vendorName', 'unlockCode']) && nullableString(value.device.unsupportedTransceiver.vendorName) && secretRef(value.device.unsupportedTransceiver.unlockCode)))) return false;
  if (!Array.isArray(value.panels) || !value.panels.every(item => exact(item, ['panelId', 'name', 'portLabels']) && nonEmpty(item.panelId) && typeof item.name === 'string' && strings(item.portLabels))) return false;
  if (!Array.isArray(value.connections) || !value.connections.every(connection) || !Array.isArray(value.connectionDiagnostics) || !value.connectionDiagnostics.every(diagnostic) ||
      !Array.isArray(value.circuits) || !value.circuits.every(circuit)) return false;
  if (!exact(value.management, ['type', 'routerIp', 'oob']) || !['inband', 'oob', 'unknown'].includes(String(value.management.type)) ||
      !nullableString(value.management.routerIp) || !(value.management.oob === null || exact(value.management.oob, ['interface', 'address', 'gateway', 'vrf']) &&
        typeof value.management.oob.interface === 'string' && nullableString(value.management.oob.address) && nullableString(value.management.oob.gateway) && typeof value.management.oob.vrf === 'string')) return false;
  if (!exact(value.settings, ['accounts', 'allowlist', 'snmp', 'syslog']) || !Array.isArray(value.settings.accounts) || !value.settings.accounts.every(item =>
      exact(item, ['username', 'role', 'privilegeLevel', 'description', 'password']) && typeof item.username === 'string' && nullableString(item.role) && nullableFinite(item.privilegeLevel) && nullableString(item.description) && secretRef(item.password)) ||
      !(value.settings.allowlist === null || Array.isArray(value.settings.allowlist) && value.settings.allowlist.every(item => exact(item, ['ip', 'description']) && typeof item.ip === 'string' && nullableString(item.description))) ||
      !(value.settings.snmp === null || exact(value.settings.snmp, ['groupName', 'viewName', 'users', 'allowlist']) && nullableString(value.settings.snmp.groupName) && nullableString(value.settings.snmp.viewName) &&
        Array.isArray(value.settings.snmp.users) && value.settings.snmp.users.every(item => exact(item, ['username', 'description', 'auth', 'priv']) && typeof item.username === 'string' && nullableString(item.description) && secretRef(item.auth) && secretRef(item.priv)) && strings(value.settings.snmp.allowlist)) ||
      !(value.settings.syslog === null || exact(value.settings.syslog, ['format', 'hosts']) && nullableString(value.settings.syslog.format) && Array.isArray(value.settings.syslog.hosts) &&
        value.settings.syslog.hosts.every(item => exact(item, ['hostname', 'port', 'protocol', 'description']) && typeof item.hostname === 'string' && nullableFinite(item.port) && nullableString(item.protocol) && nullableString(item.description)))) return false;
  return Array.isArray(value.inventory) && value.inventory.every(item => exact(item, ['kind', 'type', 'model', 'serial', 'quantity', 'inUse', 'condition']) &&
    ['asset', 'bulkStock'].includes(String(item.kind)) && nullableString(item.type) && nullableString(item.model) && nullableString(item.serial) && finite(item.quantity) && finite(item.inUse) && nullableString(item.condition));
}

export function migrateOutputHistory(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE output_generations (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('config','installation','staging','loa')),
      site_id TEXT NOT NULL CHECK (length(site_id) > 0),
      site_name TEXT NOT NULL CHECK (length(site_name) > 0),
      circuit_id TEXT,
      scope TEXT,
      requested_formats TEXT NOT NULL CHECK (json_valid(requested_formats) AND json_type(requested_formats) = 'array'),
      options TEXT NOT NULL CHECK (json_valid(options) AND json_type(options) = 'object'),
      status TEXT NOT NULL CHECK (status IN ('pending','completed','incomplete','failed')),
      issues TEXT NOT NULL CHECK (json_valid(issues) AND json_type(issues) = 'array'),
      issues_sha256 TEXT NOT NULL CHECK (length(issues_sha256) = 64 AND issues_sha256 NOT GLOB '*[^0-9a-f]*'),
      error_code TEXT,
      error_message TEXT,
      source_view TEXT CHECK (source_view IS NULL OR (json_valid(source_view) AND json_type(source_view) = 'object')),
      source_revision TEXT,
      source_version INTEGER NOT NULL CHECK (source_version = 5),
      template_version TEXT NOT NULL CHECK (length(template_version) > 0),
      profile_version TEXT,
      created_at TEXT NOT NULL CHECK (${canonicalTimestampSql('created_at')}),
      completed_at TEXT CHECK (completed_at IS NULL OR ${canonicalTimestampSql('completed_at')}),
      updated_at TEXT NOT NULL CHECK (${canonicalTimestampSql('updated_at')}),
      CHECK ((error_code IS NULL) = (error_message IS NULL)),
      CHECK (error_code IS NULL OR error_code IN (
        'INVALID_SCOPE','INVALID_SELECTION','INVALID_VIEW','CONNECTION_NOT_FOUND','UNSUPPORTED_CONFIGURATION',
        'INVALID_COMMAND_DATA','LOA_BLOCKED','GENERATION_FAILED','GENERATION_INTERRUPTED','HISTORY_STORAGE_FAILED'
      )),
      CHECK (error_code IS NULL OR
        (error_code = 'GENERATION_INTERRUPTED' AND error_message = 'Output generation was interrupted') OR
        (error_code = 'HISTORY_STORAGE_FAILED' AND error_message = 'Output history could not be saved') OR
        (kind = 'config' AND error_code = 'UNSUPPORTED_CONFIGURATION' AND error_message = 'Configuration output is not supported for this selection') OR
        (error_code = 'GENERATION_FAILED' AND error_message = CASE kind
          WHEN 'config' THEN 'Config output generation failed' WHEN 'installation' THEN 'Installation output generation failed'
          WHEN 'staging' THEN 'Staging output generation failed' WHEN 'loa' THEN 'LOA output generation failed' END) OR
        (kind = 'installation' AND ((error_code = 'INVALID_SCOPE' AND error_message = 'Installation scope is invalid') OR
          (error_code = 'INVALID_SELECTION' AND error_message = 'Installation selection is invalid') OR
          (error_code = 'INVALID_VIEW' AND error_message = 'Output source is invalid') OR
          (error_code = 'CONNECTION_NOT_FOUND' AND error_message = 'Selected connection was not found') OR
          (error_code = 'UNSUPPORTED_CONFIGURATION' AND error_message = 'Configuration output is not supported for this selection'))) OR
        (kind = 'staging' AND ((error_code = 'INVALID_SCOPE' AND error_message = 'Staging scope is invalid') OR
          (error_code = 'INVALID_SELECTION' AND error_message = 'Staging selection is invalid') OR
          (error_code = 'INVALID_VIEW' AND error_message = 'Output source is invalid') OR
          (error_code = 'INVALID_COMMAND_DATA' AND error_message = 'Staging command data is invalid') OR
          (error_code = 'UNSUPPORTED_CONFIGURATION' AND error_message = 'Configuration output is not supported for this selection'))) OR
        (kind = 'loa' AND ((error_code = 'INVALID_SELECTION' AND error_message = 'LOA selection is invalid') OR
          (error_code = 'INVALID_VIEW' AND error_message = 'Output source is invalid') OR
          (error_code = 'LOA_BLOCKED' AND error_message = 'LOA cannot be generated for the selected circuit')))
      ),
      CHECK ((source_view IS NULL) = (source_revision IS NULL)),
      CHECK (source_revision IS NULL OR (length(source_revision) = 64 AND source_revision NOT GLOB '*[^0-9a-f]*')),
      CHECK (source_view IS NOT NULL OR status = 'failed'),
      CHECK ((status = 'pending' AND completed_at IS NULL AND error_code IS NULL) OR
             (status = 'failed' AND completed_at IS NOT NULL AND error_code IS NOT NULL) OR
             (status IN ('completed','incomplete') AND completed_at IS NOT NULL AND error_code IS NULL)),
      CHECK ((kind = 'config' AND circuit_id IS NULL AND scope IS NULL) OR
             (kind IN ('installation','staging') AND circuit_id IS NULL AND scope IS NOT NULL) OR
             (kind = 'loa' AND circuit_id IS NOT NULL AND scope IS NULL))
    );
    CREATE TABLE output_files (
      id TEXT PRIMARY KEY,
      generation_id TEXT NOT NULL REFERENCES output_generations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
      format TEXT NOT NULL CHECK (format IN ('txt','html','pdf')),
      filename TEXT NOT NULL CHECK (length(filename) BETWEEN 1 AND 255),
      mime_type TEXT NOT NULL CHECK ((format = 'txt' AND mime_type = 'text/plain; charset=utf-8') OR
        (format = 'html' AND mime_type = 'text/html; charset=utf-8') OR (format = 'pdf' AND mime_type = 'application/pdf')),
      content BLOB NOT NULL,
      byte_length INTEGER NOT NULL CHECK (byte_length >= 0 AND byte_length = length(content)),
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
      created_at TEXT NOT NULL CHECK (${canonicalTimestampSql('created_at')}),
      UNIQUE (generation_id, format)
    );
    CREATE INDEX idx_output_generations_created ON output_generations(created_at DESC, id DESC);
    CREATE INDEX idx_output_generations_site_created ON output_generations(site_id, created_at DESC, id DESC);
    CREATE INDEX idx_output_files_generation_id ON output_files(generation_id, id);
  `);
}

/** Migration 22: runbooks are also kept as Markdown. SQLite can't change a CHECK, so the files table is rebuilt. */
/**
 * Migration 26: the installation runbook's layers and the staging shipment preset are gone. Stored options lose
 * `layers` (a custom runbook asked for by layers keeps the sections they stood for), the shipment preset becomes a
 * custom staging runbook of the sections it rendered, and the shipment bill of materials, which never rendered,
 * leaves stored section lists.
 */
export function migrateDropLayersAndShipment(db: DatabaseSync): void {
  const order = ['rack-diagram', 'physical-installation', 'power-installation', 'environmental-checks', 'patch-matrix-full',
    'patch-matrix-partial', 'installation-console-setup', 'network-config-overview', 'configuration-deployment',
    'connectivity-testing', 'management-access', 'inventory-verification', 'verification-commands', 'appendix-config'];
  const layers: Record<string, string[]> = {
    rack: ['rack-diagram', 'physical-installation', 'power-installation', 'environmental-checks'],
    patching: ['patch-matrix-partial'],
    configuration: ['installation-console-setup', 'network-config-overview', 'configuration-deployment', 'appendix-config'],
    verification: ['connectivity-testing', 'verification-commands', 'management-access'],
  };
  const shipmentPreset = ['console-setup', 'hardware-verification', 'eos-management', 'production-config-deployment',
    'config-backup-usb', 'staging-verification'];
  const update = db.prepare('UPDATE output_generations SET scope = ?, options = ? WHERE id = ?');
  for (const row of db.prepare("SELECT id, kind, scope, options FROM output_generations WHERE kind IN ('installation', 'staging')").all()) {
    const options = JSON.parse(String(row.options)) as Record<string, unknown>;
    let scope = row.scope === null ? null : String(row.scope);
    if (row.kind === 'installation' && 'layers' in options) {
      if (scope === 'installation-custom' && !Array.isArray(options.sections) && Array.isArray(options.layers)) {
        const picked = new Set((options.layers as string[]).flatMap(layer => layers[layer] ?? []));
        options.sections = order.filter(section => picked.has(section));
      }
      delete options.layers;
    }
    if (row.kind === 'staging') {
      if (scope === 'staging-with-shipment') { scope = 'staging-custom'; options.scope = scope; options.sections = shipmentPreset; }
      if (Array.isArray(options.sections)) options.sections = (options.sections as string[]).filter(section => section !== 'shipment-bom');
    }
    update.run(scope, JSON.stringify(options), String(row.id));
  }
}

export function migrateMarkdownFiles(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE output_files_v22 (
      id TEXT PRIMARY KEY,
      generation_id TEXT NOT NULL REFERENCES output_generations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
      format TEXT NOT NULL CHECK (format IN ('txt','html','pdf','markdown')),
      filename TEXT NOT NULL CHECK (length(filename) BETWEEN 1 AND 255),
      mime_type TEXT NOT NULL CHECK ((format = 'txt' AND mime_type = 'text/plain; charset=utf-8') OR
        (format = 'html' AND mime_type = 'text/html; charset=utf-8') OR (format = 'pdf' AND mime_type = 'application/pdf') OR
        (format = 'markdown' AND mime_type = 'text/markdown; charset=utf-8')),
      content BLOB NOT NULL,
      byte_length INTEGER NOT NULL CHECK (byte_length >= 0 AND byte_length = length(content)),
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
      created_at TEXT NOT NULL CHECK (${canonicalTimestampSql('created_at')}),
      UNIQUE (generation_id, format)
    );
    INSERT INTO output_files_v22 SELECT * FROM output_files;
    DROP TABLE output_files;
    ALTER TABLE output_files_v22 RENAME TO output_files;
    CREATE INDEX idx_output_files_generation_id ON output_files(generation_id, id);
  `);
}

function parseJson<T>(value: unknown, check: (candidate: unknown) => candidate is T): T {
  try { const parsed: unknown = JSON.parse(String(value)); if (!check(parsed)) throw new Error(); return parsed; }
  catch { throw new OutputHistoryCorruptError(); }
}
function validOptions(kind: OutputKind, scope: string | null, circuitId: string | null, input: unknown): input is Record<string, unknown> {
  if (!plain(input)) return false;
  if (kind === 'loa') return exact(input, ['circuitId']) && input.circuitId === circuitId;
  // Config, installation and staging documents may name the switch they're about (a site with several).
  const { deviceId, ...value } = input;
  if (deviceId !== undefined && (typeof deviceId !== 'string' || deviceId === '')) return false;
  if (kind === 'config') return exact(value, []);
  if (kind === 'installation') {
    const keys = Object.keys(value); const allowed = new Set(['scope', 'sections', 'connectionIds']);
    return keys.every(key => allowed.has(key)) && value.scope === scope && INSTALLATION_SCOPES.has(String(value.scope)) &&
      (value.sections === undefined || uniqueStrings(value.sections, INSTALLATION_SECTIONS)) &&
      (value.connectionIds === undefined || uniqueStrings(value.connectionIds) && value.connectionIds.length > 0);
  }
  return Object.keys(value).every(key => ['scope', 'sections'].includes(key)) && value.scope === scope && STAGING_SCOPES.has(String(value.scope)) &&
    (value.sections === undefined || uniqueStrings(value.sections, STAGING_SECTIONS));
}
function validIssues(kind: OutputKind, value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  if (kind === 'loa') return value.every(item => typeof item === 'string');
  return value.every(item => exact(item, ['category', 'field', 'message']) && ISSUE_CATEGORIES.has(String(item.category)) &&
    typeof item.field === 'string' && typeof item.message === 'string');
}
function validFormats(kind: OutputKind, value: unknown): value is OutputFormat[] {
  if (!Array.isArray(value) || value.length === 0 || !uniqueStrings(value, FORMATS)) return false;
  if (kind === 'config') return value.length === 1 && value[0] === 'txt';
  if (kind === 'loa') return value.length === 1 && value[0] === 'pdf';
  return value.every(format => format === 'html' || format === 'pdf' || format === 'markdown');
}
function metadataFile(row: Record<string, unknown>): OutputFileMetadata {
  const format = String(row.format) as OutputFormat; const filename = String(row.filename); const mimeType = String(row.mime_type);
  const size = Number(row.byte_length); const digest = String(row.sha256);
  if (!FORMATS.has(format) || MIME[format] !== mimeType || !safeFilename(filename) || !Number.isSafeInteger(size) || size < 0 ||
      !/^[0-9a-f]{64}$/.test(digest) || !nonEmpty(row.id) || !nonEmpty(row.generation_id) || !canonicalTimestamp(row.created_at)) throw new OutputHistoryCorruptError();
  return { id: String(row.id), generationId: String(row.generation_id), format, filename, mimeType, size, sha256: digest, createdAt: String(row.created_at) };
}
function filesForGenerations(db: DatabaseSync, ids: string[]): Map<string, OutputFileMetadata[]> {
  const result = new Map(ids.map(id => [id, [] as OutputFileMetadata[]])); if (ids.length === 0) return result;
  const placeholders = ids.map(() => '?').join(',');
  const rows = db.prepare(`SELECT id, generation_id, format, filename, mime_type, byte_length, sha256, created_at
    FROM output_files WHERE generation_id IN (${placeholders}) ORDER BY generation_id, id`).all(...ids) as Record<string, unknown>[];
  for (const row of rows) { const file = metadataFile(row); const files = result.get(file.generationId); if (!files) throw new OutputHistoryCorruptError(); files.push(file); }
  return result;
}
function hydrate(row: Record<string, unknown>, files: OutputFileMetadata[], sourceText?: string, sourceRevision?: string): OutputGenerationRecord {
  const kind = String(row.kind) as OutputKind; const status = String(row.status) as OutputStatus;
  const circuitId = row.circuit_id === null ? null : String(row.circuit_id); const scope = row.scope === null ? null : String(row.scope);
  const formats = parseJson(row.requested_formats, (value): value is OutputFormat[] => validFormats(kind, value));
  files.sort((left, right) => formats.indexOf(left.format) - formats.indexOf(right.format) || left.id.localeCompare(right.id));
  const options = parseJson(row.options, (value): value is Record<string, unknown> => validOptions(kind, scope, circuitId, value));
  const issuesText = String(row.issues); const issues = parseJson(issuesText, (value): value is unknown[] => validIssues(kind, value));
  const issuesDigest = String(row.issues_sha256); const actualIssuesDigest = sha256(issuesText);
  const issuesIntact = /^[0-9a-f]{64}$/.test(issuesDigest) &&
    timingSafeEqual(Buffer.from(actualIssuesDigest, 'hex'), Buffer.from(issuesDigest, 'hex'));
  const sourceVersion = Number(row.source_version); const templateVersion = String(row.template_version);
  const profileVersion = row.profile_version === null ? null : String(row.profile_version);
  const hasErrorCode = row.error_code !== null; const hasErrorMessage = row.error_message !== null;
  const error = hasErrorCode && hasErrorMessage ? { code: String(row.error_code), message: String(row.error_message) } : null;
  const expectedErrorMessage = error !== null && KINDS.has(kind) ? ERROR_MESSAGES[kind][error.code] : undefined;
  const sourceMissing = Number(row.source_missing) === 1; const revisionMissing = Number(row.revision_missing) === 1;
  const storedRevision = row.source_revision === null ? null : String(row.source_revision);
  const createdAt = String(row.created_at); const completedAt = row.completed_at === null ? null : String(row.completed_at);
  const updatedAt = String(row.updated_at);
  if (!KINDS.has(kind) || !STATUSES.has(status) || !nonEmpty(row.id) || !nonEmpty(row.site_id) || !nonEmpty(row.site_name) ||
      sourceVersion !== 5 || templateVersion !== `${kind}@1` || (profileVersion !== null && !nonEmpty(profileVersion)) ||
      !canonicalTimestamp(row.created_at) || !canonicalTimestamp(row.updated_at) ||
      (row.completed_at !== null && !canonicalTimestamp(row.completed_at)) || !issuesIntact || hasErrorCode !== hasErrorMessage ||
      sourceMissing !== revisionMissing || (!revisionMissing && (storedRevision === null || !/^[0-9a-f]{64}$/.test(storedRevision))) ||
      (sourceMissing && status !== 'failed') || createdAt > updatedAt ||
      (error !== null && (!ERROR_CODES.has(error.code) || expectedErrorMessage === undefined || error.message !== expectedErrorMessage)) ||
      (status === 'pending' && (completedAt !== null || error !== null || updatedAt !== createdAt)) ||
      (status === 'failed' && (completedAt === null || error === null || completedAt !== updatedAt)) ||
      ((status === 'completed' || status === 'incomplete') && (completedAt === null || error !== null || completedAt !== updatedAt)) ||
      (kind === 'config' && (circuitId !== null || scope !== null)) ||
      ((kind === 'installation' || kind === 'staging') && (circuitId !== null || scope === null)) ||
      (kind === 'loa' && (circuitId === null || scope !== null)) ||
      files.some(file => !formats.includes(file.format)) || ((status === 'pending' || status === 'failed') && files.length !== 0)) throw new OutputHistoryCorruptError();
  let source: SiteOutputView | null = null; let revision: string | null = null;
  if (sourceText !== undefined || sourceRevision !== undefined) {
    if (sourceText === undefined || sourceRevision === undefined || !/^[0-9a-f]{64}$/.test(sourceRevision)) throw new OutputHistoryCorruptError();
    const actual = Buffer.from(sha256(sourceText), 'hex'); const expected = Buffer.from(sourceRevision, 'hex');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new OutputHistoryCorruptError();
    source = parseJson(sourceText, siteOutputView); revision = sourceRevision;
    if (source.version !== sourceVersion || source.source.siteId !== String(row.site_id) ||
        (source.site.displayName ?? source.site.name) !== String(row.site_name) || (source.device?.hardwareProfile ?? null) !== profileVersion) throw new OutputHistoryCorruptError();
  }
  return {
    id: String(row.id), kind, siteId: String(row.site_id), siteName: String(row.site_name), circuitId, scope, formats, options,
    status, issues, error, source, sourceRevision: revision, sourceVersion, templateVersion, profileVersion,
    createdAt, completedAt, updatedAt, files,
  };
}

export function insertOutputGeneration(db: DatabaseSync, input: OutputGenerationInput): void {
  const source = JSON.stringify(input.source);
  db.prepare(`INSERT INTO output_generations
    (id, kind, site_id, site_name, circuit_id, scope, requested_formats, options, status, issues, issues_sha256,
     source_view, source_revision, source_version, template_version, profile_version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', '[]', ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(input.id, input.kind, input.siteId, input.siteName, input.circuitId, input.scope, JSON.stringify(input.formats),
      JSON.stringify(input.options), sha256('[]'), source, sha256(source), input.source.version, input.templateVersion, input.profileVersion, input.createdAt, input.createdAt);
}
export function insertFailedOutputGeneration(db: DatabaseSync, input: FailedOutputGenerationInput): void {
  const issuesText = JSON.stringify(input.issues);
  db.prepare(`INSERT INTO output_generations
    (id, kind, site_id, site_name, circuit_id, scope, requested_formats, options, status, issues, issues_sha256,
     error_code, error_message, source_view, source_revision, source_version, template_version, profile_version,
     created_at, completed_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'failed', ?, ?, ?, ?, NULL, NULL, 5, ?, ?, ?, ?, ?)`)
    .run(input.id, input.kind, input.siteId, input.siteName, input.circuitId, input.scope, JSON.stringify(input.formats),
      JSON.stringify(input.options), issuesText, sha256(issuesText), input.code, input.message, input.templateVersion,
      input.profileVersion, input.createdAt, input.createdAt, input.createdAt);
}
export function finalizeOutputGeneration(db: DatabaseSync, id: string, status: 'completed' | 'incomplete', issues: unknown[], files: OutputFileInput[], at: string): void {
  const generation = db.prepare('SELECT status FROM output_generations WHERE id = ?').get(id);
  if (!generation || generation.status !== 'pending') throw new Error('Output generation is not pending');
  for (const file of files) {
    if (!safeFilename(file.filename)) throw new Error('Unsafe output filename'); const mime = MIME[file.format];
    db.prepare(`INSERT INTO output_files (id, generation_id, format, filename, mime_type, content, byte_length, sha256, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(file.id, id, file.format, file.filename, mime, file.content, file.content.byteLength, sha256(file.content), at);
  }
  const issuesText = JSON.stringify(issues);
  db.prepare(`UPDATE output_generations SET status = ?, issues = ?, issues_sha256 = ?, error_code = NULL, error_message = NULL,
    completed_at = ?, updated_at = ? WHERE id = ?`).run(status, issuesText, sha256(issuesText), at, at, id);
}
export function failOutputGeneration(db: DatabaseSync, id: string, code: string, message: string, issues: unknown[], at: string): void {
  const issuesText = JSON.stringify(issues);
  db.prepare(`UPDATE output_generations SET status = 'failed', issues = ?, issues_sha256 = ?, error_code = ?, error_message = ?,
    completed_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'`).run(issuesText, sha256(issuesText), code, message, at, at, id);
}
export function recoverPendingOutputGenerations(db: DatabaseSync, at: string): void {
  db.prepare(`UPDATE output_generations SET status = 'failed', issues = '[]', issues_sha256 = ?, error_code = 'GENERATION_INTERRUPTED',
    error_message = 'Output generation was interrupted', completed_at = ?, updated_at = ? WHERE status = 'pending'`).run(sha256('[]'), at, at);
}
export function getOutputGeneration(db: DatabaseSync, id: string, includeSource = false): OutputGenerationRecord | null {
  const sourceColumns = includeSource ? ', source_view' : '';
  const row = db.prepare(`SELECT ${GENERATION_COLUMNS}${sourceColumns} FROM output_generations WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!row) return null; const files = filesForGenerations(db, [id]).get(id)!;
  return hydrate(row, files, includeSource && row.source_view !== null ? String(row.source_view) : undefined,
    includeSource && row.source_revision !== null ? String(row.source_revision) : undefined);
}
export function listOutputGenerations(db: DatabaseSync, siteId: string | undefined, limit: number, cursor: string | undefined): OutputGenerationPage {
  let cursorRow: Record<string, unknown> | undefined;
  if (cursor !== undefined) {
    cursorRow = db.prepare(`SELECT ${GENERATION_COLUMNS} FROM output_generations WHERE id = ?`).get(cursor) as Record<string, unknown> | undefined;
    if (!cursorRow) throw new OutputHistoryInvalidRequestError();
    if (!nonEmpty(cursorRow.id) || !nonEmpty(cursorRow.site_id)) throw new OutputHistoryCorruptError();
    if (siteId !== undefined && cursorRow.site_id !== siteId) throw new OutputHistoryInvalidRequestError();
    hydrate(cursorRow, []);
  }
  const where: string[] = []; const params: (string | number)[] = [];
  if (siteId !== undefined) { where.push('site_id = ?'); params.push(siteId); }
  if (cursorRow) { where.push('(created_at, id) < (?, ?)'); params.push(String(cursorRow.created_at), String(cursorRow.id)); }
  params.push(limit + 1);
  const rows = db.prepare(`SELECT ${GENERATION_COLUMNS} FROM output_generations${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
    ORDER BY created_at DESC, id DESC LIMIT ?`).all(...params) as Record<string, unknown>[];
  const ids = rows.map(row => String(row.id)); const files = filesForGenerations(db, ids);
  const selected = rows.map(row => hydrate(row, files.get(String(row.id))!)); const items = selected.slice(0, limit);
  return { items, nextCursor: selected.length > limit ? items[items.length - 1]!.id : null };
}
export function getOutputFile(db: DatabaseSync, generationId: string, fileId: string): OutputFileRecord | null {
  const row = db.prepare(`SELECT id, generation_id, format, filename, mime_type, content, byte_length, sha256, created_at
    FROM output_files WHERE generation_id = ? AND id = ?`).get(generationId, fileId) as Record<string, unknown> | undefined;
  if (!row) return null; return { ...metadataFile(row), content: Buffer.from(row.content as Uint8Array) };
}
export function outputFileIsIntact(file: OutputFileRecord): boolean {
  return file.content.byteLength === file.size && sha256(file.content) === file.sha256 && MIME[file.format] === file.mimeType && safeFilename(file.filename);
}
export function deleteOutputFile(db: DatabaseSync, generationId: string, fileId: string): boolean {
  return Number(db.prepare('DELETE FROM output_files WHERE generation_id = ? AND id = ?').run(generationId, fileId).changes) === 1;
}
