import { useNavigate } from 'react-router-dom'
import { SiteForm } from '@/components/forms/SiteForm'
import { useCreateSite } from '@/api/hooks'
import { SiteDeploymentType } from '../../../../shared/types'

export function SiteCreatePage() {
  const navigate = useNavigate()
  const createSite = useCreateSite()

  const handleSubmit = async (formData: any) => {
    try {
      // Transform form data to match the API structure
      const siteData: Partial<SiteDeploymentType> = {
        id: formData.id,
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
          },
          deployed_date: formData.deployed_date,
          status: formData.status,
          template: 'backbone-100g', // Default template
        },
        // The site's first switch, added with it (more devices are added on the Devices tab).
        devices: formData.hostname ? [{
          kind: 'switch',
          hostname: formData.hostname,
          serial: formData.serial || '',
          model: formData.model || undefined,
          os_version: formData.os_version || '',
          eos_image_url: formData.eos_image_url || undefined,
          rack_unit: formData.rack_unit || '',
          management: {
            type: formData.management_type || 'inband_single_ip',
            vrf_name: formData.vrf_name || '',
            loopback_ip: formData.loopback_ip || '',
            oob_ip: formData.oob_ip || '',
            oob_gateway: formData.oob_gateway || '',
            oob_interface: formData.oob_interface || '',
          },
        }] as any : [],
        patch_matrix: {
          description: `Patch matrix for ${formData.name}`,
          connections: [], // Start with empty connections
        },
        network: {
          router_ip: formData.router_ip || '',
        },
        fiber_connections: [], // Start with empty fiber connections
      }

      // Conditionally add optional fields only when they have meaningful data
      if (formData.power_circuits && formData.power_circuits.trim()) {
        siteData.power_management = {
          power_circuit: {
            specification: formData.power_circuits.trim(),
            type: 'single', // Default to single circuit for new sites
          },
          pdu: {
            model_description: 'TBD',
            outlet_type: 'TBD',
          },
        }
      }

      // Only add facility if we have actual facility data (not just empty strings)
      const hasFacilityData = formData.demarc_panel && formData.demarc_panel.trim()
      if (hasFacilityData) {
        siteData.facility = {
          provider: 'TBD',
          facility_id: 'TBD',
          address: 'TBD',
          cage_info: {
            cage_number: 'TBD',
            cabinet_number: 'TBD',
            demarc_panel: formData.demarc_panel.trim(),
          },
        }
      }

      const result = await createSite.mutateAsync(siteData)
      
      // Navigate to the newly created site
      navigate(`/sites/${result.id}`)
    } catch (error) {
      console.error('Failed to create site:', error)
      // Error handling is managed by the mutation's error state
    }
  }

  const handleCancel = () => {
    navigate('/sites')
  }

  return (
    <div className="container mx-auto py-6">
      <SiteForm
        mode="create"
        onSubmit={handleSubmit}
        onCancel={handleCancel}
      />
      
      {createSite.error && (
        <div className="mt-4 p-4 bg-destructive/10 text-destructive rounded-md">
          <p className="font-medium">Error creating site</p>
          <p className="text-sm mt-1">
            {createSite.error instanceof Error ? createSite.error.message : 'Unknown error occurred'}
          </p>
        </div>
      )}
    </div>
  )
}
