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
  Globe, 
  Plus, 
  Trash2, 
  ChevronDown, 
  ChevronUp,
  AlertCircle,
  Info
} from 'lucide-react'
import { PROVIDER_OPTIONS, DEFAULT_DNS_SERVERS } from '../../../../shared/constants'

// DIA Configuration validation schema
const dnsServerSchema = z.object({
  ip: z.string().min(1, 'DNS IP is required'),
  hostname: z.string().min(1, 'DNS hostname is required'),
})

const extraPrefixSchema = z.object({
  prefix: z.string().min(1, 'Prefix is required'),
  next_hop: z.string().min(1, 'Next hop is required'),
  description: z.string().min(1, 'Description is required'),
  vlan: z.number().int().min(1, 'VLAN must be at least 1').max(4094, 'VLAN must be at most 4094'),
})

const diaConfigSchema = z.object({
  connectionId: z.string().min(1, 'Connection ID is required'),
  ip_address: z.string().min(1, 'IP address is required'),
  gateway: z.string().min(1, 'Gateway is required'),
  provider: z.string().min(1, 'Provider is required'),
  circuit_id: z.string().min(1, 'Circuit ID is required'),
  access_control: z.boolean().default(true),
  dns_servers: z.array(dnsServerSchema).default([]),
  extra_prefixes: z.array(extraPrefixSchema).default([]),
})

export type DIAConfigFormData = z.infer<typeof diaConfigSchema>

export interface DIAConnection {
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
    extra_prefixes?: Array<{
      prefix: string
      next_hop: string
      description: string
      vlan: number
    }>
    // Allow for additional fields from patch matrix
    [key: string]: any
  } | null
}

interface DIAConfigurationSectionProps {
  diaConnections: DIAConnection[]
  onSave: (connectionId: string, config: DIAConfigFormData) => Promise<void>
  onValidate?: (config: Partial<DIAConfigFormData>) => Promise<{ valid: boolean; errors: any[]; warnings: any[] }>
  isLoading?: boolean
  className?: string
}

// Local FormField wrapper to maintain compatibility
const FormField = ({ label, required, description, children }: { label: string, required?: boolean, description?: string, children: React.ReactNode }) => (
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
);

export function DIAConfigurationSection({
  diaConnections,
  onSave,
  onValidate,
  isLoading = false,
  className = ''
}: DIAConfigurationSectionProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [selectedConnectionId, setSelectedConnectionId] = useState<string>('')
  const [validationState, setValidationState] = useState<{
    valid: boolean
    errors: any[]
    warnings: any[]
  }>({ valid: true, errors: [], warnings: [] })

  // Provider options from centralized constants
  const providerOptions = PROVIDER_OPTIONS

  // Get selected connection
  const selectedConnection = diaConnections.find(conn => conn.id === selectedConnectionId)

  // Form setup
  const form = useForm<z.input<typeof diaConfigSchema>, unknown, DIAConfigFormData>({
    resolver: zodResolver(diaConfigSchema),
    defaultValues: {
      connectionId: '',
      ip_address: '',
      gateway: '',
      provider: '',
      circuit_id: '',
      access_control: true,
      dns_servers: [],
      extra_prefixes: [],
    },
    mode: 'onBlur',
  })

  const { fields: dnsFields, append: appendDns, remove: removeDns } = useFieldArray({
    control: form.control,
    name: 'dns_servers',
  })

  const { fields: prefixFields, append: appendPrefix, remove: removePrefix } = useFieldArray({
    control: form.control,
    name: 'extra_prefixes',
  })

  // Load connection data when selection changes
  useEffect(() => {
    if (selectedConnection && selectedConnection.ipConfig) {
      const config = selectedConnection.ipConfig
      form.reset({
        connectionId: selectedConnection.id,
        ip_address: config.ip_address || '',
        gateway: config.gateway || '',
        provider: config.provider || '',
        circuit_id: config.circuit_id || '',
        access_control: config.access_control ?? true,
        dns_servers: config.dns_servers || [],
        extra_prefixes: config.extra_prefixes || [],
      })
    } else if (selectedConnection) {
      form.reset({
        connectionId: selectedConnection.id,
        ip_address: '',
        gateway: '',
        provider: '',
        circuit_id: '',
        access_control: true,
        dns_servers: [],
        extra_prefixes: [],
      })
    }
  }, [selectedConnection, form])

  // Validate form data
  const handleValidation = async (data: Partial<DIAConfigFormData>) => {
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
  const handleSubmit = async (data: DIAConfigFormData) => {
    try {
      await handleValidation(data)
      if (validationState.errors.length === 0) {
        await onSave(data.connectionId, data)
      }
    } catch (error) {
      console.error('Save error:', error)
    }
  }

  // Add new DNS server
  const addDnsServer = () => {
    appendDns({ ip: '', hostname: '' })
  }

  // Add new extra prefix
  const addExtraPrefix = () => {
    // Find next available VLAN ID
    const usedVlans = (form.getValues('extra_prefixes') ?? []).map(p => p.vlan)
    let nextVlan = 100
    while (usedVlans.includes(nextVlan)) {
      nextVlan++
    }

    appendPrefix({
      prefix: '',
      next_hop: '',
      description: '',
      vlan: nextVlan,
    })
  }

  // Use default DNS servers from centralized constants
  const defaultDnsServers = DEFAULT_DNS_SERVERS.slice(0, 2) // Get first 2 as default suggestions

  if (diaConnections.length === 0) {
    return (
      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription>
          No DIA connections found for this site. DIA connections must be created in the patch matrix first.
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <Card className={className}>
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CardHeader>
          <CollapsibleTrigger asChild>
            <div className="flex items-center justify-between cursor-pointer">
              <div className="flex items-center space-x-2">
                <Globe className="w-5 h-5 text-blue-600" />
                <div>
                  <CardTitle className="text-lg">DIA IP Configuration</CardTitle>
                  <CardDescription>
                    Configure IP settings for {diaConnections.length} DIA connection{diaConnections.length !== 1 ? 's' : ''}
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                {diaConnections.some(c => c.ipConfig) && (
                  <Badge variant="secondary">
                    {diaConnections.filter(c => c.ipConfig).length} Configured
                  </Badge>
                )}
                {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </div>
          </CollapsibleTrigger>
        </CardHeader>

        <CollapsibleContent>
          <CardContent className="space-y-6">
            {/* Connection Selection */}
            <FormField label="DIA Connection" required>
              <Select
                value={selectedConnectionId}
                onChange={setSelectedConnectionId}
                options={[
                  { value: '', label: 'Select DIA connection...' },
                  ...diaConnections.map(conn => ({
                    value: conn.id,
                    label: `${conn.description} (${conn.patchPanelPort} → ${conn.switchInterface})`
                  }))
                ]}
                placeholder="Select DIA connection..."
              />
            </FormField>

            {selectedConnection && (
              <FormProvider {...form}>
                <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                  {/* Primary IP Configuration */}
                <div className="space-y-4">
                  <div className="flex items-center space-x-2">
                    <Network className="w-4 h-4 text-blue-600" />
                    <h4 className="font-medium">Primary IP Configuration</h4>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField label="IP Address/CIDR" required>
                      <Controller
                        name="ip_address"
                        control={form.control}
                        render={({ field, fieldState }) => (
                          <Input
                            {...field}
                            placeholder="192.168.1.10/29"
                            className={fieldState.error ? 'border-red-500' : ''}
                          />
                        )}
                      />
                    </FormField>

                    <FormField label="Gateway" required>
                      <Controller
                        name="gateway"
                        control={form.control}
                        render={({ field, fieldState }) => (
                          <Input
                            {...field}
                            placeholder="192.168.1.9"
                            className={fieldState.error ? 'border-red-500' : ''}
                          />
                        )}
                      />
                    </FormField>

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
                      description="Provider circuit identifier"
                    >
                      <Controller
                        name="circuit_id"
                        control={form.control}
                        render={({ field, fieldState }) => (
                          <Input
                            {...field}
                            placeholder="Circuit ID"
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
                          id="access_control"
                          checked={field.value}
                          onChange={field.onChange}
                          className="rounded"
                        />
                      )}
                    />
                    <label htmlFor="access_control" className="text-sm">
                      Enable access control
                    </label>
                  </div>
                </div>

                {/* DNS Servers */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Server className="w-4 h-4 text-blue-600" />
                      <h4 className="font-medium">DNS Servers</h4>
                    </div>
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

                  {dnsFields.length === 0 && (
                    <div className="text-sm text-muted-foreground">
                      Suggested DNS servers:
                      {defaultDnsServers.map((dns, index) => (
                        <Button
                          key={index}
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => appendDns(dns)}
                          className="ml-2"
                        >
                          {dns.ip} ({dns.hostname})
                        </Button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Extra Prefixes */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Network className="w-4 h-4 text-blue-600" />
                      <h4 className="font-medium">Extra IP Prefixes</h4>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addExtraPrefix}
                    >
                      <Plus className="w-4 h-4 mr-2" />
                      Add IP Block
                    </Button>
                  </div>

                  {prefixFields.map((field, index) => (
                    <Card key={field.id} className="p-4">
                      <div className="flex items-start justify-between mb-4">
                        <h5 className="font-medium">IP Block {index + 1}</h5>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removePrefix(index)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <FormField label="Prefix" required>
                          <Controller
                            name={`extra_prefixes.${index}.prefix`}
                            control={form.control}
                            render={({ field }) => (
                              <Input {...field} placeholder="203.0.113.16/28" />
                            )}
                          />
                        </FormField>

                        <FormField label="Next Hop" required>
                          <Controller
                            name={`extra_prefixes.${index}.next_hop`}
                            control={form.control}
                            render={({ field }) => (
                              <Input {...field} placeholder="192.168.1.10" />
                            )}
                          />
                        </FormField>

                        <FormField label="VLAN ID" required>
                          <Controller
                            name={`extra_prefixes.${index}.vlan`}
                            control={form.control}
                            render={({ field }) => (
                              <Input
                                {...field}
                                type="number"
                                min="1"
                                max="4094"
                                onChange={e => field.onChange(parseInt(e.target.value))}
                                placeholder="100"
                              />
                            )}
                          />
                        </FormField>

                        <FormField label="Description" required>
                          <Controller
                            name={`extra_prefixes.${index}.description`}
                            control={form.control}
                            render={({ field }) => (
                              <Input {...field} placeholder="Customer IP block" />
                            )}
                          />
                        </FormField>
                      </div>
                    </Card>
                  ))}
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
                    {isLoading ? 'Saving...' : 'Save Configuration'}
                  </Button>
                </div>
                </form>
              </FormProvider>
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  )
}
