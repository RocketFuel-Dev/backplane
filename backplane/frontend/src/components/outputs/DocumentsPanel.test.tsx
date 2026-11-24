import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { buildInstallationRequest, deletionDialogReducer, documentTypeGridClassName, generationIssueText, generationSourceLabel, installationConnectionMode, restoreDeleteTrigger } from './DocumentsPanel'

it('keeps document type controls in one column below the medium breakpoint', () => {
  expect(documentTypeGridClassName).toContain('md:grid-cols-2')
  expect(documentTypeGridClassName).not.toContain('sm:grid-cols-2')
  expect(documentTypeGridClassName).toContain('lg:grid-cols-4')
})

it('asks for connections for patching scopes, and for Custom only when a chosen section needs them', () => {
  const needs = (section: string) => section === 'patch-matrix-partial'
  expect(installationConnectionMode('by-section', ['rack-diagram'], needs)).toBe('none')
  expect(installationConnectionMode('by-section', ['rack-diagram', 'patch-matrix-partial'], needs)).toBe('one-or-more')
  expect(installationConnectionMode('one-or-more', [], needs)).toBe('one-or-more')
  expect(installationConnectionMode('none', ['patch-matrix-partial'], needs)).toBe('none')
  expect(buildInstallationRequest('site-a', 'installation-custom', ['html'], ['rack-diagram'], ['connection-a'], 'none')).toEqual({ kind: 'installation', siteId: 'site-a', scope: 'installation-custom', formats: ['html'], sections: ['rack-diagram'] })
  expect(buildInstallationRequest('site-a', 'installation-custom', ['pdf', 'markdown'], ['patch-matrix-partial'], ['connection-a'], 'one-or-more')).toEqual({ kind: 'installation', siteId: 'site-a', scope: 'installation-custom', formats: ['pdf', 'markdown'], sections: ['patch-matrix-partial'], connections: ['connection-a'] })
  expect(buildInstallationRequest('site-a', 'patching', ['pdf'], [], ['connection-a'], 'one-or-more')).toEqual({ kind: 'installation', siteId: 'site-a', scope: 'patching', formats: ['pdf'], connections: ['connection-a'] })
})

it('keeps deletion failure in the dialog for retry and clears it on cancel', () => {
  const target = { generationId: 'g-1', file: { id: 'f-1', format: 'pdf' as const, filename: 'runbook.pdf', mimeType: 'application/pdf', size: 1, sha256: 'a'.repeat(64), url: '/api/outputs/g-1/files/f-1' } }
  const opened = deletionDialogReducer({ target: null, error: null, focusRequest: 0 }, { type: 'open', target })
  const failed = deletionDialogReducer(opened, { type: 'failure' })
  expect(failed).toMatchObject({ target, error: 'The file could not be deleted.', focusRequest: 1 })
  expect(deletionDialogReducer(failed, { type: 'retry' })).toMatchObject({ target, error: null, focusRequest: 1 })
  expect(deletionDialogReducer(failed, { type: 'cancel' })).toEqual({ target: null, error: null, focusRequest: 1 })
})

it('uses actual capture availability instead of source format version for failed history', () => {
  expect(generationSourceLabel(5, null)).toBe('Source not captured')
  expect(generationSourceLabel(5, 5)).toBe('Source v5')
  expect(generationSourceLabel(5, 'loading')).toBe('Checking source…')
  expect(generationSourceLabel(5, 'unavailable')).toBe('Source availability unavailable')
})

it('returns focus to the exact connected delete opener only after a non-destructive close', () => {
  const first = { isConnected: true, focus: vi.fn() }
  const second = { isConnected: true, focus: vi.fn() }
  const disconnected = { isConnected: false, focus: vi.fn() }

  expect(restoreDeleteTrigger(second, false)).toBe(true)
  expect(first.focus).not.toHaveBeenCalled()
  expect(second.focus).toHaveBeenCalledOnce()
  expect(restoreDeleteTrigger(disconnected, false)).toBe(false)
  expect(disconnected.focus).not.toHaveBeenCalled()
  expect(restoreDeleteTrigger(second, true)).toBe(false)
  expect(second.focus).toHaveBeenCalledOnce()
})

it('renders LOA blocker strings and canonical issues as plain text', () => {
  expect(renderToStaticMarkup(<span>{generationIssueText('Circuit <script>alert(1)</script>')}</span>)).toContain('Circuit &lt;script&gt;alert(1)&lt;/script&gt;')
  expect(generationIssueText({ category: 'missing-data', field: 'site.name', message: 'Site name missing' })).toBe('Site name missing')
})