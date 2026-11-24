import { afterEach, expect, it, vi } from 'vitest'
import { getDIAConfig, getDIASuggestions, updateDIAConfig, validateDIAConfig } from './diaConfig'

afterEach(() => { vi.unstubAllGlobals() })

it.each([
  ['get', () => getDIAConfig('test')],
  ['suggestions', () => getDIASuggestions('test')],
  ['validate', () => validateDIAConfig('test', {})],
  ['update', () => updateDIAConfig('test', 'connection', { ip_address: '', gateway: '', provider: '', circuit_id: '', access_control: false, dns_servers: [], extra_prefixes: [] })],
] as const)('rejects missing payload for %s', async (_name, request) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true }))))
  await expect(request()).rejects.toThrow(/Failed to/)
})

it('returns the successful DIA payload', async () => {
  const data = { siteId: 'test', siteName: 'Test', diaConnections: [], hasDiaConnections: false }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, data }))))
  await expect(getDIAConfig('test')).resolves.toEqual(data)
})
