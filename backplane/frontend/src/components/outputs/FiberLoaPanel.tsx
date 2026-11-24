import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileText, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { generateOutput, getOutputCapabilities, listOutputs, outputFileHref, OutputsError } from '@/api/outputs'

const formatDate = (value: string) => { const date = new Date(value); return Number.isNaN(date.valueOf()) ? 'Date unavailable' : date.toLocaleDateString() }

/**
 * The fiber page's LOA panel, on the documents API: what's missing before generating, then this circuit's LOAs
 * from the site's document history (the same files as on the site's Documents tab).
 */
export function FiberLoaPanel({ siteCode, circuitCode, partner }: { siteCode: string; circuitCode: string; partner: string }) {
  const queryClient = useQueryClient()
  const capabilities = useQuery({ queryKey: ['outputs', 'capabilities', siteCode], queryFn: () => getOutputCapabilities(siteCode), retry: false })
  const siteId = capabilities.data?.site.id
  const circuit = capabilities.data?.loa.circuits.find(item => item.code === circuitCode)
  const history = useQuery({
    queryKey: ['outputs', 'history', siteId], enabled: Boolean(siteId), retry: false,
    queryFn: () => listOutputs(siteId!),
  })
  const generate = useMutation({
    mutationFn: () => generateOutput({ kind: 'loa', siteId: siteId!, circuitId: circuit!.id }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['outputs', 'history', siteId] }),
  })
  const letters = (history.data?.items ?? []).filter(item => item.kind === 'loa' && item.circuitId === circuit?.id)

  if (capabilities.isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>
  if (capabilities.isError || !circuit) return <p className="text-sm text-destructive">LOA generation is unavailable for this circuit.</p>
  return (
    <div className="space-y-3">
      <div>
        <h4 className="font-medium mb-2">Generate LOA</h4>
        <p className="text-sm text-muted-foreground mb-3">
          Create a Letter of Authorization for {partner || 'the partner'} to order cross-connect installation.
        </p>
        {circuit.blockers.length > 0 && (
          <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-destructive">{circuit.blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>
        )}
        <Button onClick={() => generate.mutate()} disabled={!circuit.eligible || generate.isPending}>
          <FileText className="h-4 w-4 mr-2" />
          {generate.isPending ? 'Generating...' : 'Generate LOA'}
        </Button>
        {generate.isError && (
          <p role="alert" className="mt-2 text-sm text-destructive">{generate.error instanceof OutputsError ? generate.error.message : 'LOA generation failed'}</p>
        )}
      </div>

      <div className="border-t pt-3">
        <h4 className="font-medium mb-2">LOA History</h4>
        {letters.length > 0 ? (
          <div className="space-y-2">
            {letters.map(letter => {
              const file = letter.files[0]
              return (
                <div key={letter.id} className="flex items-center justify-between p-2 border rounded">
                  <div>
                    <p className="text-sm font-medium">{file?.filename ?? 'LOA'}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(letter.createdAt)}</p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className={`text-xs px-2 py-1 rounded ${letter.status === 'completed' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}`}>
                      {letter.status}
                    </span>
                    {file && (
                      <Button variant="ghost" size="sm" asChild>
                        <a href={outputFileHref(file, letter.id)} download={file.filename} aria-label={`Download ${file.filename}`}>
                          <Download className="h-3 w-3" />
                        </a>
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No LOAs generated yet</p>
        )}
      </div>
    </div>
  )
}
