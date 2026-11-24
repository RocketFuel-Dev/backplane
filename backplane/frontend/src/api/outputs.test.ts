import { afterEach, expect, it, vi } from 'vitest'
import { deleteOutputFile, generateOutput, getOutputCapabilities, listOutputs, outputFileHref, readOutputSource, type OutputGeneration } from './outputs'

afterEach(() => { vi.unstubAllGlobals() })

const generation = { id: 'g 1', kind: 'config', siteId: 'site-a', siteName: 'Site A', formats: ['txt'], status: 'completed', createdAt: '2026-10-14T00:00:00.000Z', completedAt: '2026-10-14T00:00:01.000Z', issues: [], sourceVersion: 5, templateVersion: 'config@1', profileVersion: null, files: [{ id: 'f/1', format: 'txt', filename: '<config>.txt', mimeType: 'text/plain; charset=utf-8', size: 1, sha256: 'a'.repeat(64), url: '/api/outputs/g%201/files/f%2F1' }] } satisfies OutputGeneration
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } })
const withOwnProto = <T extends Record<string, unknown>>(value: T): T => JSON.parse(`{"__proto__":{"polluted":true},${JSON.stringify(value).slice(1)}`) as T
const capturedSource = { view: {}, options: {}, sha256: 'b'.repeat(64), sourceVersion: 5, templateVersion: 'config@1', profileVersion: null }

it('sends exact action-specific generation bodies', async () => {
  const fetcher = vi.fn().mockImplementation(() => Promise.resolve(ok(generation))); vi.stubGlobal('fetch', fetcher)
  await generateOutput({ kind: 'config', siteId: 'site-a' })
  await generateOutput({ kind: 'installation', siteId: 'site-a', scope: 'installation-custom', formats: ['pdf', 'html'], sections: ['patch-matrix-partial'], connections: ['connection-a'] })
  await generateOutput({ kind: 'staging', siteId: 'site-a', scope: 'staging-custom', formats: ['html'], sections: ['console-setup'] })
  await generateOutput({ kind: 'loa', siteId: 'site-a', circuitId: 'circuit-a' })
  expect(fetcher.mock.calls.map(call => JSON.parse(call[1].body))).toEqual([
    { siteId: 'site-a' },
    { siteId: 'site-a', scope: 'installation-custom', formats: ['pdf', 'html'], sections: ['patch-matrix-partial'], connections: ['connection-a'] },
    { siteId: 'site-a', scope: 'staging-custom', formats: ['html'], sections: ['console-setup'] },
    { siteId: 'site-a', circuitId: 'circuit-a', formats: ['pdf'] },
  ])
})

it('validates same-origin ID-bound file URLs and rejects hostile payloads', async () => {
  expect(outputFileHref(generation.files[0], generation.id)).toBe('/api/outputs/g%201/files/f%2F1')
  for (const url of ['javascript:alert(1)', 'https://evil.test/api/outputs/g%201/files/f%2F1', '/api/outputs/other/files/f%2F1', '/api/outputs/g%201/files/f%2F1?secret=x']) expect(() => outputFileHref({ ...generation.files[0], url }, generation.id)).toThrow('Output file is unavailable')
  const getter = Object.defineProperty({}, 'success', { get: () => { throw new Error('secret getter') } })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(getter) }))
  await expect(listOutputs('site-a')).rejects.toThrow('Output history is unavailable')
})

it('uses fixed failures, retains durable failed generation data, and exposes bounded page/source/delete calls', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, message: 'SQL secret', data: { ...generation, status: 'failed', files: [] } }), { status: 500 }))
    .mockResolvedValueOnce(ok({ items: [generation], nextCursor: 'next' }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, code: 'SOURCE_NOT_CAPTURED', message: '/private' }), { status: 404 }))
    .mockResolvedValueOnce(ok({ id: 'f/1' })))
  await expect(generateOutput({ kind: 'config', siteId: 'site-a' })).rejects.toMatchObject({ message: 'Config generation failed', generation: { status: 'failed' } })
  await expect(listOutputs('site-a', 'next')).resolves.toMatchObject({ nextCursor: 'next' })
  await expect(readOutputSource('g 1')).resolves.toBeNull()
  await expect(deleteOutputFile('g 1', 'f/1')).resolves.toBeUndefined()
})

it('binds output history items to the requested site', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ items: [{ ...generation, siteId: 'site-b' }], nextCursor: null })))
  await expect(listOutputs('site-a')).rejects.toThrow('Output history is unavailable')
})

it('accepts only complete v5 captured-source metadata', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(capturedSource)))
  await expect(readOutputSource('g 1')).resolves.toEqual({ sourceVersion: 5, templateVersion: 'config@1', profileVersion: null })

  const malformed = [
    { sourceVersion: 5, templateVersion: 'config@1', profileVersion: null },
    { ...capturedSource, sourceVersion: 4 },
    { ...capturedSource, view: [] },
    { ...capturedSource, options: null },
    { ...capturedSource, sha256: 'A'.repeat(64) },
    { ...capturedSource, sha256: 'b'.repeat(63) },
    { ...capturedSource, view: withOwnProto({ marker: true }) },
  ]
  for (const source of malformed) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(source)))
    await expect(readOutputSource('g 1')).rejects.toThrow('Output details are unavailable')
  }

  let getterCalls = 0
  const accessorView = Object.defineProperty({}, 'secret', { get: () => { getterCalls += 1; throw new Error('SECRET_SOURCE') }, enumerable: true })
  const hostileOptions = new Proxy({}, { ownKeys: () => { throw new Error('SECRET_PROXY') } })
  for (const source of [{ ...capturedSource, view: accessorView }, { ...capturedSource, options: hostileOptions }]) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true, data: source }) }))
    await expect(readOutputSource('g 1')).rejects.toThrow('Output details are unavailable')
  }
  expect(getterCalls).toBe(0)
})

it('binds capabilities to the requested site code case-insensitively', async () => {
  const data = { capabilityVersion: 1, outputViewVersion: 5, site: { id: 'site-a', code: 'AAA-1', name: '<Site>' }, switches: [{ id: 'sw-1', name: 'SW-A', configEligible: true }], config: { formats: ['txt'], eligible: true, blockers: [] }, installation: { formats: ['html', 'pdf', 'markdown'], sections: [], scopes: [], connections: [] }, staging: { formats: ['html', 'pdf', 'markdown'], sections: [], scopes: [] }, loa: { formats: ['pdf'], circuits: [] } }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(data)))
  await expect(getOutputCapabilities('aaa-1')).resolves.toEqual(data)

  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ ...data, site: { id: 'site-b', code: 'BBB-2', name: 'Site B' } })))
  await expect(getOutputCapabilities('AAA-1')).rejects.toThrow('Output options are unavailable')

  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ ...data, capabilityVersion: 2 })))
  await expect(getOutputCapabilities('AAA-1')).rejects.toThrow('Output options are unavailable')
})

it('fails closed on own __proto__ and inherited fields at every outputs boundary', async () => {
  const capabilities = { capabilityVersion: 1, outputViewVersion: 5, site: { id: 'site-a', code: 'AAA-1', name: 'Site A' }, config: { formats: ['txt'], eligible: true, blockers: [] }, installation: { formats: ['html', 'pdf', 'markdown'], sections: [], scopes: [], connections: [] }, staging: { formats: ['html', 'pdf', 'markdown'], sections: [], scopes: [] }, loa: { formats: ['pdf'], circuits: [] } }
  const inherited = (source: Record<string, unknown>, key: string) => {
    const own = { ...source }; const inheritedValue = own[key]; delete own[key]
    return Object.assign(Object.create({ [key]: inheritedValue }), own)
  }
  const cases: Array<{ call: () => Promise<unknown>; failure: string; payload: unknown }> = [
    { call: () => listOutputs('site-a'), failure: 'Output history is unavailable', payload: withOwnProto({ success: true, data: { items: [], nextCursor: null } }) },
    { call: () => getOutputCapabilities('AAA-1'), failure: 'Output options are unavailable', payload: { success: true, data: withOwnProto(capabilities) } },
    { call: () => listOutputs('site-a'), failure: 'Output history is unavailable', payload: { success: true, data: { items: [withOwnProto(generation)], nextCursor: null } } },
    { call: () => listOutputs('site-a'), failure: 'Output history is unavailable', payload: { success: true, data: { items: [{ ...generation, files: [withOwnProto(generation.files[0])] }], nextCursor: null } } },
    { call: () => listOutputs('site-a'), failure: 'Output history is unavailable', payload: { success: true, data: { items: [{ ...generation, issues: [withOwnProto({ category: 'missing-data', field: 'site.name', message: 'missing' })] }], nextCursor: null } } },
    { call: () => listOutputs('site-a'), failure: 'Output history is unavailable', payload: inherited({ success: true, data: { items: [], nextCursor: null } }, 'success') },
    { call: () => getOutputCapabilities('AAA-1'), failure: 'Output options are unavailable', payload: { success: true, data: inherited(capabilities, 'capabilityVersion') } },
    { call: () => getOutputCapabilities('AAA-1'), failure: 'Output options are unavailable', payload: { success: true, data: { ...capabilities, site: inherited(capabilities.site, 'name') } } },
    { call: () => listOutputs('site-a'), failure: 'Output history is unavailable', payload: { success: true, data: { items: [inherited(generation, 'id')], nextCursor: null } } },
    { call: () => listOutputs('site-a'), failure: 'Output history is unavailable', payload: { success: true, data: { items: [{ ...generation, files: [inherited(generation.files[0], 'id')] }], nextCursor: null } } },
    { call: () => listOutputs('site-a'), failure: 'Output history is unavailable', payload: { success: true, data: { items: [{ ...generation, issues: [inherited({ category: 'missing-data', field: 'site.name', message: 'missing' }, 'category')] }], nextCursor: null } } },
  ]
  for (const item of cases) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => item.payload }))
    await expect(item.call()).rejects.toThrow(item.failure)
  }
})

it('accepts only canonical exact non-LOA issue objects', async () => {
  const categories = ['missing-data', 'path-diagnostic', 'missing-value', 'secret-placeholder', 'missing-secret']
  const canonicalIssues = categories.map(category => ({ category, field: 'site.name', message: `${category} message` }))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ items: [{ ...generation, issues: canonicalIssues }], nextCursor: null })))
  await expect(listOutputs('site-a')).resolves.toMatchObject({ items: [{ issues: canonicalIssues }] })

  const malformedIssues: unknown[] = [
    { category: 'attacker-defined', field: 'site.name', message: 'bad category' },
    { category: 'missing-data', field: 'site.name', message: 'extra key', secret: 'do not expose' },
    { category: 'missing-data', field: 'site.name' },
    { category: 'missing-data', field: 7, message: 'wrong type' },
    Object.defineProperty({ category: 'missing-data', field: 'site.name' }, 'message', { get: () => { throw new Error('SECRET_ISSUE') }, enumerable: true }),
  ]
  for (const issue of malformedIssues) {
    const payload = { success: true, data: { items: [{ ...generation, issues: [issue] }], nextCursor: null } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => payload }))
    await expect(listOutputs('site-a')).rejects.toThrow('Output history is unavailable')
  }
})

it('never evaluates hostile array accessors, iterators, or object coercions and contains proxy failures', async () => {
  let getterCalls = 0; let iteratorCalls = 0; let coercionCalls = 0
  const accessorItems: unknown[] = []; Object.defineProperty(accessorItems, '0', { get: () => { getterCalls += 1; throw new Error('SECRET_SLOT') }, configurable: true }); Object.defineProperty(accessorItems, 'length', { value: 1 })
  const iteratorItems = [generation]; Object.defineProperty(iteratorItems, Symbol.iterator, { value: () => { iteratorCalls += 1; throw new Error('SECRET_ITERATOR') } })
  const coercion = { toString: () => { coercionCalls += 1; throw new Error('SECRET_COERCION') } }
  const descriptorProxy = new Proxy({}, { ownKeys: () => ['items'], getOwnPropertyDescriptor: () => { throw new Error('SECRET_DESCRIPTOR') } })
  const payloads = [
    { success: true, data: { items: accessorItems, nextCursor: null } },
    { success: true, data: { items: iteratorItems, nextCursor: null } },
    { success: true, data: { items: [{ ...generation, kind: coercion }], nextCursor: null } },
    { success: true, data: { items: [{ ...generation, files: [{ ...generation.files[0], format: coercion }] }], nextCursor: null } },
    { success: true, data: { items: [{ ...generation, files: [{ ...generation.files[0], sha256: coercion }] }], nextCursor: null } },
    { success: true, data: descriptorProxy },
    new Proxy({}, { ownKeys: () => { throw new Error('SECRET_PROXY') } }),
  ]
  for (const payload of payloads) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => payload }))
    await expect(listOutputs('site-a')).rejects.toThrow('Output history is unavailable')
  }
  expect({ getterCalls, iteratorCalls, coercionCalls }).toEqual({ getterCalls: 0, iteratorCalls: 0, coercionCalls: 0 })
})

it('accepts durable LOA blocker strings without rejecting healthy history siblings', async () => {
  const failedLoa = { ...generation, id: 'loa-failed', kind: 'loa', formats: ['pdf'], status: 'failed', circuitId: 'circuit-a', completedAt: '2026-10-14T00:00:01.000Z', issues: ['Circuit reference is required'], files: [], templateVersion: 'loa@1', error: { code: 'LOA_BLOCKED', message: 'LOA cannot be generated for the selected circuit' } }
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, data: failedLoa }), { status: 400 }))
    .mockResolvedValueOnce(ok({ items: [generation, failedLoa], nextCursor: null })))
  await expect(generateOutput({ kind: 'loa', siteId: 'site-a', circuitId: 'circuit-a' })).rejects.toMatchObject({ message: 'LOA generation failed', generation: { id: 'loa-failed', issues: ['Circuit reference is required'] } })
  await expect(listOutputs('site-a')).resolves.toMatchObject({ items: [{ id: 'g 1' }, { id: 'loa-failed', issues: ['Circuit reference is required'] }] })
})
