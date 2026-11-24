import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Download, FileText, Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { deleteOutputFile, generateOutput, getOutputCapabilities, listOutputs, outputFileHref, OutputsError, readOutputSource, type ConnectionSelection, type GenerateRequest, type OutputFile, type OutputGeneration, type OutputIssue, type RunbookFormat } from '@/api/outputs'

const kinds: Record<OutputGeneration['kind'], string> = { config: 'Production config', installation: 'Installation runbook', staging: 'Staging runbook', loa: 'Letter of authorization' }
export const documentTypeGridClassName = 'grid gap-3 md:grid-cols-2 lg:grid-cols-4'
const formatDate = (value: string) => { const date = new Date(value); return Number.isNaN(date.valueOf()) ? 'Date unavailable' : date.toLocaleString() }
const Toggle = ({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) => (
  <label className="flex min-w-0 items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} /><span className="break-words">{label}</span></label>
)
const Blockers = ({ values }: { values: string[] }) => values.length ? <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">{values.map(value => <li key={value}>{value}</li>)}</ul> : null

type ConnectionMode = 'none' | 'one-or-more'
/** Connections are picked for scopes that patch, and for Custom when a chosen section needs them. */
export const installationConnectionMode = (selection: ConnectionSelection, sections: string[], needsConnections: (section: string) => boolean): ConnectionMode =>
  selection === 'one-or-more' || (selection === 'by-section' && sections.some(needsConnections)) ? 'one-or-more' : 'none'
export const buildInstallationRequest = (siteId: string, scope: string, formats: RunbookFormat[], sections: string[], connections: string[], mode: ConnectionMode): GenerateRequest => ({
  kind: 'installation', siteId, scope, formats,
  ...(scope === 'installation-custom' ? { sections } : {}),
  ...(mode === 'none' ? {} : { connections }),
})
const formatLabels: Record<RunbookFormat, string> = { html: 'HTML', pdf: 'PDF', markdown: 'Markdown' }
export const generationIssueText = (issue: OutputIssue): string => typeof issue === 'string' ? issue : issue.message
type SourceAvailability = number | null | 'loading' | 'unavailable'
export const generationSourceLabel = (sourceVersion: number | null, availability: SourceAvailability = sourceVersion ?? 'unavailable'): string =>
  availability === null ? 'Source not captured' : availability === 'loading' ? 'Checking source…' : availability === 'unavailable' ? 'Source availability unavailable' : `Source v${availability}`

type DeleteTarget = { generationId: string; file: OutputFile }
export interface DeletionDialogState { target: DeleteTarget | null; error: string | null; focusRequest: number }
export type DeletionDialogAction = { type: 'open'; target: DeleteTarget } | { type: 'retry' } | { type: 'failure' } | { type: 'success' } | { type: 'cancel' }
export const deletionDialogReducer = (state: DeletionDialogState, action: DeletionDialogAction): DeletionDialogState => {
  if (action.type === 'open') return { target: action.target, error: null, focusRequest: state.focusRequest }
  if (action.type === 'failure') return { ...state, error: 'The file could not be deleted.', focusRequest: state.focusRequest + 1 }
  if (action.type === 'retry') return { ...state, error: null }
  return { target: null, error: null, focusRequest: state.focusRequest }
}
type FocusableDeleteTrigger = { isConnected: boolean; focus: () => void }
export const restoreDeleteTrigger = (trigger: FocusableDeleteTrigger | null, destructive: boolean): boolean => {
  if (destructive || !trigger?.isConnected) return false
  trigger.focus()
  return true
}

export function DocumentsPanel({ siteCode }: { siteCode: string }) {
  const queryClient = useQueryClient()
  // The switch the documents are about, when the site has several ('' for the site's switch).
  const [switchId, setSwitchId] = useState('')
  const capabilities = useQuery({ queryKey: ['outputs', 'capabilities', siteCode, switchId], queryFn: () => getOutputCapabilities(siteCode, switchId || undefined), retry: false })
  const siteId = capabilities.data?.site.id
  const history = useInfiniteQuery({
    queryKey: ['outputs', 'history', siteId], enabled: Boolean(siteId), initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => listOutputs(siteId!, pageParam), getNextPageParam: page => page.nextCursor ?? undefined, retry: false,
  })
  const [kind, setKind] = useState<OutputGeneration['kind']>('config')
  const [installationScope, setInstallationScope] = useState('installation-full')
  const [installationFormats, setInstallationFormats] = useState<RunbookFormat[]>(['html', 'pdf'])
  const [installationSections, setInstallationSections] = useState<string[]>([]); const [connections, setConnections] = useState<string[]>([])
  const [stagingScope, setStagingScope] = useState('staging-full'); const [stagingFormats, setStagingFormats] = useState<RunbookFormat[]>(['html', 'pdf']); const [sections, setSections] = useState<string[]>([])
  const [circuitId, setCircuitId] = useState(''); const [feedback, setFeedback] = useState<string | null>(null)
  const [deleteDialog, dispatchDeleteDialog] = useReducer(deletionDialogReducer, { target: null, error: null, focusRequest: 0 })
  const deleteErrorRef = useRef<HTMLDivElement>(null)
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null)
  const deleteWasDestructive = useRef(false)
  const currentSiteCode = useRef(siteCode); const selectionRevision = useRef(0)
  useEffect(() => { currentSiteCode.current = siteCode; selectionRevision.current += 1; setKind('config'); setInstallationScope('installation-full'); setInstallationFormats(['html', 'pdf']); setInstallationSections([]); setConnections([]); setStagingScope('staging-full'); setStagingFormats(['html', 'pdf']); setSections([]); setCircuitId(''); setFeedback(null); dispatchDeleteDialog({ type: 'cancel' }) }, [siteCode])
  useEffect(() => { if (deleteDialog.error) queueMicrotask(() => deleteErrorRef.current?.focus()) }, [deleteDialog.error, deleteDialog.focusRequest])
  const generate = useMutation({
    mutationFn: ({ request }: { request: GenerateRequest; siteCode: string; siteId: string; revision: number }) => generateOutput(request),
    onSuccess: (result, variables) => { if (currentSiteCode.current === variables.siteCode && selectionRevision.current === variables.revision) setFeedback(`${kinds[result.kind]} saved to history${result.status === 'incomplete' ? ' with items to review' : ''}.`) },
    onError: (error, variables) => { if (currentSiteCode.current === variables.siteCode && selectionRevision.current === variables.revision) setFeedback(error instanceof OutputsError ? error.message : 'Generation failed') },
    onSettled: async (_data, _error, variables) => { await queryClient.invalidateQueries({ queryKey: ['outputs', 'history', variables.siteId] }) },
  })
  const remove = useMutation({
    mutationFn: ({ generationId, fileId }: { generationId: string; fileId: string; siteId: string; siteCode: string }) => deleteOutputFile(generationId, fileId),
    onSuccess: (_data, variables) => { if (currentSiteCode.current === variables.siteCode) { setFeedback('The file was deleted. The generation record and any other files remain.'); deleteWasDestructive.current = true; dispatchDeleteDialog({ type: 'success' }) } },
    onError: (_error, variables) => { if (currentSiteCode.current === variables.siteCode) dispatchDeleteDialog({ type: 'failure' }) },
    onSettled: async (_data, _error, variables) => { await queryClient.invalidateQueries({ queryKey: ['outputs', 'history', variables.siteId] }) },
  })
  const data = capabilities.data
  const installation = data?.installation.scopes.find(item => item.id === installationScope)
  const connectionMode = installationConnectionMode(installation?.connectionSelection ?? 'none', installationScope === 'installation-custom' ? installationSections : [], section => data?.installation.sections.some(item => item.id === section && item.requiresConnections) ?? false)
  const staging = data?.staging.scopes.find(item => item.id === stagingScope)
  const circuit = data?.loa.circuits.find(item => item.id === circuitId)
  const selectedConnectionBlockers = connectionMode === 'none' ? [] : data?.installation.connections.filter(item => connections.includes(item.id)).flatMap(item => item.blockers) ?? []
  const selectedInstallationSectionBlockers = installationScope === 'installation-custom' ? data?.installation.sections.filter(item => installationSections.includes(item.id)).flatMap(item => item.blockers) ?? [] : []
  const selectedSectionBlockers = data?.staging.sections.filter(item => sections.includes(item.id)).flatMap(item => item.blockers) ?? []
  const blockers = kind === 'config' ? data?.config.blockers ?? [] : kind === 'installation' ? [...(installation?.blockers ?? []), ...selectedInstallationSectionBlockers, ...selectedConnectionBlockers] : kind === 'staging' ? [...(staging?.blockers ?? []), ...selectedSectionBlockers] : circuit?.blockers ?? []
  const validSelection = kind === 'config' ? data?.config.eligible === true : kind === 'installation' ? Boolean(installation && installationFormats.length && (installationScope !== 'installation-custom' || installationSections.length) && (connectionMode === 'none' || connections.length) && blockers.length === 0) : kind === 'staging' ? Boolean(staging && stagingFormats.length && (stagingScope !== 'staging-custom' || sections.length) && blockers.length === 0) : Boolean(circuit && circuit.eligible)
  const generations = useMemo(() => history.data?.pages.flatMap(page => page.items) ?? [], [history.data])
  const edit = (action: () => void) => { selectionRevision.current += 1; action(); if (!generate.isPending) setFeedback(null) }
  const toggle = (items: string[], value: string, checked: boolean) => checked ? [...items, value] : items.filter(item => item !== value)
  const submit = () => {
    if (!siteId || !validSelection || generate.isPending) return
    const common = { siteCode, siteId, revision: selectionRevision.current }
    const device = switchId ? { deviceId: switchId } : {}
    if (kind === 'config') generate.mutate({ ...common, request: { kind, siteId, ...device } })
    else if (kind === 'installation') generate.mutate({ ...common, request: { ...buildInstallationRequest(siteId, installationScope, installationFormats, installationSections, connections, connectionMode), ...device } as GenerateRequest })
    else if (kind === 'staging') generate.mutate({ ...common, request: { kind, siteId, scope: stagingScope, formats: stagingFormats, ...(stagingScope === 'staging-custom' ? { sections } : {}), ...device } })
    else generate.mutate({ ...common, request: { kind, siteId, circuitId } })
  }

  if (capabilities.isLoading) return <Card><CardContent className="flex items-center gap-2 py-8"><Loader2 className="h-4 w-4 animate-spin" /> Loading document options…</CardContent></Card>
  if (capabilities.isError || !data) return <Card className="border-destructive"><CardContent className="space-y-3 py-6"><p className="text-destructive">Output options are unavailable.</p><Button variant="outline" onClick={() => capabilities.refetch()}>Retry</Button></CardContent></Card>
  return <div className="space-y-4 overflow-x-hidden">
    <Card><CardHeader><CardTitle>Generate a document</CardTitle></CardHeader><CardContent className="space-y-4">
      <p className="text-sm text-muted-foreground">Generated files are retained for this site. Config files use credential placeholders and may need review before use.</p>
      {data.switches.length > 1 && kind !== 'loa' && (
        <div className="space-y-2">
          <label className="text-sm font-medium">Switch</label>
          <Select value={switchId || data.switches[0]!.id} onValueChange={value => edit(() => { setSwitchId(value === data.switches[0]!.id ? '' : value); setConnections([]) })}>
            <SelectTrigger className="w-72"><SelectValue /></SelectTrigger>
            <SelectContent>{data.switches.map(item => <SelectItem key={item.id} value={item.id}>{item.name}{item.configEligible ? '' : ' (no config)'}</SelectItem>)}</SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Each document is about one switch and its connections; the site's other equipment is listed in it.</p>
        </div>
      )}
      <div className={documentTypeGridClassName} role="group" aria-label="Document type">
        {(Object.keys(kinds) as OutputGeneration['kind'][]).map(value => <Button key={value} type="button" variant={kind === value ? 'default' : 'outline'} onClick={() => edit(() => setKind(value))}>{kinds[value]}</Button>)}
      </div>
      {kind === 'config' && <div className="space-y-2"><p className="font-medium">TXT production config</p><p className="text-sm text-muted-foreground">Available only for an Arista 7280CR3A-32S. Credentials remain placeholders.</p></div>}
      {kind === 'installation' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <label className="text-sm font-medium">Scope</label>
            <Select value={installationScope} onValueChange={value => edit(() => { setInstallationScope(value); setInstallationSections([]); setConnections([]) })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{data.installation.scopes.map(item => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
            <div className="space-y-2">
              <p className="text-sm font-medium">Formats</p>
              {data.installation.formats.map(value => (
                <Toggle key={value} label={formatLabels[value]} checked={installationFormats.includes(value)} onChange={checked => edit(() => setInstallationFormats(toggle(installationFormats, value, checked) as RunbookFormat[]))} />
              ))}
            </div>
          </div>
          <div className="space-y-3">
            {installationScope === 'installation-custom' && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Sections</p>
                {data.installation.sections.map(item => (
                  <Toggle key={item.id} label={item.label} checked={installationSections.includes(item.id)} disabled={!item.eligible} onChange={checked => edit(() => setInstallationSections(toggle(installationSections, item.id, checked)))} />
                ))}
              </div>
            )}
            {connectionMode !== 'none' && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Connections</p>
                {data.installation.connections.map(item => (
                  <Toggle key={item.id} label={item.label} checked={connections.includes(item.id)} disabled={!item.eligible} onChange={checked => edit(() => setConnections(toggle(connections, item.id, checked)))} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {kind === 'staging' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <label className="text-sm font-medium">Scope</label>
            <Select value={stagingScope} onValueChange={value => edit(() => { setStagingScope(value); setSections([]) })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{data.staging.scopes.map(item => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
            <div className="space-y-2">
              <p className="text-sm font-medium">Formats</p>
              {data.staging.formats.map(value => (
                <Toggle key={value} label={formatLabels[value]} checked={stagingFormats.includes(value)} onChange={checked => edit(() => setStagingFormats(toggle(stagingFormats, value, checked) as RunbookFormat[]))} />
              ))}
            </div>
          </div>
          {stagingScope === 'staging-custom' && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Sections</p>
              {data.staging.sections.map(item => (
                <Toggle key={item.id} label={item.label} checked={sections.includes(item.id)} disabled={!item.eligible} onChange={checked => edit(() => setSections(toggle(sections, item.id, checked)))} />
              ))}
            </div>
          )}
        </div>
      )}
      {kind === 'loa' && <div className="space-y-3"><label className="text-sm font-medium">Z-side DZX circuit</label>{data.loa.circuits.length ? <Select value={circuitId} onValueChange={value => edit(() => setCircuitId(value))}><SelectTrigger><SelectValue placeholder="Select a circuit" /></SelectTrigger><SelectContent>{data.loa.circuits.map(item => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent></Select> : <p className="text-sm text-muted-foreground">No Z-side DZX circuits are available at this site.</p>}</div>}
      <Blockers values={[...new Set(blockers)]} />
      <div className="flex flex-wrap items-center gap-3"><Button onClick={submit} disabled={!validSelection || generate.isPending}>{generate.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Generate</Button>{feedback && <div tabIndex={-1} role="status" className="text-sm">{feedback}</div>}</div>
    </CardContent></Card>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" />Document history</CardTitle></CardHeader><CardContent className="space-y-4">
      {history.isLoading ? <p className="text-sm text-muted-foreground">Loading document history…</p> : history.isError ? <div className="space-y-2"><p className="text-destructive">Output history is unavailable.</p><Button variant="outline" onClick={() => history.refetch()}>Retry</Button></div> : generations.length === 0 ? <p className="text-sm text-muted-foreground">No documents have been generated for this site.</p> : generations.map(generation => <GenerationCard key={generation.id} generation={generation} onDelete={(file, trigger) => { deleteTriggerRef.current = trigger; deleteWasDestructive.current = false; dispatchDeleteDialog({ type: 'open', target: { generationId: generation.id, file } }) }} />)}
      {history.hasNextPage && <Button variant="outline" disabled={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>{history.isFetchingNextPage ? 'Loading…' : 'Load more'}</Button>}
    </CardContent></Card>
    <AlertDialog open={deleteDialog.target !== null} onOpenChange={open => { if (!open && !remove.isPending) dispatchDeleteDialog({ type: 'cancel' }) }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); restoreDeleteTrigger(deleteTriggerRef.current, deleteWasDestructive.current); deleteTriggerRef.current = null; deleteWasDestructive.current = false }}><AlertDialogHeader><AlertDialogTitle>Delete generated file?</AlertDialogTitle><AlertDialogDescription>Delete {deleteDialog.target?.file.filename}? The generation record and any other files will remain.</AlertDialogDescription></AlertDialogHeader>{deleteDialog.error && <div ref={deleteErrorRef} tabIndex={-1} role="alert" aria-live="assertive" className="rounded border border-destructive p-2 text-sm text-destructive">{deleteDialog.error}</div>}<AlertDialogFooter><AlertDialogCancel disabled={remove.isPending} onClick={() => dispatchDeleteDialog({ type: 'cancel' })}>Cancel</AlertDialogCancel><AlertDialogAction disabled={remove.isPending} onClick={event => { event.preventDefault(); if (deleteDialog.target && siteId) { dispatchDeleteDialog({ type: 'retry' }); remove.mutate({ generationId: deleteDialog.target.generationId, fileId: deleteDialog.target.file.id, siteId, siteCode }) } }}>{remove.isPending ? 'Deleting…' : deleteDialog.error ? 'Retry delete' : 'Delete file'}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}

function GenerationCard({ generation, onDelete }: { generation: OutputGeneration; onDelete: (file: OutputFile, trigger: HTMLButtonElement) => void }) {
  const status = generation.status === 'pending' ? 'Pending or interrupted' : generation.status[0].toUpperCase() + generation.status.slice(1)
  return <div className="min-w-0 space-y-3 rounded-lg border p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="font-medium">{kinds[generation.kind]}{generation.scope ? ` — ${generation.scope.replace(/-/g, ' ')}` : ''}</p><p className="text-sm text-muted-foreground">{formatDate(generation.createdAt)} · {status}</p><GenerationSource generation={generation} /></div></div>
    {generation.status === 'incomplete' && <p className="text-sm text-amber-700">Generated with items to review before use.</p>}{generation.status === 'failed' && <p className="text-sm text-destructive">Generation failed. No download is available.</p>}
    {generation.issues.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{generation.issues.map((issue, index) => <li key={`${typeof issue === 'string' ? 'loa' : issue.category}-${index}`}>{generationIssueText(issue)}</li>)}</ul>}
    {(generation.status === 'completed' || generation.status === 'incomplete') && generation.files.length > 0 ? <div className="flex flex-wrap gap-2">{generation.files.map(file => { let href: string | null = null; try { href = outputFileHref(file, generation.id) } catch { href = null } return <div key={file.id} className="flex max-w-full items-center gap-1">{href ? <Button size="sm" variant="outline" asChild><a href={href} download={file.filename}><Download className="mr-1 h-3 w-3" /><span className="max-w-56 truncate">{file.filename}</span></a></Button> : <span className="text-sm text-destructive">File unavailable</span>}<Button size="sm" variant="outline" aria-label={`Delete ${file.filename}`} onClick={event => onDelete(file, event.currentTarget)}><Trash2 className="h-3 w-3" /></Button></div> })}</div> : generation.files.length === 0 && generation.status !== 'pending' && <p className="text-sm text-muted-foreground">No retained files.</p>}
    {generation.status === 'pending' && <p className="flex items-center gap-2 text-sm text-muted-foreground"><AlertCircle className="h-4 w-4" />This generation may have been interrupted. Refresh to check its final state.</p>}
  </div>
}

function GenerationSource({ generation }: { generation: OutputGeneration }) {
  const source = useQuery({
    queryKey: ['outputs', 'source-availability', generation.id],
    queryFn: () => readOutputSource(generation.id),
    enabled: generation.status === 'failed',
    retry: false,
    staleTime: Infinity,
  })
  const availability: SourceAvailability = generation.status !== 'failed' ? generation.sourceVersion ?? 'unavailable'
    : source.isPending ? 'loading' : source.isError ? 'unavailable' : source.data === null ? null : source.data.sourceVersion
  return <p className="break-words text-xs text-muted-foreground">{generationSourceLabel(generation.sourceVersion, availability)} · {generation.templateVersion}{generation.profileVersion ? ` · ${generation.profileVersion}` : ''}</p>
}
