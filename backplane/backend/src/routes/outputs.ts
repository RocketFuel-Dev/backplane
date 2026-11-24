import { randomUUID } from 'node:crypto';
import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import type { OutputFileInput, OutputFileRecord, OutputFormat, OutputGenerationRecord } from '../canonical/output-history';
import { OutputHistoryCorruptError, OutputHistoryInvalidRequestError } from '../canonical/output-history';
import { asyncHandler } from '../middleware/errorHandlers';
import { buildSiteOutputView } from '../outputs/buildSiteOutputView';
import { loadModel } from '../views/model';
import { siteDevices } from '../views/sites';
import { renderProductionConfig } from '../outputs/renderProductionConfig';
import { InstallationRunbookError, type InstallationLayer } from '../outputs/renderInstallationRunbook';
import {
  INSTALLATION_SCOPES, INSTALLATION_SECTIONS, SECTIONS_NEEDING_CONNECTIONS, isInstallationScope, layersOf,
  renderInstallationRunbook, resolveInstallationSections, type InstallationRunbookOptions, type InstallationScope,
} from '../outputs/renderInstallationRunbook';
import { InstallationRunbookPdfError, renderInstallationRunbookPdf } from '../outputs/renderInstallationRunbookPdf';
import type { InstallationPdfResult, InstallationRunbookPdfOptions } from '../outputs/renderInstallationRunbookPdf';
import {
  STAGING_SCOPES, STAGING_SECTIONS, StagingRunbookError, isStagingScope, renderStagingRunbook,
  resolveStagingSections, type StagingRunbookOptions, type StagingScope,
} from '../outputs/renderStagingRunbook';
import { StagingRunbookPdfError, renderStagingRunbookPdf } from '../outputs/renderStagingRunbookPdf';
import type { StagingPdfResult, StagingRunbookPdfOptions } from '../outputs/renderStagingRunbookPdf';
import { runbookMarkdown } from '../outputs/runbookMarkdown';
import { esc } from '../outputs/runbookHtml';
import { fillSecrets, hasSecretMarkers, secretRefs } from '../outputs/fillSecrets';
import { createSecretResolver, secretKeyFromEnv, type SecretResolver } from '../secrets/resolver';
import { LoaError, renderLoa } from '../outputs/renderLoa';
import { LoaPdfError, renderLoaPdf } from '../outputs/renderLoaPdf';
import type { LoaPdfOptions, LoaPdfResult } from '../outputs/renderLoaPdf';
import { connectionBlockers, loaBlockers, OUTPUT_VIEW_VERSION, type SecretRef, type SiteOutputView } from '../../../shared/outputView';

export interface OutputRouteDependencies {
  buildConfigView?: (store: CanonicalStore, siteId: string, deviceId?: string) => SiteOutputView;
  buildInstallationView?: (store: CanonicalStore, siteId: string, deviceId?: string) => SiteOutputView;
  renderInstallationPdf?: (view: SiteOutputView, options: InstallationRunbookPdfOptions) => Promise<InstallationPdfResult>;
  renderStagingPdf?: (view: SiteOutputView, options: StagingRunbookPdfOptions) => Promise<StagingPdfResult>;
  buildStagingView?: (store: CanonicalStore, siteId: string, deviceId?: string) => SiteOutputView;
  renderLoaPdf?: (view: SiteOutputView, options: LoaPdfOptions) => Promise<LoaPdfResult>;
  buildLoaView?: (store: CanonicalStore, siteId: string) => SiteOutputView;
}

const formatOrder: readonly OutputFormat[] = ['html', 'pdf', 'markdown'];
const formats = new Set<string>(formatOrder);
const installationLayerOrder: readonly InstallationLayer[] = ['rack', 'patching', 'configuration', 'verification'];
const installationLayers = new Set<InstallationLayer>(installationLayerOrder);
const ownObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const stringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const uniqueNonEmptyStringArray = (value: unknown): value is string[] =>
  stringArray(value) && value.length > 0 && new Set(value).size === value.length;

export interface LoaRequest { siteId: string; circuitId: string; formats: ['pdf'] }

/** Validate even non-JSON callers without invoking accessors or trusting inherited values. */
export function parseLoaRequest(value: unknown): LoaRequest | null {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== 3 || keys.some(key => typeof key !== 'string' || !['siteId', 'circuitId', 'formats'].includes(key))) return null;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const siteId = descriptors.siteId; const circuitId = descriptors.circuitId; const requestedFormats = descriptors.formats;
    if (!siteId || !circuitId || !requestedFormats || !('value' in siteId) || !('value' in circuitId) || !('value' in requestedFormats) ||
      typeof siteId.value !== 'string' || siteId.value.trim() === '' || typeof circuitId.value !== 'string' || circuitId.value.trim() === '') return null;
    const formatValue: unknown = requestedFormats.value;
    if (!Array.isArray(formatValue) || Object.getPrototypeOf(formatValue) !== Array.prototype) return null;
    const formatKeys = Reflect.ownKeys(formatValue); const formatDescriptors = Object.getOwnPropertyDescriptors(formatValue);
    const lengthDescriptor = Object.getOwnPropertyDescriptor(formatValue, 'length');
    if (formatKeys.length !== 2 || !formatKeys.includes('0') || !formatKeys.includes('length') || !formatDescriptors[0] ||
      !('value' in formatDescriptors[0]) || formatDescriptors[0].value !== 'pdf' || !lengthDescriptor ||
      !('value' in lengthDescriptor) || lengthDescriptor.value !== 1) return null;
    return { siteId: siteId.value, circuitId: circuitId.value, formats: ['pdf'] };
  } catch { return null; }
}

const publicGeneration = (generation: OutputGenerationRecord) => ({
  id: generation.id, kind: generation.kind, siteId: generation.siteId, siteName: generation.siteName,
  ...(generation.circuitId === null ? {} : { circuitId: generation.circuitId }),
  ...(generation.scope === null ? {} : { scope: generation.scope }),
  ...(generation.kind === 'installation' && Array.isArray(generation.options.layers) ? { layers: generation.options.layers } : {}),
  ...(generation.kind === 'staging' && Array.isArray(generation.options.sections) ? { sections: generation.options.sections } : {}),
  formats: generation.formats, status: generation.status, createdAt: generation.createdAt,
  completedAt: generation.completedAt, issues: generation.issues, sourceVersion: generation.sourceVersion,
  templateVersion: generation.templateVersion, profileVersion: generation.profileVersion,
  ...(generation.error ? { error: generation.error } : {}),
  files: generation.files.map(file => ({
    id: file.id, format: file.format, filename: file.filename, mimeType: file.mimeType, size: file.size,
    sha256: file.sha256, url: `/api/outputs/${generation.id}/files/${file.id}`,
  })),
});

const selectedSite = (store: CanonicalStore, siteId: string): { name: string; profileVersion: string | null } | null => {
  const snapshot = store.snapshot();
  const site = snapshot.sites.find(candidate => candidate.id === siteId);
  if (!site || snapshot.archivedRecords.some(record => record.kind === 'site' && record.id === siteId)) return null;
  const installations = (snapshot.deviceInstallations ?? []).filter(candidate => candidate.siteId === siteId &&
    (candidate.state === 'planned' || candidate.state === 'installed'));
  const installation = installations.find(candidate => candidate.state === 'installed') ?? installations[0];
  const profileVersion = installation
    ? (snapshot.deviceHardwareProfiles ?? []).find(candidate => candidate.deviceId === installation.deviceId)?.profileId ?? null
    : null;
  return { name: site.name, profileVersion };
};
const generationNotFound = (res: express.Response) => res.status(404).json({ success: false, error: 'GENERATION_NOT_FOUND', code: 'GENERATION_NOT_FOUND', message: 'Output generation not found' });
const artifactNotFound = (res: express.Response) => res.status(404).json({ success: false, error: 'ARTIFACT_NOT_FOUND', code: 'ARTIFACT_NOT_FOUND', message: 'Generated artifact not found' });
const corruptHistory = (res: express.Response) => res.status(500).json({ success: false, error: 'HISTORY_CORRUPT', code: 'HISTORY_CORRUPT', message: 'Stored output history is unavailable' });
const safeDomainMessage = (kind: 'installation' | 'staging' | 'loa', code: string): string => {
  const messages: Record<string, string> = {
    INVALID_SCOPE: `${kind === 'installation' ? 'Installation' : 'Staging'} scope is invalid`,
    INVALID_SELECTION: `${kind === 'loa' ? 'LOA' : kind === 'installation' ? 'Installation' : 'Staging'} selection is invalid`,
    INVALID_VIEW: 'Output source is invalid',
    CONNECTION_NOT_FOUND: 'Selected connection was not found',
    UNSUPPORTED_CONFIGURATION: 'Configuration output is not supported for this selection',
    INVALID_COMMAND_DATA: 'Staging command data is invalid',
    LOA_BLOCKED: 'LOA cannot be generated for the selected circuit',
  };
  return messages[code] ?? `${kind === 'loa' ? 'LOA' : kind === 'installation' ? 'Installation' : 'Staging'} output generation failed`;
};

export function createOutputRoutes(store: CanonicalStore, dependencies: OutputRouteDependencies = {}): express.Router {
  const router = express.Router();
  const configViewBuilder = dependencies.buildConfigView ?? buildSiteOutputView;
  /** A document is about one switch: the request's `deviceId` (a switch at the site), or the site's switch. */
  const requestedSwitch = (body: Record<string, unknown>): { ok: true; deviceId?: string } | { ok: false } => {
    if (body.deviceId === undefined) return { ok: true };
    if (typeof body.deviceId !== 'string' || typeof body.siteId !== 'string') return { ok: false };
    const m = loadModel(store);
    const siteId = m.s.sites.find(x => x.id === body.siteId)?.id;
    return siteId && siteDevices(m, siteId).some(d => d.device.id === body.deviceId && d.device.kind === 'switch') ? { ok: true, deviceId: body.deviceId } : { ok: false };
  };
  const invalidSwitch = (res: express.Response) => res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'The chosen switch is not at this site' });
  const installationViewBuilder = dependencies.buildInstallationView ?? buildSiteOutputView;
  const installationPdfRenderer = dependencies.renderInstallationPdf ?? renderInstallationRunbookPdf;
  const stagingPdfRenderer = dependencies.renderStagingPdf ?? renderStagingRunbookPdf;
  const stagingViewBuilder = dependencies.buildStagingView ?? buildSiteOutputView;
  const loaPdfRenderer = dependencies.renderLoaPdf ?? renderLoaPdf;
  const loaViewBuilder = dependencies.buildLoaView ?? buildSiteOutputView;

  const secretAvailable = (ref: SecretRef): boolean => store.sealedSecret(ref.key) !== null;
  /** The secrets' values, for a download only; null when no key is configured (the markers then stay). */
  const secretResolver = (): SecretResolver | null => {
    try { const key = secretKeyFromEnv(); return key ? createSecretResolver(store, key) : null; } catch { return null; }
  };
  /**
   * The file as downloaded: its secret slots filled. Text files are filled in place; a runbook PDF is rendered again
   * from the generation's source with the secrets in (the stored PDF only has markers). Nothing filled is stored.
   */
  const withSecrets = async (generation: OutputGenerationRecord, artifact: OutputFileRecord): Promise<Buffer> => {
    const source = generation.source;
    if (!source) return artifact.content;
    const refs = secretRefs(source);
    if (artifact.format !== 'pdf') {
      const text = artifact.content.toString('utf8');
      const resolve = hasSecretMarkers(text) ? secretResolver() : null;
      return resolve ? Buffer.from(fillSecrets(text, refs, resolve, artifact.format === 'html' ? esc : undefined)) : artifact.content;
    }
    if (generation.kind !== 'installation' && generation.kind !== 'staging') return artifact.content;
    // The options as asked for: history also records the sections and layers a preset scope resolved to.
    const stored = generation.options;
    const custom = stored.scope === 'installation-custom' || stored.scope === 'staging-custom';
    const common = { generatedAt: generation.createdAt, ...(custom && Array.isArray(stored.sections) ? { sections: stored.sections as string[] } : {}) };
    const rendered = generation.kind === 'installation'
      ? renderInstallationRunbook(source, { ...common, scope: stored.scope as InstallationScope,
        ...(custom && !Array.isArray(stored.sections) && Array.isArray(stored.layers) ? { layers: stored.layers as InstallationLayer[] } : {}),
        ...(Array.isArray(stored.connectionIds) ? { connectionIds: stored.connectionIds as string[] } : {}) })
      : renderStagingRunbook(source, { ...common, scope: stored.scope as StagingScope });
    const resolve = hasSecretMarkers(rendered.html) ? secretResolver() : null;
    if (!resolve) return artifact.content;
    const filled = { ...rendered, html: fillSecrets(rendered.html, refs, resolve, esc) };
    return generation.kind === 'installation'
      ? (await installationPdfRenderer(source, { ...common, scope: stored.scope as InstallationScope, rendered: filled as never })).buffer
      : (await stagingPdfRenderer(source, { ...common, scope: stored.scope as StagingScope, rendered: filled as never })).buffer;
  };

  const configBlockers = (view: SiteOutputView): string[] =>
    view.device?.hardwareProfile === 'arista-7280cr3a-32s-physical@1' &&
    view.device.manufacturer === 'Arista' && view.device.model === '7280CR3A-32S'
      ? [] : ['Production config is available only for an Arista 7280CR3A-32S'];
  const installationLayerLabels: Record<InstallationLayer, string> = {
    rack: 'Rack and equipment', patching: 'Patching', configuration: 'Production configuration', verification: 'Verification',
  };
  // The old Runbooks dialog's names (the legacy GET /runbooks/scopes and /runbooks/sections).
  const installationScopeLabels: Record<InstallationScope, string> = {
    'installation-full': 'Full Installation', 'rack-and-stack': 'Rack and Stack', 'rack-and-dia': 'Rack and Stack + DIA',
    patching: 'Fiber Patching', configuration: 'Configuration Deployment', verification: 'Verification Only',
    'physical-only': 'Physical Tasks Only', 'network-only': 'Network Tasks Only', 'installation-custom': 'Custom Installation',
  };
  const installationSectionLabels: Record<typeof INSTALLATION_SECTIONS[number], string> = {
    'rack-diagram': 'Rack Diagram', 'physical-installation': 'Physical Installation', 'power-installation': 'Power Installation',
    'environmental-checks': 'Environmental Checks', 'patch-matrix-full': 'Patch Matrix (Full)', 'patch-matrix-partial': 'Patch Matrix (Partial)',
    'installation-console-setup': 'Console Setup', 'network-config-overview': 'Network Config Overview',
    'configuration-deployment': 'Configuration Verification & Deployment', 'connectivity-testing': 'Connectivity Testing',
    'management-access': 'Management Access', 'verification-commands': 'Verification Commands', 'appendix-config': 'Appendix: Configuration',
    'inventory-verification': 'Site Inventory Status',
  };
  const stagingScopeLabels: Record<StagingScope, string> = {
    'staging-full': 'Full Staging', 'staging-minimal': 'Minimal Staging', 'staging-config-only': 'Config Staging',
    'staging-with-shipment': 'Staging + Shipment', 'staging-eos-update': 'EOS Update Staging', 'staging-custom': 'Custom Staging',
  };
  const stagingSectionLabels: Record<typeof STAGING_SECTIONS[number], string> = {
    'staging-overview': 'Staging Overview', 'console-setup': 'Console Setup', 'hardware-verification': 'Hardware Verification',
    'shipment-bom': 'Shipment BOM', 'cable-inventory-testing': 'Cable Inventory & Testing', 'eos-management': 'EOS Management',
    'production-config-deployment': 'Production Config', 'config-backup-usb': 'Config Backup', 'staging-verification': 'Staging Verification',
    'installation-handoff': 'Installation Handoff', 'staging-signoff': 'Staging Sign-off', 'inventory-verification': 'Site Inventory Status',
  };
  const recordPending = (input: {
    id: string; kind: 'config' | 'installation' | 'staging' | 'loa'; siteId: string; circuitId: string | null;
    scope: string | null; formats: OutputFormat[]; options: Record<string, unknown>; createdAt: string;
    builder?: (store: CanonicalStore, siteId: string) => SiteOutputView;
  }): SiteOutputView => store.transaction(() => {
    const view = (input.builder ?? buildSiteOutputView)(store, input.siteId);
    store.createOutputGeneration({ ...input, siteName: view.site.displayName ?? view.site.name, source: view,
      templateVersion: `${input.kind}@1`, profileVersion: view.device?.hardwareProfile ?? null });
    return view;
  });

  const readGeneration = (id: string, includeSource = false): OutputGenerationRecord | null => store.outputGeneration(id, includeSource);
  const finish = (id: string, status: 'completed' | 'incomplete', issues: unknown[], files: OutputFileInput[]): OutputGenerationRecord => {
    try {
      store.transaction(() => store.finalizeOutputGeneration(id, status, issues, files, new Date().toISOString()));
    } catch {
      try { store.transaction(() => store.failOutputGeneration(id, 'HISTORY_STORAGE_FAILED', 'Output history could not be saved', [], new Date().toISOString())); }
      catch { throw new Error('HISTORY_STORAGE_FAILED_UNRECORDED'); }
      throw new Error(`HISTORY_STORAGE_FAILED:${id}`);
    }
    return readGeneration(id)!;
  };
  const fail = (id: string, code: string, message: string, issues: unknown[]): OutputGenerationRecord => {
    store.transaction(() => store.failOutputGeneration(id, code, message, issues, new Date().toISOString()));
    return readGeneration(id)!;
  };
  const retainFailure = (input: {
    id: string; kind: 'config' | 'installation' | 'staging' | 'loa'; siteId: string; siteName: string;
    circuitId: string | null; scope: string | null; formats: OutputFormat[]; options: Record<string, unknown>;
    profileVersion: string | null; createdAt: string;
  }, code: string, message: string, issues: unknown[]): OutputGenerationRecord | null => {
    try {
      if (readGeneration(input.id)) return fail(input.id, code, message, issues);
      store.transaction(() => store.createFailedOutputGeneration({ ...input, code, message, issues,
        templateVersion: `${input.kind}@1` }));
      return readGeneration(input.id);
    } catch { return null; }
  };
  const storageFailure = (error: unknown, res: express.Response): boolean => {
    if (!(error instanceof Error) || !error.message.startsWith('HISTORY_STORAGE_FAILED')) return false;
    const generation = error.message.endsWith('UNRECORDED') ? null : readGeneration(error.message.slice('HISTORY_STORAGE_FAILED:'.length));
    res.status(500).json({ success: false, error: 'HISTORY_STORAGE_FAILED', code: 'HISTORY_STORAGE_FAILED', message: 'Output history could not be saved', ...(generation ? { data: publicGeneration(generation) } : {}) });
    return true;
  };

  router.get('/capabilities', (req, res) => {
    const keys = Object.keys(req.query); const siteCode = req.query.siteCode; const deviceId = req.query.deviceId;
    if (!keys.includes('siteCode') || keys.some(key => key !== 'siteCode' && key !== 'deviceId') || typeof siteCode !== 'string' || siteCode.trim() === ''
      || (deviceId !== undefined && (typeof deviceId !== 'string' || deviceId === ''))) {
      res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'Invalid output capability request' }); return;
    }
    let snapshot: ReturnType<CanonicalStore['snapshot']>;
    try { snapshot = store.snapshot(); }
    catch { res.status(500).json({ success: false, error: 'CAPABILITIES_UNAVAILABLE', code: 'CAPABILITIES_UNAVAILABLE', message: 'Output options are unavailable' }); return; }
    const site = snapshot.sites.find(candidate => candidate.code?.toLocaleLowerCase() === siteCode.toLocaleLowerCase());
    if (!site || snapshot.archivedRecords.some(record => record.kind === 'site' && record.id === site.id)) {
      res.status(404).json({ success: false, error: 'SITE_NOT_AVAILABLE', code: 'SITE_NOT_AVAILABLE', message: 'The selected site is not available or is archived' }); return;
    }
    try {
      // For the chosen switch (a switch at the site), else the site's switch.
      if (deviceId !== undefined && !requestedSwitch({ siteId: site.id, deviceId }).ok) { invalidSwitch(res); return; }
      const view = configViewBuilder(store, site.id, deviceId as string | undefined); const unsupported = configBlockers(view);
      const connections = view.connections.map(connection => {
        const blockers = [...connectionBlockers({ connections: view.connections, diagnostics: view.connectionDiagnostics }, connection.id, 'physical')];
        const terminal = connection.switchInterface ?? connection.terminal.port.label;
        return { id: connection.id, label: `${connection.panel.panel.name} / ${connection.panel.port.label} → ${connection.terminal.device.name} / ${terminal}`,
          type: connection.connectionType ?? 'unknown', state: connection.state, eligible: blockers.length === 0, blockers };
      });
      const installationLayers = installationLayerOrder.map(id => {
        const blockers = id === 'configuration' ? unsupported : [];
        return { id, label: installationLayerLabels[id], eligible: blockers.length === 0, blockers };
      });
      const configSections = new Set<string>(['appendix-config', 'production-config-deployment']);
      const installationSections = INSTALLATION_SECTIONS.map(id => {
        const blockers = configSections.has(id) ? [...unsupported] : [];
        return { id, label: installationSectionLabels[id], requiresConnections: SECTIONS_NEEDING_CONNECTIONS.includes(id), eligible: blockers.length === 0, blockers };
      });
      const installationScopes = INSTALLATION_SCOPES.map(id => {
        const blockers = ['installation-full', 'rack-and-dia', 'configuration', 'network-only'].includes(id) ? [...unsupported] : [];
        const connectionSelection = id === 'patching' || id === 'rack-and-dia' ? 'one-or-more' : id === 'installation-custom' ? 'by-section' : 'none';
        return { id, label: installationScopeLabels[id], connectionSelection, eligible: blockers.length === 0, blockers };
      });
      const stagingSections = STAGING_SECTIONS.map(id => {
        const blockers = configSections.has(id) ? [...unsupported] : [];
        return { id, label: stagingSectionLabels[id], eligible: blockers.length === 0, blockers };
      });
      const stagingScopes = STAGING_SCOPES.map(id => {
        const blockers = id === 'staging-minimal' || id === 'staging-custom' ? [] : [...unsupported];
        return { id, label: stagingScopeLabels[id], eligible: blockers.length === 0, blockers };
      });
      const archivedCircuits = new Set(snapshot.archivedRecords.filter(record => record.kind === 'circuit').map(record => record.id));
      const circuits = view.circuits.filter(circuit => circuit.type === 'dzx' && circuit.ourRole === 'z_side' && !archivedCircuits.has(circuit.circuitId)).map(circuit => {
        const blockers = loaBlockers(view, circuit.circuitId);
        const details = [circuit.code, circuit.name, circuit.partner.company].filter((value): value is string => Boolean(value));
        return { id: circuit.circuitId, code: circuit.code, label: details.join(' — '), eligible: blockers.length === 0, blockers };
      });
      res.json({ success: true, data: { capabilityVersion: 1, outputViewVersion: OUTPUT_VIEW_VERSION,
        site: { id: site.id, code: site.code, name: site.name },
        // The site's switches, when it has more than one: each document is about one of them.
        switches: (view.devices ?? []).filter(d => d.kind === 'switch').map(d => ({ id: d.deviceId, name: d.name,
          configEligible: configBlockers(configViewBuilder(store, site.id, d.deviceId)).length === 0 })),
        config: { formats: ['txt'], eligible: unsupported.length === 0, blockers: unsupported },
        installation: { formats: ['html', 'pdf', 'markdown'], layers: installationLayers, sections: installationSections, scopes: installationScopes, connections },
        staging: { formats: ['html', 'pdf', 'markdown'], sections: stagingSections, scopes: stagingScopes },
        loa: { formats: ['pdf'], circuits },
      } });
    } catch {
      res.status(500).json({ success: false, error: 'CAPABILITIES_UNAVAILABLE', code: 'CAPABILITIES_UNAVAILABLE', message: 'Output options are unavailable' });
    }
  });

  router.post('/config', (req, res) => {
    const body: unknown = req.body;
    if (!ownObject(body) || Object.keys(body).some(key => key !== 'siteId' && key !== 'deviceId') || typeof body.siteId !== 'string' || body.siteId.trim() === '') {
      res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'Invalid config output request' }); return;
    }
    const chosen = requestedSwitch(body);
    if (!chosen.ok) { invalidSwitch(res); return; }
    const deviceOptions = chosen.deviceId ? { deviceId: chosen.deviceId } : {};
    const site = selectedSite(store, body.siteId);
    if (!site) { res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'The selected site is not available or is archived' }); return; }
    const id = randomUUID(); const createdAt = new Date().toISOString();
    try {
      const view = recordPending({ id, kind: 'config', siteId: body.siteId, circuitId: null, scope: null, formats: ['txt'], options: deviceOptions, createdAt,
        builder: (st, siteId) => configViewBuilder(st, siteId, chosen.deviceId) });
      if (!view.device || view.device.hardwareProfile !== 'arista-7280cr3a-32s-physical@1' ||
          view.device.manufacturer !== 'Arista' || view.device.model !== '7280CR3A-32S') {
        const generation = fail(id, 'UNSUPPORTED_CONFIGURATION', 'Configuration output is not supported for this selection', []);
        res.status(400).json({ success: false, error: 'UNSUPPORTED_CONFIGURATION', code: 'UNSUPPORTED_CONFIGURATION',
          message: 'Configuration output is not supported for this selection', data: publicGeneration(generation) }); return;
      }
      const rendered = renderProductionConfig(view, { generatedAt: createdAt, secretAvailable });
      const generation = finish(id, rendered.state === 'incomplete' ? 'incomplete' : 'completed', rendered.issues,
        [{ id: randomUUID(), format: 'txt', filename: rendered.fileName, content: Buffer.from(rendered.content) }]);
      res.status(201).json({ success: true, data: publicGeneration(generation) });
    } catch (error) {
      if (storageFailure(error, res)) return;
      const generation = retainFailure({ id, kind: 'config', siteId: body.siteId, siteName: site.name, circuitId: null,
        scope: null, formats: ['txt'], options: deviceOptions, profileVersion: site.profileVersion, createdAt },
      'GENERATION_FAILED', 'Config output generation failed', []);
      res.status(500).json({ success: false, error: 'GENERATION_FAILED', code: 'GENERATION_FAILED', message: 'Config output generation failed', ...(generation ? { data: publicGeneration(generation) } : {}) });
    }
  });

  router.post('/installation', asyncHandler(async (req: express.Request, res: express.Response) => {
    // The old Runbooks dialog's options: a scope; for installation-custom its sections (or this app's layers); the
    // connections ticked, by ID.
    const body: unknown = req.body; const allowed = new Set(['siteId', 'scope', 'formats', 'layers', 'sections', 'connections', 'deviceId']);
    if (!ownObject(body) || Object.keys(body).some(key => !allowed.has(key)) || typeof body.siteId !== 'string' || typeof body.scope !== 'string' ||
      !isInstallationScope(body.scope) || !uniqueNonEmptyStringArray(body.formats) || body.formats.some(format => !formats.has(format)) ||
      (body.layers !== undefined && (!stringArray(body.layers) || body.layers.some(layer => !installationLayers.has(layer as InstallationLayer)))) ||
      (body.sections !== undefined && !uniqueNonEmptyStringArray(body.sections)) ||
      (body.connections !== undefined && !uniqueNonEmptyStringArray(body.connections))) {
      res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'Invalid installation output request' }); return;
    }
    const site = selectedSite(store, body.siteId);
    if (!site) { res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'siteId is not available or is archived' }); return; }
    const id = randomUUID(); const createdAt = new Date().toISOString(); const scope = body.scope as InstallationScope;
    const requested = formatOrder.filter(format => (body.formats as string[]).includes(format));
    const renderOptions: InstallationRunbookOptions = { scope, generatedAt: createdAt, secretAvailable,
      ...(body.layers === undefined ? {} : { layers: body.layers as InstallationLayer[] }),
      ...(body.sections === undefined ? {} : { sections: body.sections as string[] }),
      ...(body.connections === undefined ? {} : { connectionIds: body.connections as string[] }) };
    let options: Record<string, unknown> = { scope };
    try {
      const sections = resolveInstallationSections(renderOptions);
      options = { scope, layers: layersOf(sections), ...(body.sections === undefined ? {} : { sections }),
        ...(body.connections === undefined ? {} : { connectionIds: body.connections }) };
      const chosen = requestedSwitch(body);
      if (!chosen.ok) { invalidSwitch(res); return; }
      if (chosen.deviceId) options = { ...options, deviceId: chosen.deviceId };
      const view = recordPending({ id, kind: 'installation', siteId: body.siteId, circuitId: null, scope, formats: requested, options, createdAt,
        builder: (st, siteId) => installationViewBuilder(st, siteId, chosen.deviceId) });
      const rendered = renderInstallationRunbook(view, renderOptions); const files: OutputFileInput[] = [];
      if (requested.includes('html')) files.push({ id: randomUUID(), format: 'html', filename: rendered.fileName, content: Buffer.from(rendered.html) });
      if (requested.includes('pdf')) { const pdf = await installationPdfRenderer(view, { ...renderOptions, rendered }); files.push({ id: randomUUID(), format: 'pdf', filename: pdf.fileName, content: pdf.buffer }); }
      if (requested.includes('markdown')) files.push({ id: randomUUID(), format: 'markdown', filename: rendered.fileName.replace(/\.html$/, '.md'), content: Buffer.from(runbookMarkdown(rendered.html)) });
      const generation = finish(id, rendered.issues.length ? 'incomplete' : 'completed', rendered.issues, files);
      res.status(201).json({ success: true, data: publicGeneration(generation) });
    } catch (error) {
      if (storageFailure(error, res)) return;
      const domain = error instanceof InstallationRunbookError; const runtime = error instanceof InstallationRunbookPdfError;
      const code = domain ? error.code : runtime ? error.code : 'GENERATION_FAILED';
      const message = domain ? safeDomainMessage('installation', code) : runtime ? error.message : 'Installation output generation failed';
      const generation = retainFailure({ id, kind: 'installation', siteId: body.siteId, siteName: site.name, circuitId: null,
        scope, formats: requested, options, profileVersion: site.profileVersion, createdAt }, code, message, []);
      res.status(domain ? 400 : 500).json({ success: false, error: domain ? code : 'GENERATION_FAILED', code: domain ? code : 'GENERATION_FAILED', message, ...(generation ? { data: publicGeneration(generation) } : {}) });
    }
  }));

  router.post('/staging', asyncHandler(async (req: express.Request, res: express.Response) => {
    const body: unknown = req.body; const allowed = new Set(['siteId', 'scope', 'formats', 'sections', 'deviceId']);
    const invalid = !ownObject(body) || Object.keys(body).some(key => !allowed.has(key)) || typeof body.siteId !== 'string' || typeof body.scope !== 'string' ||
      !isStagingScope(body.scope) || !uniqueNonEmptyStringArray(body.formats) || body.formats.some(format => !formats.has(format)) ||
      (body.sections !== undefined && !uniqueNonEmptyStringArray(body.sections)) ||
      (body.scope === 'staging-custom') !== (body.sections !== undefined);
    if (invalid) { res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'Invalid staging output request' }); return; }
    const site = selectedSite(store, body.siteId as string);
    if (!site) { res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'The selected site is not available or is archived' }); return; }
    const id = randomUUID(); const createdAt = new Date().toISOString(); const scope = body.scope as StagingScope;
    const requested = formatOrder.filter(format => (body.formats as string[]).includes(format));
    const renderOptions: StagingRunbookOptions = { scope, generatedAt: createdAt, secretAvailable, ...(body.sections === undefined ? {} : { sections: body.sections as string[] }) };
    let options: Record<string, unknown> = { scope };
    try {
      options = { scope, sections: resolveStagingSections(renderOptions) };
      const chosen = requestedSwitch(body as Record<string, unknown>);
      if (!chosen.ok) { invalidSwitch(res); return; }
      const view = recordPending({ id, kind: 'staging', siteId: body.siteId as string, circuitId: null, scope, formats: requested,
        options: chosen.deviceId ? { ...options, deviceId: chosen.deviceId } : options, createdAt,
        builder: (st, siteId) => stagingViewBuilder(st, siteId, chosen.deviceId) });
      const rendered = renderStagingRunbook(view, renderOptions); const files: OutputFileInput[] = [];
      if (requested.includes('html')) files.push({ id: randomUUID(), format: 'html', filename: rendered.fileName, content: Buffer.from(rendered.html) });
      if (requested.includes('pdf')) { const pdf = await stagingPdfRenderer(view, { ...renderOptions, rendered }); files.push({ id: randomUUID(), format: 'pdf', filename: pdf.fileName, content: pdf.buffer }); }
      if (requested.includes('markdown')) files.push({ id: randomUUID(), format: 'markdown', filename: rendered.fileName.replace(/\.html$/, '.md'), content: Buffer.from(runbookMarkdown(rendered.html)) });
      const generation = finish(id, rendered.issues.length ? 'incomplete' : 'completed', rendered.issues, files);
      res.status(201).json({ success: true, data: publicGeneration(generation) });
    } catch (error) {
      if (storageFailure(error, res)) return;
      const domain = error instanceof StagingRunbookError; const runtime = error instanceof StagingRunbookPdfError;
      const code = domain ? error.code : runtime ? error.code : 'GENERATION_FAILED';
      const message = domain ? safeDomainMessage('staging', code) : runtime ? error.message : 'Staging output generation failed';
      const generation = retainFailure({ id, kind: 'staging', siteId: body.siteId as string, siteName: site.name, circuitId: null,
        scope, formats: requested, options, profileVersion: site.profileVersion, createdAt }, code, message, []);
      res.status(domain ? 400 : 500).json({ success: false, error: domain ? code : 'GENERATION_FAILED', code: domain ? code : 'GENERATION_FAILED', message, ...(generation ? { data: publicGeneration(generation) } : {}) });
    }
  }));

  router.post('/loa', asyncHandler(async (req: express.Request, res: express.Response) => {
    const request = parseLoaRequest(req.body);
    if (!request) { res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'Invalid LOA output request' }); return; }
    const snapshot = store.snapshot(); const site = snapshot.sites.find(candidate => candidate.id === request.siteId);
    const circuit = snapshot.circuits.find(candidate => candidate.id === request.circuitId);
    const archived = snapshot.archivedRecords.some(record => (record.kind === 'site' && record.id === request.siteId) || (record.kind === 'circuit' && record.id === request.circuitId));
    if (!site || !circuit || archived) { res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'The selected site and circuit are not available or are archived' }); return; }
    const id = randomUUID(); const createdAt = new Date().toISOString();
    const siteMetadata = selectedSite(store, request.siteId)!; const options = { circuitId: request.circuitId };
    try {
      const view = recordPending({ id, kind: 'loa', siteId: request.siteId, circuitId: request.circuitId, scope: null, formats: ['pdf'], options, createdAt, builder: loaViewBuilder });
      const rendered = renderLoa(view, { circuitId: request.circuitId, generatedAt: createdAt });
      const pdf = await loaPdfRenderer(view, { circuitId: request.circuitId, generatedAt: createdAt, rendered });
      const generation = finish(id, pdf.issues.length ? 'incomplete' : 'completed', pdf.issues,
        [{ id: randomUUID(), format: 'pdf', filename: pdf.fileName, content: pdf.buffer }]);
      res.status(201).json({ success: true, data: publicGeneration(generation) });
    } catch (error) {
      if (storageFailure(error, res)) return;
      const domain = error instanceof LoaError; const runtime = error instanceof LoaPdfError;
      const code = domain ? error.code : runtime ? error.code : 'GENERATION_FAILED';
      const message = domain ? safeDomainMessage('loa', code) : runtime ? error.message : 'LOA output generation failed';
      const issues = domain ? [...error.issues] : [];
      const generation = retainFailure({ id, kind: 'loa', siteId: request.siteId, siteName: siteMetadata.name,
        circuitId: request.circuitId, scope: null, formats: ['pdf'], options, profileVersion: siteMetadata.profileVersion, createdAt },
      code, message, issues);
      res.status(domain ? 400 : 500).json({ success: false, error: domain ? code : 'GENERATION_FAILED', code: domain ? code : 'GENERATION_FAILED', message: domain ? message : 'LOA output generation failed', ...(generation ? { data: publicGeneration(generation) } : {}) });
    }
  }));

  router.get('/', (req, res) => {
    const keys = Object.keys(req.query); const allowed = new Set(['siteId', 'limit', 'cursor']);
    const siteId = req.query.siteId; const rawLimit = req.query.limit; const cursor = req.query.cursor;
    const invalid = keys.some(key => !allowed.has(key)) || (siteId !== undefined && (typeof siteId !== 'string' || siteId.length === 0)) ||
      (cursor !== undefined && (typeof cursor !== 'string' || cursor.length === 0)) ||
      (rawLimit !== undefined && (typeof rawLimit !== 'string' || !/^(?:[1-9]|[1-9]\d|100)$/.test(rawLimit)));
    if (invalid) { res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'Invalid output history filter' }); return; }
    try {
      const page = store.outputGenerations(siteId as string | undefined, rawLimit === undefined ? 50 : Number(rawLimit), cursor as string | undefined);
      res.json({ success: true, data: { items: page.items.map(publicGeneration), nextCursor: page.nextCursor } });
    } catch (error) {
      if (error instanceof OutputHistoryInvalidRequestError) { res.status(400).json({ success: false, error: 'INVALID_REQUEST', code: 'INVALID_REQUEST', message: 'Invalid output history filter' }); return; }
      if (error instanceof OutputHistoryCorruptError) { corruptHistory(res); return; } throw error;
    }
  });
  router.get('/:generationId/source', (req, res) => {
    try {
      const generation = readGeneration(req.params.generationId, true);
      if (!generation) { generationNotFound(res); return; }
      if (!generation.source) { res.status(404).json({ success: false, error: 'SOURCE_NOT_CAPTURED', code: 'SOURCE_NOT_CAPTURED', message: 'Output source was not captured' }); return; }
      res.json({ success: true, data: { view: generation.source, options: generation.options, sha256: generation.sourceRevision,
        sourceVersion: generation.sourceVersion, templateVersion: generation.templateVersion, profileVersion: generation.profileVersion } });
    } catch (error) { if (error instanceof OutputHistoryCorruptError) { corruptHistory(res); return; } throw error; }
  });
  router.get('/:generationId', (req, res) => {
    try { const generation = readGeneration(req.params.generationId); if (!generation) { generationNotFound(res); return; } res.json({ success: true, data: publicGeneration(generation) }); }
    catch (error) { if (error instanceof OutputHistoryCorruptError) { corruptHistory(res); return; } throw error; }
  });
  router.get('/:generationId/files/:fileId', asyncHandler(async (req: express.Request, res: express.Response) => {
    try {
      const generation = readGeneration(req.params.generationId!, true);
      if (!generation) { generationNotFound(res); return; }
      const artifact = store.outputFile(req.params.generationId!, req.params.fileId!);
      if (!artifact) { artifactNotFound(res); return; }
      if (!store.outputFileIsIntact(artifact)) { res.status(500).json({ success: false, error: 'ARTIFACT_CORRUPT', code: 'ARTIFACT_CORRUPT', message: 'Generated artifact is corrupt' }); return; }
      const content = await withSecrets(generation, artifact);
      res.setHeader('Content-Type', artifact.mimeType); res.setHeader('Content-Disposition', `attachment; filename="${artifact.filename}"`);
      res.setHeader('Cache-Control', 'no-store');   // may hold live credentials
      res.setHeader('Content-Length', content.length); res.send(content);
    } catch (error) { if (error instanceof OutputHistoryCorruptError) { corruptHistory(res); return; } throw error; }
  }));
  router.delete('/:generationId/files/:fileId', (req, res) => {
    try {
      if (!readGeneration(req.params.generationId)) { generationNotFound(res); return; }
      const deleted = store.transaction(() => store.deleteOutputFile(req.params.generationId, req.params.fileId));
      if (!deleted) { artifactNotFound(res); return; }
      res.json({ success: true, data: { id: req.params.fileId } });
    } catch (error) { if (error instanceof OutputHistoryCorruptError) { corruptHistory(res); return; } throw error; }
  });

  return router;
}
