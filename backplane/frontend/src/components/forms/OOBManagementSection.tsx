import React, { useState, useEffect } from 'react'
import { useForm, Controller, useFieldArray, FormProvider } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SimpleSelect as Select } from '@/components/ui/simple-select'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { 
  Network, 
  Server, 
  Shield, 
  Plus, 
  Trash2, 
  ChevronDown, 
  ChevronUp,
  AlertCircle,
  Info,
  Cable
} from 'lucide-react'
import { PROVIDER_OPTIONS, DEFAULT_DNS_SERVERS } from '../../../../shared/constants'

// OOB Management Configuration validation schema
const dnsServerSchema = z.object({
  ip: z.string().min(1, 'DNS IP is required'),
  hostname: z.string().min(1, 'DNS hostname is required'),
})

const oobConfigSchema = z.object({
  // Management Network Configuration
  management_type: z.literal('oob_dedicated'),
  oob_ip: z.string().min(1, 'Management IP is required'),
  oob_gateway: z.string().min(1, 'Gateway is required'),
  oob_interface: z.string().default('Management1'),
  
  // Connection Configuration
  ip_address: z.string().min(1, 'IP address is required'),
  gateway: z.string().min(1, 'Gateway is required'),
  provider: z.string().min(1, 'Provider is required'),
  circuit_id: z.string().min(1, 'Circuit ID is required'),
  access_control: z.boolean().default(true),
  dns_servers: z.array(dnsServerSchema).default([]),
})

export type OOBConfigFormData = z.infer<typeof oobConfigSchema>

export interface OOBManagementConnection {
  id: string
  patchPanelPort: string
  switchInterface: string
  connectorType: string
  cableType: string
  description: string
  ipConfig?: {
    ip_address?: string
    gateway?: string
    provider?: string
    circuit_id?: string
    access_control?: boolean
    dns_servers?: Array<{ ip: string; hostname: string }>
    [key: string]: any
  } | null
}

interface OOBManagementSectionProps {
  oobConnection: OOBManagementConnection | null
  managementConfig?: {
    type: string
    oob_ip?: string
    oob_gateway?: string
    oob_interface?: string
  }
  onSave: (config: OOBConfigFormData) => Promise<void>
  onValidate?: (config: Partial<OOBConfigFormData>) => Promise<{ valid: boolean; errors: any[]; warnings: any[] }>
  isLoading?: boolean
  className?: string
}

// Local FormField wrapper
const FormField = ({ label, required, description, children }: { 
  label: string
  required?: boolean
  description?: string
  children: React.ReactNode 
}) => (
  <div className="space-y-2">
    <Label className="text-sm font-medium leading-none">
      {label}
      {required && <span className="text-destructive ml-1">*</span>}
    </Label>
    <div className="space-y-1">
      {children}
      {description && <p className="text-xs text-muted-foreground">{description}</p>}
    </div>
  </div>
)

export function OOBManagementSection({
  oobConnection,
  managementConfig,
  onSave,
  onValidate,
  isLoading = false,
  className = ''
}: OOBManagementSectionProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [validationState, setValidationState] = useState<{
    valid: boolean
    errors: any[]
    warnings: any[]
  }>({ valid: true, errors: [], warnings: [] })

  const isOOBMode = managementConfig?.type === 'oob_dedicated'

  // Provider options from centralized constants
  const providerOptions = PROVIDER_OPTIONS

  // Form setup
  const form = useForm<z.input<typeof oobConfigSchema>, unknown, OOBConfigFormData>({
    resolver: zodResolver(oobConfigSchema),
    defaultValues: {
      management_type: 'oob_dedicated',
      oob_ip: managementConfig?.oob_ip || '',
      oob_gateway: managementConfig?.oob_gateway || '',
      oob_interface: managementConfig?.oob_interface || 'Management1',
      ip_address: '',
      gateway: '',
      provider: '',
      circuit_id: '',
      access_control: true,
      dns_servers: [],
    },
    mode: 'onBlur',
  })

  const { fields: dnsFields, append: appendDns, remove: removeDns } = useFieldArray({
    control: form.control,
    name: 'dns_servers',
  })

  // Load connection data when component mounts or data changes
  useEffect(() => {
    if (oobConnection && oobConnection.ipConfig) {
      const config = oobConnection.ipConfig
      form.reset({
        management_type: 'oob_dedicated',
        oob_ip: managementConfig?.oob_ip || config.ip_address || '',
        oob_gateway: managementConfig?.oob_gateway || config.gateway || '',
        oob_interface: managementConfig?.oob_interface || 'Management1',
        ip_address: config.ip_address || '',
        gateway: config.gateway || '',
        provider: config.provider || '',
        circuit_id: config.circuit_id || '',
        access_control: config.access_control ?? true,
        dns_servers: config.dns_servers || [],
      })
    } else if (managementConfig) {
      form.reset({
        management_type: 'oob_dedicated',
        oob_ip: managementConfig.oob_ip || '',
        oob_gateway: managementConfig.oob_gateway || '',
        oob_interface: managementConfig.oob_interface || 'Management1',
        ip_address: '',
        gateway: '',
        provider: '',
        circuit_id: '',
        access_control: true,
        dns_servers: [],
      })
    }
  }, [oobConnection, managementConfig, form])

  // Validate form data
  const handleValidation = async (data: Partial<OOBConfigFormData>) => {
    if (onValidate) {
      try {
        const result = await onValidate(data)
        setValidationState(result)
        return result
      } catch (error) {
        console.error('Validation error:', error)
        return { valid: false, errors: [{ field: 'general', message: 'Validation failed' }], warnings: [] }
      }
    }
    return { valid: true, errors: [], warnings: [] }
  }

  // Handle form submission
  const handleSubmit = async (data: OOBConfigFormData) => {
    try {
      await handleValidation(data)
      if (validationState.errors.length === 0) {
        await onSave(data)
        setIsOpen(false)
      }
    } catch (error) {
      console.error('Save error:', error)
    }
  }

  // Add new DNS server
  const addDnsServer = () => {
    appendDns({ ip: '', hostname: '' })
  }

  // Add default DNS servers from centralized constants
  const addDefaultDnsServers = () => {
    DEFAULT_DNS_SERVERS.slice(0, 2).forEach(dns => appendDns(dns))
  }

  if (!oobConnection) {
    return (
      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription>
          No OOB management connection found for this site. To use OOB management, you must first 
          create a management connection in the patch matrix with connection type "management_oob".
        </AlertDescription>
      </Alert>
    )
  }

  const isConfigured = oobConnection.ipConfig?.ip_address && isOOBMode

  return (
    <Card className={className}>
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CardHeader>
          <CollapsibleTrigger asChild>
            <div className="flex items-center justify-between cursor-pointer">
              <div className="flex items-center space-x-2">
                <Shield className="w-5 h-5 text-blue-600" />
                <div>
                  <CardTitle className="text-lg">Out-of-Band Management Configuration</CardTitle>
                  <CardDescription>
                    Configure dedicated management interface with VRF isolation
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                {isConfigured && (
                  <Badge variant="secondary" className="bg-green-50 text-green-700">
                    Configured
                  </Badge>
                )}
                {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </div>
          </CollapsibleTrigger>
        </CardHeader>

        <CollapsibleContent>
          <CardContent className="space-y-6">
            {/* Information Banner */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <div className="flex items-start space-x-2">
                <Info className="w-4 h-4 text-blue-600 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-medium text-blue-900 text-sm">Management VRF Architecture</h4>
                  <p className="text-xs text-blue-800">
                    OOB management uses a dedicated Management VRF (MGMT) for complete routing isolation 
                    between management and production traffic. SSH, SNMP, DNS, and Syslog operate 
                    exclusively through the OOB interface with ACL-based access control.
                  </p>
                </div>
              </div>
            </div>

            {/* Physical Connection Info */}
            <div>
              <div className="flex items-center space-x-2 pb-2 border-b mb-4">
                <Cable className="w-4 h-4 text-blue-600" />
                <h4 className="font-medium">Physical Connection</h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">Patch Panel Port:</span>
                  <span className="ml-2 font-mono">{oobConnection.patchPanelPort}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Switch Interface:</span>
                  <span className="ml-2 font-mono">{oobConnection.switchInterface}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Connector:</span>
                  <span className="ml-2">{oobConnection.connectorType}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Cable:</span>
                  <span className="ml-2">{oobConnection.cableType}</span>
                </div>
              </div>
            </div>

            <FormProvider {...form}>
              <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                {/* Management VRF Configuration */}
                <div className="space-y-4">
                  <div className="flex items-center space-x-2">
                    <Shield className="w-4 h-4 text-blue-600" />
                    <h4 className="font-medium">Management VRF Configuration</h4>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <FormField 
                      label="Management IP/CIDR" 
                      required
                      description="IP address for Management VRF"
                    >
                      <Controller
                        name="oob_ip"
                        control={form.control}
                        render={({ field, fieldState }) => (
                          <Input
                            {...field}
                            placeholder="192.168.100.10/24"
                            className={fieldState.error ? 'border-red-500' : ''}
                          />
                        )}
                      />
                    </FormField>

                    <FormField 
                      label="Gateway" 
                      required
                      description="Gateway for Management VRF"
                    >
                      <Controller
                        name="oob_gateway"
                        control={form.control}
                        render={({ field, fieldState }) => (
                          <Input
                            {...field}
                            placeholder="192.168.100.1"
                            className={fieldState.error ? 'border-red-500' : ''}
                          />
                        )}
                      />
                    </FormField>

                    <FormField 
                      label="Interface" 
                      required
                      description="Usually Management1"
                    >
                      <Controller
                        name="oob_interface"
                        control={form.control}
                        render={({ field }) => (
                          <Input
                            {...field}
                            placeholder="Management1"
                          />
                        )}
                      />
                    </FormField>
                  </div>
                </div>

                {/* Circuit Information */}
                <div className="space-y-4">
                  <div className="flex items-center space-x-2">
                    <Network className="w-4 h-4 text-blue-600" />
                    <h4 className="font-medium">Circuit Information</h4>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField label="Provider" required>
                      <Controller
                        name="provider"
                        control={form.control}
                        render={({ field }) => (
                          <Select
                            value={field.value}
                            onChange={field.onChange}
                            options={providerOptions}
                          />
                        )}
                      />
                    </FormField>

                    <FormField 
                      label="Circuit ID" 
                      required
                      description="OOB provider circuit identifier"
                    >
                      <Controller
                        name="circuit_id"
                        control={form.control}
                        render={({ field, fieldState }) => (
                          <Input
                            {...field}
                            placeholder="MGMT-ABC-XY1-001"
                            className={fieldState.error ? 'border-red-500' : ''}
                          />
                        )}
                      />
                    </FormField>
                  </div>

                  <div className="flex items-center space-x-2">
                    <Controller
                      name="access_control"
                      control={form.control}
                      render={({ field }) => (
                        <input
                          type="checkbox"
                          id="oob_access_control"
                          checked={field.value}
                          onChange={field.onChange}
                          className="rounded"
                        />
                      )}
                    />
                    <label htmlFor="oob_access_control" className="text-sm">
                      Enable access control (applies MGMT-INBOUND ACL)
                    </label>
                  </div>
                </div>

                {/* DNS Servers */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Server className="w-4 h-4 text-blue-600" />
                      <h4 className="font-medium">DNS Servers (Management VRF)</h4>
                    </div>
                    <div className="flex space-x-2">
                      {dnsFields.length === 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={addDefaultDnsServers}
                        >
                          Add Default DNS
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addDnsServer}
                      >
                        <Plus className="w-4 h-4 mr-2" />
                        Add DNS Server
                      </Button>
                    </div>
                  </div>

                  {dnsFields.map((field, index) => (
                    <div key={field.id} className="flex items-end space-x-2">
                      <div className="flex-1">
                        <FormField label="DNS IP" required>
                          <Controller
                            name={`dns_servers.${index}.ip`}
                            control={form.control}
                            render={({ field }) => (
                              <Input {...field} placeholder="8.8.8.8" />
                            )}
                          />
                        </FormField>
                      </div>
                      <div className="flex-1">
                        <FormField label="Hostname" required>
                          <Controller
                            name={`dns_servers.${index}.hostname`}
                            control={form.control}
                            render={({ field }) => (
                              <Input {...field} placeholder="dns.google" />
                            )}
                          />
                        </FormField>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeDns(index)}
                        className="mb-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                </div>

                {/* Security Notice */}
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
                  <div className="flex items-start space-x-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5" />
                    <div>
                      <h4 className="font-medium text-amber-900 text-sm">Security Configuration</h4>
                      <p className="text-xs text-amber-800 mt-1">
                        When access control is enabled, an ACL (MGMT-INBOUND) will be applied to the 
                        management interface, restricting SSH and SNMP access to whitelisted IPs only. 
                        The Management VRF provides routing isolation from production traffic.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Validation Results */}
                {validationState.errors.length > 0 && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      <div className="space-y-1">
                        {validationState.errors.map((error, index) => (
                          <div key={index}>{error.message}</div>
                        ))}
                      </div>
                    </AlertDescription>
                  </Alert>
                )}

                {validationState.warnings.length > 0 && (
                  <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      <div className="space-y-1">
                        {validationState.warnings.map((warning, index) => (
                          <div key={index}>{warning.message}</div>
                        ))}
                      </div>
                    </AlertDescription>
                  </Alert>
                )}

                {/* Action Buttons */}
                <div className="flex justify-end space-x-2 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleValidation(form.getValues())}
                    disabled={isLoading}
                  >
                    Validate Configuration
                  </Button>
                  <Button
                    type="submit"
                    disabled={isLoading}
                  >
                    {isLoading ? 'Saving...' : 'Save OOB Configuration'}
                  </Button>
                </div>
              </form>
            </FormProvider>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  )
}

