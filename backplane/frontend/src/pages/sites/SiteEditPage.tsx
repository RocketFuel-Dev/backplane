import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { SiteForm } from '@/components/forms/SiteForm'
import { useSite, useUpdateSite } from '@/api/hooks'
import { SiteDeploymentWithInventoryType } from '../../../../shared/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export function SiteEditPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { data: site, isLoading, error } = useSite(id!)
  const updateSite = useUpdateSite()

  // Get the initial step from URL parameters
  const stepParam = searchParams.get('step') || searchParams.get('tab')
  
  const getInitialStep = () => {
    if (stepParam === 'basic') return 0
    if (stepParam === 'device') return 1
    if (stepParam === 'network') return 2
    if (stepParam === 'review') return 3
    return 0
  }

  const handleSubmit = async (formData: any) => {
    if (!id) return

    try {
      // Transform form data to match the API structure
      console.log('Site form data being submitted:', JSON.stringify(formData, null, 2))
      const siteData: Partial<SiteDeploymentWithInventoryType> & { revision?: number } = {
        id: formData.id,
        // The version this form was loaded from: a save over someone else's newer edit is refused.
        revision: (site as { revision?: number } | undefined)?.revision,
        metadata: {
          name: formData.name,
          site_name: formData.site_name,
          location: formData.location,
          rack_location: formData.rack_location,
          rack_dimensions: {
            height: String(formData.rack_height || ''),
            depth: String(formData.rack_depth || ''),
            width: String(formData.rack_width || ''),
          },
          patch_panel: {
            max_ports: Number(formData.max_ports) || 0,
            rack_unit: formData.patch_panel_rack_unit || '',
            panel_location: (site?.metadata.patch_panel as any)?.panel_location,
            connector_type: (site?.metadata.patch_panel as any)?.connector_type,
            // LEGACY: Only preserve direct port_range if strategy is 'range' AND site originally had it
            // Otherwise, explicitly remove it by setting to undefined to override backend merge
            ...((site?.metadata.patch_panel as any)?.port_range && 
                formData.port_naming_strategy === 'range' && 
                formData.port_range
                ? { port_range: formData.port_range }
                : (site?.metadata.patch_panel as any)?.port_range 
                  ? { port_range: undefined }  // Explicitly remove legacy field
                  : {}
            ),
            // Port naming configuration (new format)
            // IMPORTANT: Always send port_naming field to override backend merge logic
            // When strategy is 'standard', explicitly set to undefined to remove custom config
            port_naming: formData.port_naming_strategy === 'standard' 
              ? undefined
              : {
                  strategy: formData.port_naming_strategy,
                  ...(formData.port_range && { port_range: formData.port_range }),
                  ...(formData.port_prefix && { port_prefix: formData.port_prefix }),
                  ...(formData.port_format && { port_format: formData.port_format }),
                  ...(formData.port_padding && { port_padding: formData.port_padding }),
                  ...(formData.custom_ports && {
                    custom_ports: formData.custom_ports.split(',').map((p: string) => p.trim()).filter(Boolean)
                  }),
                  ...(formData.pair_range && { pair_range: formData.pair_range }),
                  ...(formData.pair_label_format && { pair_label_format: formData.pair_label_format }),
                  ...(formData.pair_custom_label && { pair_custom_label: formData.pair_custom_label }),
                },
          },
          deployed_date: formData.deployed_date,
          status: formData.status,
          template: site?.metadata.template || 'base-template',
        },
        // Devices and their management are edited on the site's Devices tab.
        power_management: {
          power_circuit: {
            specification: formData.power_circuits || '',
            type: formData.power_circuit_type || 'single',
          },
          pdu: {
            model_description: formData.pdu_model_description || '',
            outlet_type: formData.pdu_outlet_type || '',
            rack_position: formData.pdu_rack_position || undefined,
          },
        },
        // IMPORTANT: Don't send patch_matrix in site metadata updates
        // to preserve connection.status and other connection fields.
        // Patch matrix should only be updated via dedicated patch matrix endpoints.
        network: {
          router_ip: formData.router_ip || '',
        },
        facility: {
          provider: formData.facility_provider || '',
          facility_id: formData.facility_id || '',
          address: formData.facility_address || '',
          cage_info: {
            cage_number: formData.cage_number || '',
            cabinet_number: formData.cabinet_number || '',
            demarc_panel: formData.demarc_panel || '',
          },
        },
        // NOTE: fiber_connections and inventory are preserved by backend PATCH logic
        // Don't send them unless explicitly updating
      }

      await updateSite.mutateAsync({ id, siteData })
      
      // Navigate back to the site detail page
      navigate(`/sites/${id}`)
    } catch (error) {
      console.error('Failed to update site:', error)
      // Error handling is managed by the mutation's error state
    }
  }

  const handleCancel = () => {
    navigate(`/sites/${id}`)
  }

  if (isLoading) {
    return (
      <div className="container mx-auto py-6">
        <Card>
          <CardContent className="pt-6">
            <div className="text-center">
              <p>Loading site data...</p>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (error || !site) {
    return (
      <div className="container mx-auto py-6">
        <Card>
          <CardHeader>
            <CardTitle>Error</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-destructive">
              {error?.message || `Site with ID '${id}' not found`}
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="container mx-auto py-6">
      <SiteForm
        mode="edit"
        siteData={site}
        onSubmit={handleSubmit}
        onCancel={handleCancel}
        initialStep={getInitialStep()}
      />
      
      {updateSite.error && (
        <div className="mt-4 p-4 bg-destructive/10 text-destructive rounded-md">
          <p className="font-medium">Error updating site</p>
          <p className="text-sm mt-1">
            {updateSite.error instanceof Error ? updateSite.error.message : 'Unknown error occurred'}
          </p>
        </div>
      )}
    </div>
  )
}
