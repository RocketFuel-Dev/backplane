import { afterEach, expect, it, vi } from 'vitest'
import { updateDIAConfig, validateDIAConfig } from './diaConfig'

afterEach(() => { vi.unstubAllGlobals() })

it.each([
  ['validate', () => validateDIAConfig('test', {})],
  ['update', () => updateDIAConfig('test', 'connection', { ip_address: '', gateway: '', provider: '', circuit_id: '', access_control: false, dns_servers: [], extra_prefixes: [] })],
] as const)('rejects missing payload for %s', async (_name, request) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true }))))
  await expect(request()).rejects.toThrow(/Failed to/)
})

it('returns the check result', async () => {
  const data = { valid: true, errors: [], warnings: [] }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, data }))))
  await expect(validateDIAConfig('test', {})).resolves.toEqual(data)
})
