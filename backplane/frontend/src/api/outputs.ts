export type OutputKind = 'config' | 'installation' | 'staging' | 'loa'
export type OutputStatus = 'pending' | 'completed' | 'incomplete' | 'failed'
export type OutputFormat = 'txt' | 'html' | 'pdf' | 'markdown'
export type OutputIssueCategory = 'missing-data' | 'path-diagnostic' | 'missing-value' | 'secret-placeholder' | 'missing-secret'

export interface OutputFile { id: string; format: OutputFormat; filename: string; mimeType: string; size: number; sha256: string; url: string }
export interface OutputObjectIssue { category: OutputIssueCategory; field: string; message: string }
export type OutputIssue = OutputObjectIssue | string
export interface OutputGeneration {
  id: string; kind: OutputKind; siteId: string; siteName: string; circuitId?: string; scope?: string
  formats: OutputFormat[]; status: OutputStatus; createdAt: string; completedAt: string | null
  issues: OutputIssue[]; sourceVersion: number | null; templateVersion: string; profileVersion: string | null
  error?: { code: string; message: string }; files: OutputFile[]; layers?: string[]; sections?: string[]
}
export interface OutputPage { items: OutputGeneration[]; nextCursor: string | null }
export interface CapabilityChoice { id: string; label: string; eligible: boolean; blockers: string[] }
export type RunbookFormat = 'html' | 'pdf' | 'markdown'
/** How a scope picks connections: never, always (one or more), or when a chosen section needs them. */
export type ConnectionSelection = 'none' | 'one-or-more' | 'by-section'
export interface OutputCapabilities {
  capabilityVersion: 1; outputViewVersion: 5; site: { id: string; code: string; name: string }
  /** The site's switches: each document is about one of them. */
  switches: { id: string; name: string; configEligible: boolean }[]
  config: { formats: ['txt']; eligible: boolean; blockers: string[] }
  installation: { formats: RunbookFormat[]; sections: (CapabilityChoice & { requiresConnections: boolean })[]; scopes: (CapabilityChoice & { connectionSelection: ConnectionSelection })[]; connections: (CapabilityChoice & { type: string; state: string })[] }
  staging: { formats: RunbookFormat[]; sections: CapabilityChoice[]; scopes: CapabilityChoice[] }
  loa: { formats: ['pdf']; circuits: (CapabilityChoice & { code: string | null })[] }
}
export type GenerateRequest =
  // deviceId: the switch the document is about, when the site has several (the site's switch otherwise).
  | { kind: 'config'; siteId: string; deviceId?: string }
  | { kind: 'installation'; siteId: string; scope: string; formats: RunbookFormat[]; sections?: string[]; connections?: string[]; deviceId?: string }
  | { kind: 'staging'; siteId: string; scope: string; formats: RunbookFormat[]; sections?: string[]; deviceId?: string }
  | { kind: 'loa'; siteId: string; circuitId: string }

export class OutputsError extends Error {
  constructor(message: string, public readonly generation: OutputGeneration | null = null) { super(message); this.name = 'OutputsError' }
}

const knownErrors = new WeakSet<object>()
const failureError = (message: string, generation: OutputGeneration | null = null): OutputsError => {
  const error = new OutputsError(message, generation); knownErrors.add(error); return error
}
const contain = async <T>(failure: string, action: () => Promise<T>): Promise<T> => {
  try { return await action() }
  catch (error) {
    if (error !== null && typeof error === 'object' && knownErrors.has(error)) throw error
    throw failureError(failure)
  }
}

const ownRecord = (value: unknown): Record<string, unknown> | null => {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return null
    const descriptors = Object.getOwnPropertyDescriptors(value); const keys = Reflect.ownKeys(descriptors)
    const result = Object.create(null) as Record<string, unknown>
    for (const key of keys) {
      if (typeof key !== 'string' || key === '__proto__') return null
      const descriptor = descriptors[key]
      if (!descriptor || !('value' in descriptor)) return null
      Object.defineProperty(result, key, { value: descriptor.value, enumerable: true, configurable: true, writable: true })
    }
    return result
  } catch { return null }
}

const descriptorArray = (value: unknown): unknown[] | null => {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null
    const descriptors = Object.getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor>; const keys = Reflect.ownKeys(descriptors); const lengthDescriptor = descriptors.length
    if (!lengthDescriptor || !('value' in lengthDescriptor) || typeof lengthDescriptor.value !== 'number') return null
    const length = lengthDescriptor.value
    if (!Number.isSafeInteger(length) || length < 0 || length > 10_000 || keys.length !== length + 1) return null
    const result: unknown[] = []
    for (let index = 0; index < length; index += 1) {
      const descriptor = descriptors[index]
      if (!descriptor || !('value' in descriptor)) return null
      result.push(descriptor.value)
    }
    if (keys.some(key => typeof key !== 'string' || (key !== 'length' && !/^(0|[1-9]\d*)$/.test(key)))) return null
    return result
  } catch { return null }
}
const strings = (value: unknown): string[] | null => {
  const values = descriptorArray(value); if (!values) return null
  for (const item of values) if (typeof item !== 'string') return null
  return values as string[]
}
const text = (value: unknown): string | null => typeof value === 'string' && value.length > 0 ? value : null
const bool = (value: unknown): boolean | null => typeof value === 'boolean' ? value : null
const tuple = (value: unknown, expected: readonly string[]): boolean => {
  const values = strings(value); if (!values || values.length !== expected.length) return false
  for (let index = 0; index < expected.length; index += 1) if (values[index] !== expected[index]) return false
  return true
}
const formats = (value: unknown): OutputFormat[] | null => {
  const values = strings(value); if (!values) return null
  for (const item of values) if (item !== 'txt' && item !== 'html' && item !== 'pdf' && item !== 'markdown') return null
  return values as OutputFormat[]
}
const runbookFormats = (value: unknown): RunbookFormat[] | null => {
  const values = strings(value); if (!values || values.length === 0) return null
  for (const item of values) if (item !== 'html' && item !== 'pdf' && item !== 'markdown') return null
  return values as RunbookFormat[]
}
const oneOf = <T extends string>(value: unknown, choices: readonly T[]): value is T => {
  if (typeof value !== 'string') return false
  for (const choice of choices) if (value === choice) return true
  return false
}

const parseChoice = (value: unknown): CapabilityChoice | null => {
  const item = ownRecord(value); if (!item) return null
  const blockers = strings(item.blockers); const eligible = bool(item.eligible)
  return text(item.id) && text(item.label) && blockers && eligible !== null ? { id: item.id as string, label: item.label as string, blockers, eligible } : null
}
const parseChoices = (value: unknown): CapabilityChoice[] | null => {
  const values = descriptorArray(value); if (!values) return null
  const result: CapabilityChoice[] = []
  for (const item of values) { const parsed = parseChoice(item); if (!parsed) return null; result.push(parsed) }
  return result
}

const parseGeneration = (value: unknown): OutputGeneration | null => {
  try {
    const item = ownRecord(value); if (!item) return null
    const kind = item.kind; const status = item.status
    if (!oneOf(kind, ['config', 'installation', 'staging', 'loa']) || !oneOf(status, ['pending', 'completed', 'incomplete', 'failed'])) return null
    const outputFormats = formats(item.formats); const rawFiles = descriptorArray(item.files); const rawIssues = descriptorArray(item.issues)
    if (!text(item.id) || !text(item.siteId) || !text(item.siteName) || !outputFormats || !text(item.createdAt) ||
        !(item.completedAt === null || text(item.completedAt)) || !rawFiles || !rawIssues || typeof item.templateVersion !== 'string' ||
        !(item.sourceVersion === null || typeof item.sourceVersion === 'number') || !(item.profileVersion === null || typeof item.profileVersion === 'string')) return null
    const files: OutputFile[] = []
    for (const raw of rawFiles) {
      const file = ownRecord(raw); if (!file || !oneOf(file.format, ['txt', 'html', 'pdf', 'markdown']) || !text(file.id) || !text(file.filename) || !text(file.mimeType) ||
        !Number.isSafeInteger(file.size) || (file.size as number) < 0 || typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256) || !text(file.url)) return null
      files.push({ id: file.id as string, format: file.format, filename: file.filename as string, mimeType: file.mimeType as string, size: file.size as number, sha256: file.sha256, url: file.url as string })
    }
    const issues: OutputIssue[] = []
    for (const raw of rawIssues) {
      if (kind === 'loa') { if (typeof raw !== 'string') return null; issues.push(raw); continue }
      const issue = ownRecord(raw)
      if (!issue || Object.keys(issue).length !== 3 || !Object.prototype.hasOwnProperty.call(issue, 'category') || !Object.prototype.hasOwnProperty.call(issue, 'field') || !Object.prototype.hasOwnProperty.call(issue, 'message') ||
        !oneOf(issue.category, ['missing-data', 'path-diagnostic', 'missing-value', 'secret-placeholder', 'missing-secret']) || typeof issue.field !== 'string' || typeof issue.message !== 'string') return null
      issues.push({ category: issue.category, field: issue.field, message: issue.message })
    }
    let error: { code: string; message: string } | undefined
    if (Object.prototype.hasOwnProperty.call(item, 'error')) {
      const parsed = ownRecord(item.error); if (!parsed || !text(parsed.code) || !text(parsed.message)) return null
      error = { code: parsed.code as string, message: parsed.message as string }
    }
    const layers = Object.prototype.hasOwnProperty.call(item, 'layers') ? strings(item.layers) : undefined
    const sections = Object.prototype.hasOwnProperty.call(item, 'sections') ? strings(item.sections) : undefined
    if (layers === null || sections === null) return null
    return { id: item.id as string, kind, siteId: item.siteId as string, siteName: item.siteName as string,
      ...(typeof item.circuitId === 'string' ? { circuitId: item.circuitId } : {}), ...(typeof item.scope === 'string' ? { scope: item.scope } : {}),
      formats: outputFormats, status, createdAt: item.createdAt as string, completedAt: item.completedAt as string | null,
      issues, sourceVersion: item.sourceVersion as number | null, templateVersion: item.templateVersion as string,
      profileVersion: item.profileVersion as string | null, ...(error ? { error } : {}), files,
      ...(layers ? { layers } : {}), ...(sections ? { sections } : {}) }
  } catch { return null }
}

const parseCapabilities = (value: unknown): OutputCapabilities | null => {
  try {
    const root = ownRecord(value); if (!root) return null
    const site = ownRecord(root.site); const config = ownRecord(root.config); const installation = ownRecord(root.installation); const staging = ownRecord(root.staging); const loa = ownRecord(root.loa)
    if (root.capabilityVersion !== 1 || root.outputViewVersion !== 5 || !site || !text(site.id) || !text(site.code) || !text(site.name) || !config || !installation || !staging || !loa) return null
    const configBlockers = strings(config.blockers); const configEligible = bool(config.eligible)
    const rawSections = descriptorArray(installation.sections); const rawScopes = descriptorArray(installation.scopes); const rawConnections = descriptorArray(installation.connections)
    const sections = parseChoices(staging.sections); const stagingScopes = parseChoices(staging.scopes); const circuits = parseChoices(loa.circuits); const rawCircuits = descriptorArray(loa.circuits)
    const installationFormats = runbookFormats(installation.formats); const stagingFormats = runbookFormats(staging.formats)
    if (!configBlockers || configEligible === null || !tuple(config.formats, ['txt']) || !installationFormats || !rawSections || !rawScopes || !rawConnections || !stagingFormats || !sections || !stagingScopes || !tuple(loa.formats, ['pdf']) || !circuits || !rawCircuits) return null
    const installationSections: OutputCapabilities['installation']['sections'] = []
    for (const raw of rawSections) {
      const base = parseChoice(raw); const needs = bool(ownRecord(raw)?.requiresConnections)
      if (!base || needs === null) return null
      installationSections.push({ ...base, requiresConnections: needs })
    }
    const scopes: OutputCapabilities['installation']['scopes'] = []
    for (const raw of rawScopes) {
      const base = parseChoice(raw); const mode = ownRecord(raw)?.connectionSelection
      if (!base || !oneOf(mode, ['none', 'one-or-more', 'by-section'])) return null
      scopes.push({ ...base, connectionSelection: mode })
    }
    const connections: OutputCapabilities['installation']['connections'] = []
    for (const raw of rawConnections) {
      const base = parseChoice(raw); const item = ownRecord(raw)
      if (!base || !item || !text(item.type) || !text(item.state)) return null
      connections.push({ ...base, type: item.type as string, state: item.state as string })
    }
    const parsedCircuits: OutputCapabilities['loa']['circuits'] = []
    for (let index = 0; index < rawCircuits.length; index += 1) {
      const item = ownRecord(rawCircuits[index]); const base = circuits[index]
      if (!base || !item || !(item.code === null || typeof item.code === 'string')) return null
      parsedCircuits.push({ ...base, code: item.code as string | null })
    }
    const switches: OutputCapabilities['switches'] = []
    for (const raw of Array.isArray(root.switches) ? root.switches as unknown[] : []) {
      const item = ownRecord(raw)
      if (!item || !text(item.id) || !text(item.name) || typeof item.configEligible !== 'boolean') return null
      switches.push({ id: item.id as string, name: item.name as string, configEligible: item.configEligible })
    }
    return { capabilityVersion: 1, outputViewVersion: 5, site: { id: site.id as string, code: site.code as string, name: site.name as string }, switches, config: { formats: ['txt'], eligible: configEligible, blockers: configBlockers },
      installation: { formats: installationFormats, sections: installationSections, scopes, connections },
      staging: { formats: stagingFormats, sections, scopes: stagingScopes }, loa: { formats: ['pdf'], circuits: parsedCircuits } }
  } catch { return null }
}

const json = async (response: Response): Promise<Record<string, unknown> | null> => {
  try { return ownRecord(await response.json()) } catch { return null }
}
const request = async (url: string, init: RequestInit | undefined, failure: string): Promise<Record<string, unknown>> => {
  let response: Response
  try { response = await fetch(url, init) } catch { throw failureError(failure) }
  const envelope = await json(response); const data = envelope && ownRecord(envelope.data)
  if (!response.ok || envelope?.success !== true || !data) {
    const durable = envelope && Object.prototype.hasOwnProperty.call(envelope, 'data') ? parseGeneration(envelope.data) : null
    throw failureError(failure, durable)
  }
  return data
}

export async function getOutputCapabilities(siteCode: string, deviceId?: string): Promise<OutputCapabilities> {
  const failure = 'Output options are unavailable'
  return contain(failure, async () => {
    const data = await request(`/api/outputs/capabilities?siteCode=${encodeURIComponent(siteCode)}${deviceId ? `&deviceId=${encodeURIComponent(deviceId)}` : ''}`, undefined, failure)
    const parsed = parseCapabilities(data)
    if (!parsed || parsed.site.code.toLocaleLowerCase() !== siteCode.toLocaleLowerCase()) throw failureError(failure)
    return parsed
  })
}
export async function listOutputs(siteId: string, cursor?: string): Promise<OutputPage> {
  const failure = 'Output history is unavailable'
  return contain(failure, async () => {
    const query = new URLSearchParams({ siteId, limit: '20' }); if (cursor) query.set('cursor', cursor)
    const data = await request(`/api/outputs?${query}`, undefined, failure); const items = descriptorArray(data.items); const nextCursor = data.nextCursor
    if (!items || !(nextCursor === null || typeof nextCursor === 'string')) throw failureError(failure)
    const parsed: OutputGeneration[] = []
    for (const item of items) { const generation = parseGeneration(item); if (!generation || generation.siteId !== siteId) throw failureError(failure); parsed.push(generation) }
    return { items: parsed, nextCursor }
  })
}
export async function generateOutput(input: GenerateRequest): Promise<OutputGeneration> {
  const failure = input.kind === 'config' ? 'Config generation failed' : input.kind === 'installation' ? 'Installation runbook generation failed' : input.kind === 'staging' ? 'Staging runbook generation failed' : 'LOA generation failed'
  return contain(failure, async () => {
    const device = input.kind !== 'loa' && input.deviceId ? { deviceId: input.deviceId } : {}
    const body = input.kind === 'config' ? { siteId: input.siteId, ...device }
      : input.kind === 'loa' ? { siteId: input.siteId, circuitId: input.circuitId, formats: ['pdf'] }
        : input.kind === 'installation' ? { siteId: input.siteId, scope: input.scope, formats: input.formats, ...(input.sections ? { sections: input.sections } : {}), ...(input.connections ? { connections: input.connections } : {}), ...device }
          : { siteId: input.siteId, scope: input.scope, formats: input.formats, ...(input.sections ? { sections: input.sections } : {}), ...device }
    const data = await request(`/api/outputs/${input.kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, failure)
    const parsed = parseGeneration(data); if (!parsed) throw failureError(failure); return parsed
  })
}
export async function deleteOutputFile(generationId: string, fileId: string): Promise<void> {
  const failure = 'The file could not be deleted'
  return contain(failure, async () => { await request(`/api/outputs/${encodeURIComponent(generationId)}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' }, failure) })
}
export async function readOutputSource(generationId: string): Promise<{ sourceVersion: number; templateVersion: string; profileVersion: string | null } | null> {
  const failure = 'Output details are unavailable'
  return contain(failure, async () => {
    let response: Response; try { response = await fetch(`/api/outputs/${encodeURIComponent(generationId)}/source`) } catch { throw failureError(failure) }
    const envelope = await json(response)
    if (response.status === 404 && envelope?.code === 'SOURCE_NOT_CAPTURED') return null
    const data = envelope && ownRecord(envelope.data); const view = data && ownRecord(data.view); const options = data && ownRecord(data.options)
    if (!response.ok || envelope?.success !== true || !data || data.sourceVersion !== 5 || !view || !options || typeof data.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(data.sha256) || typeof data.templateVersion !== 'string' || !(data.profileVersion === null || typeof data.profileVersion === 'string')) throw failureError(failure)
    return { sourceVersion: data.sourceVersion, templateVersion: data.templateVersion, profileVersion: data.profileVersion as string | null }
  })
}
export function outputFileHref(file: OutputFile, generationId: string): string {
  const expected = `/api/outputs/${encodeURIComponent(generationId)}/files/${encodeURIComponent(file.id)}`
  if (file.url !== expected) throw failureError('Output file is unavailable')
  return expected
}
