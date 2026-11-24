import React, { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Stepper, Step } from '@/components/ui/stepper'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { ArrowLeft, ArrowRight, Save, X } from 'lucide-react'
import { SiteDeploymentWithInventoryType, SiteStatusType } from '../../../../shared/types'
import { DEVICE_MODELS, SITE_STATUSES, MANAGEMENT_TYPES } from '../../../../shared/constants'
import { DIAConfigurationSection, DIAConnection, DIAConfigFormData } from './DIAConfigurationSection'
import { useUpdateDIAConfig, useValidateDIAConfig } from '@/api/hooks'
import { parsePortRange, generatePrefixedPorts, generatePairPorts } from '../../../../shared/portUtils'

interface SiteFormProps {
  mode: 'create' | 'edit'
  siteData?: SiteDeploymentWithInventoryType
  onSubmit: (data: SiteFormData) => void
  onCancel: () => void
  initialStep?: number
}

interface SiteFormData {
  // Basic Information
  id: string
  name: string
  site_name: string
  location: string
  rack_location: string
  status: SiteStatusType
  deployed_date: string
  
  // Device Information
  hostname: string
  serial: string
  model?: string
  os_version: string
  eos_image_url?: string
  rack_unit: string
  unsupported_transceiver_enabled?: boolean
  unsupported_transceiver_vendor?: string
  unsupported_transceiver_code?: string
  
  // Power Management
  power_circuits: string
  power_circuit_type: 'single' | 'redundant'
  pdu_model_description: string
  pdu_outlet_type: string
  pdu_rack_position?: string
  
  // Network Configuration
  router_ip: string
  management_type: 'inband_single_ip' | 'inband_vrf_loopback' | 'oob_dedicated'
  vrf_name?: string
  loopback_ip?: string
  oob_ip?: string
  oob_gateway?: string
  oob_interface?: string
  
  // Rack Dimensions
  rack_height: string
  rack_depth: string
  rack_width: string
  
  // Patch Panel
  max_ports: number
  patch_panel_rack_unit: string
  
  // Port Naming Configuration (optional)
  port_naming_strategy: 'standard' | 'range' | 'prefix' | 'custom' | 'pair'
  port_range?: string
  port_prefix?: string
  port_format?: 'numeric' | 'zero-padded' | 'alphanumeric'
  port_padding?: number
  custom_ports?: string
  pair_range?: string
  pair_label_format?: 'port_number' | 'custom'
  pair_custom_label?: string
  
  // Facility Information
  facility_provider: string
  facility_id: string
  facility_address: string
  cage_number: string
  cabinet_number: string
  demarc_panel: string
}

// Constants imported from shared/constants.ts

/**
 * Generate port name preview based on configuration
 */
function getPortNamePreview(formData: SiteFormData): string {
  try {
    let ports: string[] = [];
    
    switch (formData.port_naming_strategy) {
      case 'range':
        if (formData.port_range) {
          ports = parsePortRange(formData.port_range, formData.max_ports);
        }
        break;
      
      case 'prefix':
        if (formData.port_prefix) {
          ports = generatePrefixedPorts(
            formData.port_prefix,
            formData.max_ports,
            formData.port_format || 'zero-padded',
            formData.port_padding
          );
        }
        break;
      
      case 'custom':
        if (formData.custom_ports) {
          ports = formData.custom_ports.split(',').map(p => p.trim()).filter(Boolean);
        }
        break;
      
      case 'pair':
        if (formData.pair_range) {
          ports = generatePairPorts(
            formData.pair_range,
            formData.max_ports,
            formData.pair_label_format || 'port_number',
            formData.pair_custom_label
          );
        }
        break;
      
      default:
        return 'Port 1, Port 2, Port 3, ...';
    }
    
    if (ports.length === 0) {
      return 'No ports generated. Check your configuration.';
    }
    
    // Show first few and last port
    const preview = ports.slice(0, 5).join(', ');
    if (ports.length > 5) {
      return `${preview}, ... ${ports[ports.length - 1]} (${ports.length} total)`;
    }
    return `${preview} (${ports.length} total)`;
  } catch (error) {
    return `Error: ${error instanceof Error ? error.message : 'Invalid configuration'}`;
  }
}

export const SiteForm: React.FC<SiteFormProps> = ({
  mode,
  siteData,
  onSubmit,
  onCancel,
  initialStep = 0
}) => {
  const [currentStep, setCurrentStep] = useState(initialStep)
  const [isAdvancedMode, setIsAdvancedMode] = useState(false)
  
  // DIA configuration hooks
  const updateDIAConfig = useUpdateDIAConfig()
  const validateDIAConfig = useValidateDIAConfig()
  
  // Extract DIA connections from site data
  const diaConnections: DIAConnection[] = siteData?.patch_matrix?.connections
    ?.filter(conn => conn.connection_type === 'dia')
    .map(conn => ({
      id: conn.fiber_ref || 'unknown',
      patchPanelPort: conn.patch_panel_port,
      switchInterface: conn.switch_interface,
      connectorType: conn.connector_type,
      cableType: conn.cable_type,
      description: conn.description,
      ipConfig: conn.ip_config as DIAConnection['ipConfig'],
    })) || []
  const [formData, setFormData] = useState<SiteFormData>(() => {
    if (mode === 'edit' && siteData) {
      return {
        id: siteData.id,
        name: siteData.metadata.name,
        site_name: siteData.metadata.site_name,
        location: siteData.metadata.location,
        rack_location: siteData.metadata.rack_location,
        status: siteData.metadata.status,
        deployed_date: siteData.metadata.deployed_date,
        // Devices are edited on the Devices tab; these fields are only used when creating a site.
        hostname: '',
        serial: '',
        model: undefined,
        os_version: '',
        eos_image_url: undefined,
        rack_unit: '',
        unsupported_transceiver_enabled: false,
        unsupported_transceiver_vendor: '',
        unsupported_transceiver_code: '',
        // Power Management
        power_circuits: siteData.power_management?.power_circuit?.specification || '',
        power_circuit_type: siteData.power_management?.power_circuit?.type || 'single',
        pdu_model_description: siteData.power_management?.pdu?.model_description || '',
        pdu_outlet_type: siteData.power_management?.pdu?.outlet_type || '',
        pdu_rack_position: siteData.power_management?.pdu?.rack_position || '',
        // Network
        router_ip: siteData.network.router_ip,
        management_type: 'inband_single_ip',
        vrf_name: '',
        loopback_ip: '',
        oob_ip: '',
        oob_gateway: '',
        oob_interface: '',
        // Rack
        rack_height: siteData.metadata.rack_dimensions.height,
        rack_depth: siteData.metadata.rack_dimensions.depth,
        rack_width: siteData.metadata.rack_dimensions.width,
        max_ports: siteData.metadata.patch_panel.max_ports,
        patch_panel_rack_unit: siteData.metadata.patch_panel.rack_unit.toString(),
        // Port naming - handle both new format and legacy format
        port_naming_strategy: siteData.metadata.patch_panel.port_naming?.strategy || 
          ((siteData.metadata.patch_panel as any).port_range ? 'range' : 'standard'),
        port_range: siteData.metadata.patch_panel.port_naming?.port_range || 
          (siteData.metadata.patch_panel as any).port_range || '',
        port_prefix: siteData.metadata.patch_panel.port_naming?.port_prefix || '',
        port_format: siteData.metadata.patch_panel.port_naming?.port_format || 'zero-padded',
        port_padding: siteData.metadata.patch_panel.port_naming?.port_padding || 2,
        custom_ports: siteData.metadata.patch_panel.port_naming?.custom_ports?.join(', ') || '',
        pair_range: siteData.metadata.patch_panel.port_naming?.pair_range || '',
        pair_label_format: siteData.metadata.patch_panel.port_naming?.pair_label_format || 'port_number',
        pair_custom_label: siteData.metadata.patch_panel.port_naming?.pair_custom_label || '',
        // Facility
        facility_provider: siteData.facility?.provider || '',
        facility_id: siteData.facility?.facility_id || '',
        facility_address: siteData.facility?.address || '',
        cage_number: siteData.facility?.cage_info?.cage_number || '',
        cabinet_number: siteData.facility?.cage_info?.cabinet_number || '',
        demarc_panel: siteData.facility?.cage_info?.demarc_panel || '',
      }
    }
    
    // Default values for create mode
    return {
      id: '',
      name: '',
      site_name: '',
      location: '',
      rack_location: '',
      status: 'pending',
      deployed_date: new Date().toISOString().split('T')[0],
      hostname: '',
      serial: '',
      model: undefined,
      os_version: '',
      eos_image_url: undefined,
      rack_unit: '',
      unsupported_transceiver_enabled: false,
      unsupported_transceiver_vendor: '',
      unsupported_transceiver_code: '',
      // Power Management
      power_circuits: '',
      power_circuit_type: 'single',
      pdu_model_description: '',
      pdu_outlet_type: '',
      pdu_rack_position: '',
      // Network
      router_ip: '',
      management_type: 'inband_single_ip',
      vrf_name: '',
      loopback_ip: '',
      oob_ip: '',
      oob_gateway: '',
      oob_interface: '',
      // Rack
      rack_height: '42U',
      rack_depth: '800mm',
      rack_width: '600mm',
      max_ports: 24,
      patch_panel_rack_unit: '',
      port_naming_strategy: 'standard',
      port_range: '',
      port_prefix: '',
      port_format: 'zero-padded',
      port_padding: 2,
      custom_ports: '',
      pair_range: '',
      pair_label_format: 'port_number',
      pair_custom_label: '',
      // Facility
      facility_provider: '',
      facility_id: '',
      facility_address: '',
      cage_number: '',
      cabinet_number: '',
      demarc_panel: '',
    }
  })

  const steps: Step[] = [
    {
      title: 'Basic Info',
      description: 'Site details',
      status: currentStep === 0 ? 'current' : currentStep > 0 ? 'completed' : 'pending',
    },
    {
      title: mode === 'create' ? 'Switch' : 'Devices',
      description: mode === 'create' ? 'The first device' : 'On the Devices tab',
      status: currentStep === 1 ? 'current' : currentStep > 1 ? 'completed' : 'pending',
    },
    {
      title: 'Network',
      description: 'IP config',
      status: currentStep === 2 ? 'current' : currentStep > 2 ? 'completed' : 'pending',
    },
    {
      title: 'Review',
      description: 'Confirm details',
      status: currentStep === 3 ? 'current' : currentStep > 3 ? 'completed' : 'pending',
    },
  ]

  const updateFormData = (field: keyof SiteFormData, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }))
  }

  const nextStep = () => {
    if (currentStep < steps.length - 1) {
      setCurrentStep(currentStep + 1)
    }
  }

  const prevStep = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1)
    }
  }

  const handleSubmit = () => {
    onSubmit(formData)
  }
  
  // Handle DIA configuration save
  const handleDIAConfigSave = async (connectionId: string, config: DIAConfigFormData) => {
    if (!siteData?.id) return
    
    try {
      await updateDIAConfig.mutateAsync({
        siteId: siteData.id,
        connectionId,
        config: {
          ip_address: config.ip_address,
          gateway: config.gateway,
          provider: config.provider,
          circuit_id: config.circuit_id,
          access_control: config.access_control,
          dns_servers: config.dns_servers,
          extra_prefixes: config.extra_prefixes,
        }
      })
    } catch (error) {
      console.error('Failed to save DIA configuration:', error)
      throw error
    }
  }
  
  // Handle DIA configuration validation
  const handleDIAConfigValidation = async (config: Partial<DIAConfigFormData>) => {
    if (!siteData?.id) return { valid: true, errors: [], warnings: [] }
    
    try {
      const result = await validateDIAConfig.mutateAsync({
        siteId: siteData.id,
        config
      })
      return result
    } catch (error) {
      console.error('Failed to validate DIA configuration:', error)
      return { valid: false, errors: [{ field: 'general', message: 'Validation failed' }], warnings: [] }
    }
  }

  const renderStepContent = () => {
    switch (currentStep) {
      case 0: // Basic Information
        return (
          <div className="space-y-4">
            <FormField
              label="Site ID"
              required
              description="Unique identifier for this site (e.g., ABC-XY1)"
            >
              <Input
                value={formData.id}
                onChange={(e) => updateFormData('id', e.target.value.toUpperCase().replace(/[^A-Z0-9-_]/g, ''))}
                placeholder="ABC-XY1"
                disabled={mode === 'edit'}
              />
            </FormField>

            <FormField
              label="Display Name"
              required
              description="Human-readable name for this site"
            >
              <Input
                value={formData.name}
                onChange={(e) => updateFormData('name', e.target.value)}
                placeholder="Example XY1 DZD"
              />
            </FormField>

            <FormField
              label="Site Name"
              required
              description="Technical site identifier"
            >
              <Input
                value={formData.site_name}
                onChange={(e) => updateFormData('site_name', e.target.value)}
                placeholder="Example XY1 DZD"
              />
            </FormField>

            <FormField
              label="Location"
              required
              description="Physical address or description"
            >
              <Input
                value={formData.location}
                onChange={(e) => updateFormData('location', e.target.value)}
                placeholder="21715 Filigree Ct, Ashburn, VA 20147"
              />
            </FormField>

            <FormField
              label="Rack Location"
              required
              description="Specific rack position in the datacenter"
            >
              <Input
                value={formData.rack_location}
                onChange={(e) => updateFormData('rack_location', e.target.value)}
                placeholder="Suite 123, Row A, Rack 15"
              />
            </FormField>

            <FormField
              label="Status"
              required
              description="Current deployment status"
            >
              <Select 
                value={formData.status} 
                onValueChange={(value) => updateFormData('status', value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SITE_STATUSES.map(status => (
                    <SelectItem key={status} value={status}>
                      {status.charAt(0).toUpperCase() + status.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField
              label="Deployed Date"
              required
              description="Date when this site was deployed"
            >
              <Input
                type="date"
                value={formData.deployed_date}
                onChange={(e) => updateFormData('deployed_date', e.target.value)}
              />
            </FormField>

            {/* Facility Information Section */}
            <div className="col-span-2 border-t pt-4">
              <h4 className="text-sm font-medium mb-3">Facility Information</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  label="Facility Provider"
                  description="Datacenter provider name"
                >
                  <Input
                    value={formData.facility_provider}
                    onChange={(e) => updateFormData('facility_provider', e.target.value)}
                    placeholder="Equinix, CoreSite, etc."
                  />
                </FormField>

                <FormField
                  label="Facility ID"
                  description="Provider's facility identifier"
                >
                  <Input
                    value={formData.facility_id}
                    onChange={(e) => updateFormData('facility_id', e.target.value)}
                    placeholder="XY1"
                  />
                </FormField>

                <FormField
                  label="Facility Address"
                  description="Physical datacenter address"
                >
                  <Input
                    value={formData.facility_address}
                    onChange={(e) => updateFormData('facility_address', e.target.value)}
                    placeholder="Full street address"
                  />
                </FormField>

                <FormField
                  label="Cage Number"
                  description="Cage or suite number"
                >
                  <Input
                    value={formData.cage_number}
                    onChange={(e) => updateFormData('cage_number', e.target.value)}
                    placeholder="123, Suite A, etc."
                  />
                </FormField>

                <FormField
                  label="Cabinet Number"
                  description="Cabinet identifier within cage"
                >
                  <Input
                    value={formData.cabinet_number}
                    onChange={(e) => updateFormData('cabinet_number', e.target.value)}
                    placeholder="CAB-01, etc."
                  />
                </FormField>

                <FormField
                  label="Demarc Panel"
                  description="Patch panel or demarcation panel identifier"
                >
                  <Input
                    value={formData.demarc_panel}
                    onChange={(e) => updateFormData('demarc_panel', e.target.value)}
                    placeholder="PP-TBD-E, Panel-A1, TBD"
                  />
                </FormField>
              </div>
            </div>

            {/* Rack & Patch Panel Configuration */}
            <div className="col-span-2 border-t pt-4 mt-4">
              <h4 className="text-sm font-medium mb-3">Rack & Patch Panel Configuration</h4>
              
              <div className="grid grid-cols-3 gap-4 mb-4">
                <FormField
                  label="Rack Height"
                  required
                  description="Rack height specification"
                >
                  <Input
                    value={formData.rack_height}
                    onChange={(e) => updateFormData('rack_height', e.target.value)}
                    placeholder="42U"
                  />
                </FormField>

                <FormField
                  label="Rack Depth"
                  required
                  description="Rack depth specification"
                >
                  <Input
                    value={formData.rack_depth}
                    onChange={(e) => updateFormData('rack_depth', e.target.value)}
                    placeholder="800mm"
                  />
                </FormField>

                <FormField
                  label="Rack Width"
                  required
                  description="Rack width specification"
                >
                  <Input
                    value={formData.rack_width}
                    onChange={(e) => updateFormData('rack_width', e.target.value)}
                    placeholder="600mm"
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <FormField
                  label="Max Ports"
                  required
                  description="Maximum patch panel ports"
                >
                  <Input
                    type="number"
                    value={formData.max_ports}
                    onChange={(e) => updateFormData('max_ports', parseInt(e.target.value) || 0)}
                    placeholder="24"
                  />
                </FormField>

                <FormField
                  label="Patch Panel Rack Unit"
                  required
                  description="Patch panel rack position"
                >
                  <Input
                    value={formData.patch_panel_rack_unit}
                    onChange={(e) => updateFormData('patch_panel_rack_unit', e.target.value)}
                    placeholder="44"
                  />
                </FormField>
              </div>
              
              {/* Port Naming Configuration */}
              <div className="border-t pt-4 mt-4">
                <h3 className="text-md font-semibold mb-3">Port Naming Configuration</h3>
                <p className="text-sm text-gray-600 mb-4">
                  Customize how patch panel ports are named and displayed
                </p>
                
                <FormField
                  label="Port Naming Strategy"
                  description="Choose how to name your patch panel ports"
                >
                  <Select
                    value={formData.port_naming_strategy}
                    onValueChange={(value: any) => updateFormData('port_naming_strategy', value)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select strategy" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="standard">Standard (Port 1, Port 2, ...)</SelectItem>
                      <SelectItem value="range">Range (e.g., X001-X012)</SelectItem>
                      <SelectItem value="prefix">Prefix (e.g., PP01, PP02, ...)</SelectItem>
                      <SelectItem value="pair">Pair (e.g., Port 1 (X01/X02))</SelectItem>
                      <SelectItem value="custom">Custom List</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                
                {/* Range Strategy */}
                {formData.port_naming_strategy === 'range' && (
                  <FormField
                    label="Port Range"
                    description="e.g., X001-X012 or A1-A24,B1-B24"
                    className="mt-3"
                  >
                    <Input
                      value={formData.port_range}
                      onChange={(e) => updateFormData('port_range', e.target.value)}
                      placeholder="X001-X012"
                    />
                  </FormField>
                )}
                
                {/* Prefix Strategy */}
                {formData.port_naming_strategy === 'prefix' && (
                  <div className="space-y-3 mt-3">
                    <FormField
                      label="Port Prefix"
                      description="Letters to prepend (e.g., PP, PATCH, X)"
                    >
                      <Input
                        value={formData.port_prefix}
                        onChange={(e) => updateFormData('port_prefix', e.target.value)}
                        placeholder="PP"
                      />
                    </FormField>
                    
                    <div className="grid grid-cols-2 gap-4">
                      <FormField label="Number Format">
                        <Select
                          value={formData.port_format}
                          onValueChange={(value: any) => updateFormData('port_format', value)}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="numeric">Numeric (1, 2, 3)</SelectItem>
                            <SelectItem value="zero-padded">Zero-padded (01, 02, 03)</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormField>
                      
                      <FormField label="Padding Length">
                        <Input
                          type="number"
                          min="1"
                          max="4"
                          value={formData.port_padding}
                          onChange={(e) => updateFormData('port_padding', parseInt(e.target.value) || 2)}
                        />
                      </FormField>
                    </div>
                  </div>
                )}
                
                {/* Custom Strategy */}
                {formData.port_naming_strategy === 'custom' && (
                  <FormField
                    label="Custom Port Names"
                    description="Comma-separated list of port names"
                    className="mt-3"
                  >
                    <Input
                      value={formData.custom_ports}
                      onChange={(e) => updateFormData('custom_ports', e.target.value)}
                      placeholder="Fiber-1, Fiber-2, Wave-A, Wave-B, ..."
                    />
                  </FormField>
                )}
                
                {/* Pair Strategy */}
                {formData.port_naming_strategy === 'pair' && (
                  <div className="space-y-3 mt-3">
                    <FormField
                      label="Connector Pair Range"
                      description="Physical connector names (e.g., X01-X12 for 6 duplex ports)"
                    >
                      <Input
                        value={formData.pair_range}
                        onChange={(e) => updateFormData('pair_range', e.target.value)}
                        placeholder="X01-X12"
                      />
                    </FormField>
                    
                    <FormField
                      label="Port Label Format"
                      description="How to label each logical port"
                    >
                      <Select
                        value={formData.pair_label_format}
                        onValueChange={(value: any) => updateFormData('pair_label_format', value)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="port_number">Port Number (Port 1, Port 2, ...)</SelectItem>
                          <SelectItem value="custom">Custom Label</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>
                    
                    {formData.pair_label_format === 'custom' && (
                      <FormField
                        label="Custom Label"
                        description="Custom prefix for port labels (e.g., 'Fiber' → Fiber 1 (X01/X02))"
                      >
                        <Input
                          value={formData.pair_custom_label}
                          onChange={(e) => updateFormData('pair_custom_label', e.target.value)}
                          placeholder="Fiber"
                        />
                      </FormField>
                    )}
                  </div>
                )}
                
                {/* Port Preview */}
                {formData.port_naming_strategy !== 'standard' && (
                  <div className="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                    <h4 className="text-sm font-semibold text-blue-900 mb-2">Port Name Preview</h4>
                    <div className="text-xs text-blue-800 font-mono">
                      {getPortNamePreview(formData)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )

      case 1: // Device Configuration (creating a site adds its first switch; edits happen on the Devices tab)
        if (mode === 'edit') return (
          <div className="bg-muted/50 rounded-lg p-4 text-sm text-muted-foreground">
            Devices and their management are added and edited on the site's <strong>Devices</strong> tab.
          </div>
        )
        return (
          <div className="space-y-4">
            <FormField
              label="Hostname"
              required
              description="Device hostname for management"
            >
              <Input
                value={formData.hostname}
                onChange={(e) => updateFormData('hostname', e.target.value)}
                placeholder="abc-xy1-dzd-cr01"
              />
            </FormField>

            <FormField
              label="Serial Number"
              required
              description="Hardware serial number"
            >
              <Input
                value={formData.serial}
                onChange={(e) => updateFormData('serial', e.target.value)}
                placeholder="JPE12345678"
              />
            </FormField>

            <FormField
              label="Device Model"
              required
              description="Hardware model number"
            >
              <Select
                value={formData.model}
                onValueChange={(value) => updateFormData('model', value)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select device model" />
                </SelectTrigger>
                <SelectContent>
                  {DEVICE_MODELS.map(model => (
                    <SelectItem key={model} value={model}>
                      {model}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField
              label="OS Version"
              required
              description="Operating system version"
            >
              <Input
                value={formData.os_version}
                onChange={(e) => updateFormData('os_version', e.target.value)}
                placeholder="4.31.2F"
              />
            </FormField>

            <FormField
              label="EOS Image URL"
              description="URL to EOS firmware image"
            >
              <Input
                value={formData.eos_image_url}
                onChange={(e) => updateFormData('eos_image_url', e.target.value)}
                placeholder="https://example.com/eos-4.31.2F.swi"
              />
            </FormField>

            <FormField
              label="Power Circuit Specification"
              required
              description="Power circuit specification (e.g., 208V 20A)"
            >
              <Input
                value={formData.power_circuits}
                onChange={(e) => updateFormData('power_circuits', e.target.value)}
                placeholder="208V 20A"
              />
            </FormField>

            <FormField
              label="Power Circuit Type"
              required
              description="Single or redundant power configuration"
            >
              <Select
                value={formData.power_circuit_type}
                onValueChange={(value) => updateFormData('power_circuit_type', value as 'single' | 'redundant')}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="single">Single</SelectItem>
                  <SelectItem value="redundant">Redundant</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <FormField
              label="PDU Model"
              required
              description="Power distribution unit model description"
            >
              <Input
                value={formData.pdu_model_description}
                onChange={(e) => updateFormData('pdu_model_description', e.target.value)}
                placeholder="Vertiv Geist rPDU 20A"
              />
            </FormField>

            <FormField
              label="PDU Outlet Type"
              required
              description="PDU outlet connector type"
            >
              <Input
                value={formData.pdu_outlet_type}
                onChange={(e) => updateFormData('pdu_outlet_type', e.target.value)}
                placeholder="C13, C19, L6-20, L6-30, etc."
              />
            </FormField>

            <FormField
              label="PDU Rack Position"
              description="Physical rack position of PDU (optional)"
            >
              <Input
                value={formData.pdu_rack_position || ''}
                onChange={(e) => updateFormData('pdu_rack_position', e.target.value)}
                placeholder="0U (bottom)"
              />
            </FormField>

            <FormField
              label="Rack Unit"
              required
              description="Physical rack unit position"
            >
              <Input
                value={formData.rack_unit}
                onChange={(e) => updateFormData('rack_unit', e.target.value)}
                placeholder="37"
              />
            </FormField>

            {/* Unsupported Transceiver Configuration */}
            <div className="col-span-2 border-t pt-4">
              <h4 className="text-sm font-medium mb-3">Unsupported Transceiver Configuration</h4>
              <div className="space-y-4">
                <div className="flex items-center space-x-2">
                  <Switch
                    id="transceiver-enabled"
                    checked={formData.unsupported_transceiver_enabled || false}
                    onCheckedChange={(checked: boolean) => updateFormData('unsupported_transceiver_enabled', checked)}
                  />
                  <Label htmlFor="transceiver-enabled" className="text-sm">
                    Enable unsupported transceiver unlock
                  </Label>
                </div>

                {formData.unsupported_transceiver_enabled && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pl-6">
                    <FormField
                      label="Vendor Name"
                      description="Transceiver vendor identifier"
                    >
                      <Input
                        value={formData.unsupported_transceiver_vendor || ''}
                        onChange={(e) => updateFormData('unsupported_transceiver_vendor', e.target.value)}
                        placeholder="DoubleZero"
                      />
                    </FormField>

                    <FormField
                      label="Unlock Code"
                      description="Hardware unlock code (8 characters)"
                    >
                      <Input
                        value={formData.unsupported_transceiver_code || ''}
                        onChange={(e) => updateFormData('unsupported_transceiver_code', e.target.value)}
                        placeholder="e.g. a1b2c3d4"
                        maxLength={8}
                      />
                    </FormField>
                  </div>
                )}
              </div>
            </div>
          </div>
        )

      case 2: // Network Configuration
        return (
          <div className="space-y-4">
            <FormField
              label="Router IP"
              required
              description="Primary router/loopback IP address"
            >
              <Input
                value={formData.router_ip}
                onChange={(e) => updateFormData('router_ip', e.target.value)}
                placeholder="10.0.0.1/32"
              />
            </FormField>

            {mode === 'create' && (<>
            <FormField
              label="Management Type"
              required
              description="How the device is managed"
            >
              <Select
                value={formData.management_type}
                onValueChange={(value) => updateFormData('management_type', value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MANAGEMENT_TYPES.map(type => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            {formData.management_type === 'inband_vrf_loopback' && (
              <>
                <FormField
                  label="VRF Name"
                  required
                  description="Management VRF name"
                >
                  <Input
                    value={formData.vrf_name}
                    onChange={(e) => updateFormData('vrf_name', e.target.value)}
                    placeholder="management"
                  />
                </FormField>

                <FormField
                  label="Loopback IP"
                  required
                  description="Management loopback IP address"
                >
                  <Input
                    value={formData.loopback_ip}
                    onChange={(e) => updateFormData('loopback_ip', e.target.value)}
                    placeholder="192.168.1.1/32"
                  />
                </FormField>
              </>
            )}

            {formData.management_type === 'oob_dedicated' && (
              <>
                <FormField
                  label="OOB Interface"
                  required
                  description="Management interface (e.g., Management1)"
                >
                  <Input
                    value={formData.oob_interface}
                    onChange={(e) => updateFormData('oob_interface', e.target.value)}
                    placeholder="Management1"
                  />
                </FormField>

                <FormField
                  label="OOB IP Address (CIDR)"
                  required
                  description="Management interface IP with CIDR notation"
                >
                  <Input
                    value={formData.oob_ip}
                    onChange={(e) => updateFormData('oob_ip', e.target.value)}
                    placeholder="192.168.100.10/24"
                  />
                </FormField>

                <FormField
                  label="OOB Gateway"
                  required
                  description="Management interface gateway IP"
                >
                  <Input
                    value={formData.oob_gateway}
                    onChange={(e) => updateFormData('oob_gateway', e.target.value)}
                    placeholder="192.168.100.1"
                  />
                </FormField>
              </>
            )}
            </>)}

            {/* DIA Configuration Section */}
            {mode === 'edit' && siteData && diaConnections.length > 0 && (
              <div className="mt-8">
                <DIAConfigurationSection
                  diaConnections={diaConnections}
                  onSave={handleDIAConfigSave}
                  onValidate={handleDIAConfigValidation}
                  isLoading={updateDIAConfig.isPending || validateDIAConfig.isPending}
                />
              </div>
            )}
          </div>
        )

      case 3: // Review
        return (
          <div className="space-y-4">
            <div className="space-y-6">
              {/* Basic Information Review */}
              <div className="space-y-2">
                <h4 className="text-sm font-medium">Basic Information</h4>
                <div className="bg-muted/50 rounded-lg p-4 space-y-2 text-sm">
                  <p><span className="font-medium">Site ID:</span> {formData.id}</p>
                  <p><span className="font-medium">Name:</span> {formData.name}</p>
                  <p><span className="font-medium">Location:</span> {formData.location}</p>
                  <p><span className="font-medium">Rack Location:</span> {formData.rack_location}</p>
                  <p><span className="font-medium">Status:</span> {formData.status}</p>
                  <p><span className="font-medium">Deployed Date:</span> {formData.deployed_date}</p>
                  <p><span className="font-medium">Demarc Panel:</span> {formData.demarc_panel || 'Not specified'}</p>
                </div>
              </div>

              {/* Device Information Review */}
              {mode === 'create' && <div className="space-y-2">
                <h4 className="text-sm font-medium">Device Information</h4>
                <div className="bg-muted/50 rounded-lg p-4 space-y-2 text-sm">
                  <p><span className="font-medium">Hostname:</span> {formData.hostname}</p>
                  <p><span className="font-medium">Model:</span> {formData.model}</p>
                  <p><span className="font-medium">Serial:</span> {formData.serial}</p>
                  <p><span className="font-medium">OS Version:</span> {formData.os_version}</p>
                  <p><span className="font-medium">Rack Unit:</span> {formData.rack_unit}</p>
                </div>
              </div>}

              {/* Network Configuration Review */}
              <div className="space-y-2">
                <h4 className="text-sm font-medium">Network Configuration</h4>
                <div className="bg-muted/50 rounded-lg p-4 space-y-2 text-sm">
                  <p><span className="font-medium">Router IP:</span> {formData.router_ip}</p>
                  {mode === 'create' && <p><span className="font-medium">Management Type:</span> {formData.management_type.replace(/_/g, ' ')}</p>}
                  {formData.vrf_name && <p><span className="font-medium">VRF Name:</span> {formData.vrf_name}</p>}
                  {formData.loopback_ip && <p><span className="font-medium">Loopback IP:</span> {formData.loopback_ip}</p>}
                  {formData.oob_interface && <p><span className="font-medium">OOB Interface:</span> {formData.oob_interface}</p>}
                  {formData.oob_ip && <p><span className="font-medium">OOB IP:</span> {formData.oob_ip}</p>}
                  {formData.oob_gateway && <p><span className="font-medium">OOB Gateway:</span> {formData.oob_gateway}</p>}
                  <p><span className="font-medium">Rack Dimensions:</span> {formData.rack_height} × {formData.rack_width} × {formData.rack_depth}</p>
                  <p><span className="font-medium">Max Ports:</span> {formData.max_ports}</p>
                  <p><span className="font-medium">Patch Panel Rack Unit:</span> {formData.patch_panel_rack_unit}</p>
                </div>
              </div>

              {/* Next Steps Info */}
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <h4 className="text-sm font-medium text-blue-900 mb-2">📋 Next Steps: Patch Matrix Configuration</h4>
                <p className="text-sm text-blue-700 mb-2">
                  After {mode === 'create' ? 'creating this site' : 'saving these changes'}, you can manage fiber connections via the <strong>Patch Matrix</strong> tab in the Site Detail view.
                </p>
                <ul className="text-xs text-blue-600 space-y-1 list-disc list-inside">
                  <li>Assign fibers to patch panel ports</li>
                  <li>Configure switch interface mappings</li>
                  <li>Edit connection details and descriptions</li>
                  <li>Manage DIA network configuration</li>
                </ul>
              </div>
            </div>
          </div>
        )

      default:
        return null
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">
            {mode === 'create' ? 'Create Site' : `Edit ${siteData?.metadata.name}`}
          </h1>
          <p className="text-muted-foreground">
            {mode === 'create' 
              ? 'Configure a new site deployment' 
              : 'Modify site deployment configuration'
            }
          </p>
        </div>
      </div>

      {/* Stepper and Mode Toggle */}
      <div className="px-4 flex items-center justify-between">
        <Stepper 
          steps={steps} 
          currentStep={currentStep} 
          clickable={mode === 'edit'}
          onStepClick={mode === 'edit' ? setCurrentStep : undefined}
        />
        <div className="flex items-center space-x-2">
          <span className="text-sm text-muted-foreground">
            {isAdvancedMode ? 'Advanced' : 'Wizard'}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsAdvancedMode(!isAdvancedMode)}
          >
            {isAdvancedMode ? 'Switch to Wizard' : 'Switch to Advanced'}
          </Button>
        </div>
      </div>

      {/* Wizard Mode Form Content */}
      {!isAdvancedMode && (
        <Card>
          <CardHeader>
            <CardTitle>{steps[currentStep].title}</CardTitle>
            <CardDescription>{steps[currentStep].description}</CardDescription>
          </CardHeader>
          <CardContent>
            {renderStepContent()}
          </CardContent>
        </Card>
      )}

      {/* Advanced Mode - Single Form */}
      {isAdvancedMode && (
        <Card>
          <CardHeader>
            <CardTitle>Site Deployment Configuration</CardTitle>
            <CardDescription>
              Complete all site deployment details in advanced mode
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-8">
            {/* Basic Information */}
            <div>
              <h3 className="text-lg font-semibold mb-4">Basic Information</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  label="Site ID"
                  required
                  description="Unique identifier for this site (e.g., ABC-XY1)"
                >
                  <Input
                    value={formData.id}
                    onChange={(e) => updateFormData('id', e.target.value)}
                    placeholder="ABC-XY1"
                    disabled={mode === 'edit'}
                  />
                </FormField>

                <FormField
                  label="Display Name"
                  required
                  description="Human-readable name for this site"
                >
                  <Input
                    value={formData.name}
                    onChange={(e) => updateFormData('name', e.target.value)}
                    placeholder="Example XY1 DZD"
                  />
                </FormField>

                <FormField
                  label="Site Name"
                  required
                  description="Technical site identifier"
                >
                  <Input
                    value={formData.site_name}
                    onChange={(e) => updateFormData('site_name', e.target.value)}
                    placeholder="Example XY1 DZD"
                  />
                </FormField>

                <FormField
                  label="Location"
                  required
                  description="Physical address or description"
                >
                  <Input
                    value={formData.location}
                    onChange={(e) => updateFormData('location', e.target.value)}
                    placeholder="21715 Filigree Ct, Ashburn, VA 20147"
                  />
                </FormField>

                <FormField
                  label="Rack Location"
                  required
                  description="Specific rack position in the datacenter"
                >
                  <Input
                    value={formData.rack_location}
                    onChange={(e) => updateFormData('rack_location', e.target.value)}
                    placeholder="Suite 123, Row A, Rack 15"
                  />
                </FormField>

                <FormField
                  label="Status"
                  required
                  description="Current deployment status"
                >
                  <Select 
                    value={formData.status} 
                    onValueChange={(value) => updateFormData('status', value)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SITE_STATUSES.map(status => (
                        <SelectItem key={status} value={status}>
                          {status.charAt(0).toUpperCase() + status.slice(1)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>

                <FormField
                  label="Deployed Date"
                  required
                  description="Date when this site was deployed"
                >
                  <Input
                    type="date"
                    value={formData.deployed_date}
                    onChange={(e) => updateFormData('deployed_date', e.target.value)}
                  />
                </FormField>

                <FormField
                  label="Demarc Panel"
                  description="Patch panel or demarcation panel identifier"
                >
                  <Input
                    value={formData.demarc_panel}
                    onChange={(e) => updateFormData('demarc_panel', e.target.value)}
                    placeholder="e.g., PP-TBD-E, Panel-A1, TBD"
                  />
                </FormField>
              </div>
            </div>

            {/* Device Configuration */}
            {mode === 'edit' ? (
              <div className="border-t pt-6">
                <h3 className="text-lg font-semibold mb-4">Devices</h3>
                <div className="bg-muted/50 rounded-lg p-4 text-sm text-muted-foreground">
                  Devices and their management are added and edited on the site's <strong>Devices</strong> tab.
                </div>
              </div>
            ) : (
            <div className="border-t pt-6">
              <h3 className="text-lg font-semibold mb-4">Device Configuration</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  label="Hostname"
                  required
                  description="Device hostname for management"
                >
                  <Input
                    value={formData.hostname}
                    onChange={(e) => updateFormData('hostname', e.target.value)}
                    placeholder="abc-xy1-dzd-cr01"
                  />
                </FormField>

                <FormField
                  label="Serial Number"
                  required
                  description="Hardware serial number"
                >
                  <Input
                    value={formData.serial}
                    onChange={(e) => updateFormData('serial', e.target.value)}
                    placeholder="JPE12345678"
                  />
                </FormField>

                <FormField
                  label="Device Model"
                  required
                  description="Hardware model number"
                >
                  <Select
                    value={formData.model}
                    onValueChange={(value) => updateFormData('model', value)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select device model" />
                    </SelectTrigger>
                    <SelectContent>
                      {DEVICE_MODELS.map(model => (
                        <SelectItem key={model} value={model}>
                          {model}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>

                <FormField
                  label="OS Version"
                  required
                  description="Operating system version"
                >
                  <Input
                    value={formData.os_version}
                    onChange={(e) => updateFormData('os_version', e.target.value)}
                    placeholder="4.31.2F"
                  />
                </FormField>

                <FormField
                  label="EOS Image URL"
                  description="URL to EOS firmware image"
                >
                  <Input
                    value={formData.eos_image_url}
                    onChange={(e) => updateFormData('eos_image_url', e.target.value)}
                    placeholder="https://example.com/eos-4.31.2F.swi"
                  />
                </FormField>

                <FormField
                  label="Power Circuits"
                  required
                  description="Power circuit assignments"
                >
                  <Input
                    value={formData.power_circuits}
                    onChange={(e) => updateFormData('power_circuits', e.target.value)}
                    placeholder="A1, A2"
                  />
                </FormField>

                <FormField
                  label="Rack Unit"
                  required
                  description="Physical rack unit position"
                >
                  <Input
                    value={formData.rack_unit}
                    onChange={(e) => updateFormData('rack_unit', e.target.value)}
                    placeholder="37"
                  />
                </FormField>
              </div>
            </div>
            )}

            {/* Network Configuration */}
            <div className="border-t pt-6">
              <h3 className="text-lg font-semibold mb-4">Network Configuration</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  label="Router IP"
                  required
                  description="Primary router/loopback IP address"
                >
                  <Input
                    value={formData.router_ip}
                    onChange={(e) => updateFormData('router_ip', e.target.value)}
                    placeholder="10.0.0.1/32"
                  />
                </FormField>

                {mode === 'create' && (<>
                <FormField
                  label="Management Type"
                  required
                  description="How the device is managed"
                >
                  <Select
                    value={formData.management_type}
                    onValueChange={(value) => updateFormData('management_type', value)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MANAGEMENT_TYPES.map(type => (
                        <SelectItem key={type.value} value={type.value}>
                          {type.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>

                {formData.management_type === 'inband_vrf_loopback' && (
                  <>
                    <FormField
                      label="VRF Name"
                      required
                      description="Management VRF name"
                    >
                      <Input
                        value={formData.vrf_name}
                        onChange={(e) => updateFormData('vrf_name', e.target.value)}
                        placeholder="management"
                      />
                    </FormField>

                    <FormField
                      label="Loopback IP"
                      required
                      description="Management loopback IP address"
                    >
                      <Input
                        value={formData.loopback_ip}
                        onChange={(e) => updateFormData('loopback_ip', e.target.value)}
                        placeholder="192.168.1.1/32"
                      />
                    </FormField>
                  </>
                )}

                {formData.management_type === 'oob_dedicated' && (
                  <>
                    <FormField
                      label="OOB Interface"
                      required
                      description="Management interface (e.g., Management1)"
                    >
                      <Input
                        value={formData.oob_interface}
                        onChange={(e) => updateFormData('oob_interface', e.target.value)}
                        placeholder="Management1"
                      />
                    </FormField>

                    <FormField
                      label="OOB IP Address (CIDR)"
                      required
                      description="Management interface IP with CIDR notation"
                    >
                      <Input
                        value={formData.oob_ip}
                        onChange={(e) => updateFormData('oob_ip', e.target.value)}
                        placeholder="192.168.100.10/24"
                      />
                    </FormField>

                    <FormField
                      label="OOB Gateway"
                      required
                      description="Management interface gateway IP"
                    >
                      <Input
                        value={formData.oob_gateway}
                        onChange={(e) => updateFormData('oob_gateway', e.target.value)}
                        placeholder="192.168.100.1"
                      />
                    </FormField>
                  </>
                )}
                </>)}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
                <FormField
                  label="Rack Height"
                  required
                  description="Rack height specification"
                >
                  <Input
                    value={formData.rack_height}
                    onChange={(e) => updateFormData('rack_height', e.target.value)}
                    placeholder="42U"
                  />
                </FormField>

                <FormField
                  label="Rack Depth"
                  required
                  description="Rack depth specification"
                >
                  <Input
                    value={formData.rack_depth}
                    onChange={(e) => updateFormData('rack_depth', e.target.value)}
                    placeholder="800mm"
                  />
                </FormField>

                <FormField
                  label="Rack Width"
                  required
                  description="Rack width specification"
                >
                  <Input
                    value={formData.rack_width}
                    onChange={(e) => updateFormData('rack_width', e.target.value)}
                    placeholder="600mm"
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                <FormField
                  label="Max Ports"
                  required
                  description="Maximum patch panel ports"
                >
                  <Input
                    type="number"
                    value={formData.max_ports}
                    onChange={(e) => updateFormData('max_ports', parseInt(e.target.value) || 0)}
                    placeholder="24"
                  />
                </FormField>

                <FormField
                  label="Patch Panel Rack Unit"
                  required
                  description="Patch panel rack position"
                >
                  <Input
                    value={formData.patch_panel_rack_unit}
                    onChange={(e) => updateFormData('patch_panel_rack_unit', e.target.value)}
                    placeholder="44"
                  />
                </FormField>
              </div>
            </div>

            {/* Next Steps - Patch Matrix */}
            <div className="border-t pt-6">
              <h3 className="text-lg font-semibold mb-4">Next Steps: Patch Matrix Configuration</h3>
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <div className="flex items-center mb-3">
                  <svg className="w-6 h-6 text-blue-600 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="font-medium text-blue-900">Manage Fiber Connections After Saving</span>
                </div>
                <p className="text-sm text-blue-700 mb-3">
                  After {mode === 'create' ? 'creating this site' : 'saving these changes'}, you can manage fiber connections via the <strong>Patch Matrix</strong> tab in the Site Detail view.
                </p>
                <ul className="text-xs text-blue-600 space-y-1 list-disc list-inside pl-2">
                  <li>Assign fibers to patch panel ports</li>
                  <li>Configure switch interface mappings with hardware validation</li>
                  <li>Edit connection details, descriptions, and cables</li>
                  <li>Manage DIA network configuration (IP addresses, gateways, DNS)</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Navigation */}
      <div className="flex items-center justify-between">
        <div>
          {!isAdvancedMode && currentStep > 0 && (
            <Button variant="outline" onClick={prevStep}>
              <ArrowLeft className="w-4 h-4 mr-2" />
              Previous
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={onCancel}>
            <X className="w-4 h-4 mr-2" />
            Cancel
          </Button>

          {isAdvancedMode ? (
            <Button onClick={handleSubmit}>
              <Save className="w-4 h-4 mr-2" />
              {mode === 'create' ? 'Create Site' : 'Save Changes'}
            </Button>
          ) : mode === 'edit' ? (
            <Button onClick={handleSubmit}>
              <Save className="w-4 h-4 mr-2" />
              Save Changes
            </Button>
          ) : currentStep < steps.length - 1 ? (
            <Button onClick={nextStep}>
              Next
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          ) : (
            <Button onClick={handleSubmit}>
              <Save className="w-4 h-4 mr-2" />
              Create Site
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
