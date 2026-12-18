import { useNavigate } from 'react-router-dom'
import { FiberForm } from '@/components/forms/FiberForm'
import { useCreateFiber } from '@/api/hooks'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'

export function FiberCreatePage() {
  const navigate = useNavigate()
  const createFiberMutation = useCreateFiber()
  const { toast } = useToast()

  const handleSubmit = async (data: any) => {
    try {
      const { _metadata, ...fiberData } = data
      const result = await createFiberMutation.mutateAsync(fiberData)
      
      // Check if fiber needs patch matrix assignment
      if (_metadata?.needsPatchMatrix && _metadata?.siteIds?.length > 0) {
        const firstSiteId = _metadata.siteIds[0]
        // Navigate to the first site's patch matrix with a hint about the new fiber
        navigate(`/sites/${firstSiteId}?tab=patch-matrix&newFiber=${result.id}`, {
          state: { 
            message: `Fiber "${fiberData.metadata?.name}" created successfully! Complete the setup by assigning physical ports and connections.`,
            fiberId: result.id,
            needsPatchMatrix: true
          }
        })
      } else {
        // Navigate to the created fiber's detail page
        navigate(`/fibers/${result.id}`)
      }
    } catch (error: any) {
      toast({ title: 'The fiber was not created', description: error?.message ?? String(error), variant: 'destructive' })
    }
  }

  const handleCancel = () => {
    navigate('/fibers')
  }

  return (
    <div className="space-y-6">
      {/* Header */}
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
          <h1 className="text-3xl font-bold tracking-tight">Create Fiber</h1>
          <p className="text-muted-foreground">Add a new fiber deployment to the network</p>
        </div>
      </div>

      {/* Form */}
      <FiberForm
        mode="create"
        onSubmit={handleSubmit}
        onCancel={handleCancel}
        isLoading={createFiberMutation.isPending}
      />
    </div>
  )
}
