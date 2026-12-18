import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { FiberForm } from '@/components/forms/FiberForm'
import { useFiber, useUpdateFiber } from '@/api/hooks'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ArrowLeft, AlertCircle, Cable } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'

export function FiberEditPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { data: fiber, isLoading, error } = useFiber(id!)
  const updateFiberMutation = useUpdateFiber()
  const { toast } = useToast()

  // Get the initial step from URL parameters
  const stepParam = searchParams.get('step')
  const addEndpoint = searchParams.get('addEndpoint') === 'true'
  
  const getInitialStep = () => {
    if (stepParam === 'endpoints') return 3
    if (stepParam === 'circuit') return 1
    if (stepParam === 'overview') return 0
    if (stepParam === 'partner') return 2
    if (stepParam === 'review') return 4
    return 0
  }

  const handleSubmit = async (data: any) => {
    console.log('FiberEditPage.handleSubmit called with data:', JSON.stringify(data, null, 2))
    try {
      // The version this form was loaded from: a save over someone else's newer edit is refused.
      await updateFiberMutation.mutateAsync({ id: id!, fiberData: { ...data, revision: (fiber as { revision?: number } | undefined)?.revision } })
      console.log('Fiber update successful, navigating to fiber detail page')
      // Navigate back to fiber detail page
      navigate(`/fibers/${id}`)
    } catch (error: any) {
      toast({ title: 'The fiber was not saved', description: error?.message ?? String(error), variant: 'destructive' })
    }
  }

  const handleCancel = () => {
    navigate(`/fibers/${id}`)
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center space-x-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/fibers')}
            className="flex items-center space-x-2"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Fibers</span>
          </Button>
          
          <div className="border-l pl-4">
            <h1 className="text-3xl font-bold tracking-tight">Edit Fiber</h1>
            <p className="text-muted-foreground">Loading fiber data...</p>
          </div>
        </div>
      </div>
    )
  }

  if (error || !fiber) {
    return (
      <div className="space-y-6">
        <div className="flex items-center space-x-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/fibers')}
            className="flex items-center space-x-2"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Fibers</span>
          </Button>
          
          <div className="border-l pl-4">
            <h1 className="text-3xl font-bold tracking-tight">Edit Fiber</h1>
            <p className="text-muted-foreground">Fiber not found</p>
          </div>
        </div>

        <Card className="border-destructive">
          <CardContent className="pt-6">
            <div className="flex items-center space-x-2">
              <AlertCircle className="h-5 w-5 text-destructive" />
              <p className="text-sm text-destructive">
                {error?.message || `Fiber deployment with ID '${id}' not found`}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center space-x-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(`/fibers/${id}`)}
          className="flex items-center space-x-2"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Fiber</span>
        </Button>
        
        <div className="border-l pl-4">
          <div className="flex items-center space-x-2">
            <Cable className="h-7 w-7 text-primary" />
            <div>
              <h1 className="text-3xl font-bold tracking-tight">Edit Fiber</h1>
              <p className="text-muted-foreground">{fiber.metadata.name}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Form */}
      <FiberForm
        mode="edit"
        initialData={fiber}
        onSubmit={handleSubmit}
        onCancel={handleCancel}
        isLoading={updateFiberMutation.isPending}
        initialStep={getInitialStep()}
        addEndpoint={addEndpoint}
      />
    </div>
  )
}
