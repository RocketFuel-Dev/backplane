import { useState, useEffect } from 'react'
import { useForm, useFieldArray, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SimpleSelect as Select } from '@/components/ui/simple-select'
import { FormField } from '@/components/ui/form-field'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Stepper, Step } from '@/components/ui/stepper'
import { Badge } from '@/components/ui/badge'
import { Plus, Trash2, Server, Network, Cable, MapPin, Settings } from 'lucide-react'
import { useSites, useFiberProviders } from '@/api/hooks'
import { FiberDeploymentType } from '../../../../shared/types'
import { SITE_STATUSES, FIBER_TYPES, CONNECTOR_TYPES, CABLE_TYPES } from '../../../../shared/constants'

// Form validation schema matching backend requirements
const fiberFormSchema = z.object({
  metadata: z.object({
    name: z.string().min(1, 'Name is required'),
    type: z.enum(FIBER_TYPES as any),
    provider: z.string().min(1, 'Provider is required'),
    bandwidth: z.string().min(1, 'Bandwidth is required'),
    status: z.enum(SITE_STATUSES as any),
    installed_date: z.string().min(1, 'Installation date is required'),
  }),
  circuit: z.object({
    circuit_id: z.string().min(1, 'Circuit ID is required'),
    provider_reference: z.string().min(1, 'Provider reference is required'),
    diversity: z.string().min(1, 'Diversity is required'),
    protection: z.string().min(1, 'Protection is required'),
  }),
  connection_relationship: z.object({
    our_role: z.enum(['a_side', 'z_side']),
    partner_company: z.string().optional(), // Made optional
    partner_contact: z.object({
      name: z.string().optional(),
      title: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().email('Must be a valid email').optional().or(z.literal('')),
    }).optional(),
  }),
  company_information: z.object({
    legal_name: z.string().optional(),
    short_name: z.string().optional(),
    contact: z.object({
      primary: z.object({
        name: z.string().optional(),
        title: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
      }).optional(),
      authorized_signatory: z.object({
        name: z.string().optional(),
        title: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
      }).optional(),
    }).optional(),
    business_address: z.string().optional(),
  }).optional(), // Company information is optional
  endpoints: z.array(z.object({
    site_id: z.string().min(1, 'Site ID is required'),
    location: z.string().min(1, 'Location is required'),
    datacenter: z.string().min(1, 'Datacenter is required'),
    port: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val), // Made optional for patch matrix assignment
    cable_type: z.string().optional().or(z.literal('')),
    connector_type: z.string().optional().or(z.literal('')),
    interface: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val), // Made optional for patch matrix assignment
  })).min(1, 'At least one endpoint is required'),
})

type FiberFormData = z.infer<typeof fiberFormSchema>

interface FiberFormProps {
  mode: 'create' | 'edit'
  initialData?: Partial<FiberDeploymentType>
  onSubmit: (data: FiberFormData) => Promise<void>
  onCancel: () => void
  isLoading?: boolean
  initialStep?: number
  addEndpoint?: boolean
}

export function FiberForm({ mode, initialData, onSubmit, onCancel, isLoading = false, initialStep = 0, addEndpoint = false }: FiberFormProps) {
  const [currentStep, setCurrentStep] = useState(initialStep)
  const [isAdvancedMode, setIsAdvancedMode] = useState(false)
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({})

  console.log('FiberForm render - currentStep:', currentStep, 'mode:', mode)

  // API hooks
  const { data: sitesData } = useSites({})
  const { data: providers } = useFiberProviders()

  const sites = sitesData?.items || []
  const providerOptions = providers || []

  // Form setup
  const form = useForm<z.input<typeof fiberFormSchema>, unknown, FiberFormData>({
    resolver: zodResolver(fiberFormSchema),
    defaultValues: {
      metadata: {
        name: initialData?.metadata?.name || '',
        type: initialData?.metadata?.type || 'dia',
        provider: initialData?.metadata?.provider || '',
        bandwidth: initialData?.metadata?.bandwidth || '1G',
        status: initialData?.metadata?.status || 'pending',
        installed_date: initialData?.metadata?.installed_date || new Date().toISOString().split('T')[0],
      },
      circuit: {
        circuit_id: initialData?.circuit?.circuit_id || '',
        provider_reference: initialData?.circuit?.provider_reference || '',
        diversity: initialData?.circuit?.diversity || 'path_diverse',
        protection: initialData?.circuit?.protection || 'unprotected',
      },
      connection_relationship: {
        our_role: initialData?.connection_relationship?.our_role || 'z_side',
        partner_company: initialData?.connection_relationship?.partner_company || '',
        partner_contact: {
          name: initialData?.connection_relationship?.partner_contact?.name || '',
          title: initialData?.connection_relationship?.partner_contact?.title || '',
          phone: initialData?.connection_relationship?.partner_contact?.phone || '',
          email: initialData?.connection_relationship?.partner_contact?.email || '',
        },
      },
      company_information: initialData?.company_information ? {
        legal_name: initialData.company_information.legal_name || '',
        short_name: initialData.company_information.short_name || '',
        contact: {
          primary: initialData.company_information.contact?.primary ? {
            name: initialData.company_information.contact.primary.name || '',
            title: initialData.company_information.contact.primary.title || '',
            phone: initialData.company_information.contact.primary.phone || '',
            email: initialData.company_information.contact.primary.email || '',
          } : undefined,
          authorized_signatory: initialData.company_information.contact?.authorized_signatory ? {
            name: initialData.company_information.contact.authorized_signatory.name || '',
            title: initialData.company_information.contact.authorized_signatory.title || '',
            phone: initialData.company_information.contact.authorized_signatory.phone || '',
            email: initialData.company_information.contact.authorized_signatory.email || '',
          } : undefined,
        },
        business_address: initialData.company_information.business_address || '',
      } : undefined,
      endpoints: initialData?.endpoints || [
        {
          site_id: '',
          location: '',
          datacenter: '',
          port: '',
          cable_type: '',
          connector_type: '',
          interface: '',
        }
      ],
    },
    mode: 'onBlur',
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'endpoints',
  })

  // A new DIA's partner is its provider: filled in here, where it can be seen and changed, unless someone typed one.
  const fiberType = form.watch('metadata.type')
  const fiberProvider = form.watch('metadata.provider')
  const [prefilledPartner, setPrefilledPartner] = useState('')
  useEffect(() => {
    if (mode !== 'create' || fiberType !== 'dia') return
    const current = form.getValues('connection_relationship.partner_company') ?? ''
    if (current && current !== prefilledPartner) return
    const next = fiberProvider && fiberProvider !== 'other' ? fiberProvider : ''
    form.setValue('connection_relationship.partner_company', next)
    setPrefilledPartner(next)
  }, [mode, fiberType, fiberProvider, form, prefilledPartner])

  // Add a new endpoint if addEndpoint parameter is true
  useEffect(() => {
    if (addEndpoint && mode === 'edit') {
      append({
        site_id: '',
        location: '',
        datacenter: '',
        port: undefined,
        cable_type: '',
        connector_type: '',
        interface: undefined,
      })
    }
  }, [addEndpoint, mode, append])

  // Form steps configuration
  const steps: Step[] = [
    {
      title: 'Basic Info',
      description: 'Name and type',
      status: currentStep === 0 ? 'current' : currentStep > 0 ? 'completed' : 'pending',
    },
    {
      title: 'Circuit',
      description: 'Provider details',
      status: currentStep === 1 ? 'current' : currentStep > 1 ? 'completed' : 'pending',
    },
    {
      title: 'Partnership',
      description: 'Partner relationship',
      status: currentStep === 2 ? 'current' : currentStep > 2 ? 'completed' : 'pending',
    },
    {
      title: 'Endpoints',
      description: 'Site connections',
      status: currentStep === 3 ? 'current' : currentStep > 3 ? 'completed' : 'pending',
    },
    {
      title: 'Review',
      description: 'Confirm details',
      status: currentStep === 4 ? 'current' : currentStep > 4 ? 'completed' : 'pending',
    },
  ]

  // Auto-populate location from selected site
  const handleSiteChange = (index: number, siteId: string) => {
    const selectedSite = sites.find(s => s.id === siteId)
    if (selectedSite) {
      form.setValue(`endpoints.${index}.site_id`, siteId)
      form.setValue(`endpoints.${index}.location`, selectedSite.location)
      form.setValue(`endpoints.${index}.datacenter`, selectedSite.location) // Assuming location includes DC
    }
  }

  // Auto-generate circuit ID based on type and provider
  const generateCircuitId = () => {
    const type = form.getValues('metadata.type')
    const provider = form.getValues('metadata.provider')
    const timestamp = Date.now().toString().slice(-6)
    
    if (type && provider) {
      const circuitId = `${type.toUpperCase()}-${provider.toUpperCase()}-${timestamp}`
      form.setValue('circuit.circuit_id', circuitId)
    }
  }

  // Step validation
  const validateCurrentStep = async () => {
    const values = form.getValues()
    
    try {
      switch (currentStep) {
        case 0:
          await fiberFormSchema.shape.metadata.parseAsync(values.metadata)
          break
        case 1:
          await fiberFormSchema.shape.circuit.parseAsync(values.circuit)
          break
        case 2:
          await fiberFormSchema.shape.connection_relationship.parseAsync(values.connection_relationship)
          break
        case 3:
          await fiberFormSchema.shape.endpoints.parseAsync(values.endpoints)
          break
      }
      setValidationErrors({})
      return true
    } catch (error: any) {
      const errors: Record<string, string> = {}
      if (error.issues) {
        // Each step checks one section, so its paths start inside it; the fields are named from the form's root.
        const section = ['metadata', 'circuit', 'connection_relationship', 'endpoints'][currentStep]
        error.issues.forEach((err: any) => {
          errors[[section, ...err.path].join('.')] = err.message
        })
      }
      setValidationErrors(errors)
      return false
    }
  }

  const nextStep = async () => {
    console.log('nextStep called, currentStep:', currentStep, 'steps.length:', steps.length)
    if (await validateCurrentStep()) {
      const newStep = Math.min(currentStep + 1, steps.length - 1)
      console.log('Validation passed, moving from step', currentStep, 'to step:', newStep)
      setCurrentStep(newStep)
      
      // Log the new step after state update
      setTimeout(() => {
        console.log('Step update completed, currentStep is now:', newStep)
      }, 0)
    } else {
      console.log('Validation failed, staying on step:', currentStep)
    }
  }

  const prevStep = () => {
    setCurrentStep(prev => Math.max(prev - 1, 0))
  }

  const handleFormSubmit = async (data: FiberFormData) => {
    console.log('handleFormSubmit called on step:', currentStep, 'steps.length:', steps.length)
    console.log('Form data:', JSON.stringify(data, null, 2))
    
    // Enforce step-by-step flow only in create mode with wizard
    if (mode === 'create' && !isAdvancedMode && currentStep !== 4) {
      console.log('BLOCKING form submission - CREATE mode wizard, currentStep:', currentStep, 'required step: 4')
      return false // Explicitly return false to block submission
    }
    
    console.log('PROCEEDING with form submission - mode:', mode, 'currentStep:', currentStep, 'advanced mode:', isAdvancedMode)
    try {
      // Add metadata about patch matrix needs for navigation hints
      const submissionData = {
        ...data,
        _metadata: {
          needsPatchMatrix: needsPatchMatrixAssignment(),
          incompleteEndpoints: getIncompleteEndpoints(),
          siteIds: data.endpoints?.map(ep => ep.site_id).filter(Boolean) || []
        }
      }
      await onSubmit(submissionData)
    } catch (error: any) {
      console.error('Form submission error:', error)
    }
  }

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'dia': return 'bg-blue-100 text-blue-700 border-blue-200'
      case 'wave': return 'bg-green-100 text-green-700 border-green-200'
      case 'dzx': return 'bg-purple-100 text-purple-700 border-purple-200'
      default: return 'bg-gray-100 text-gray-700 border-gray-200'
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'bg-green-100 text-green-700 border-green-200'
      case 'pending': return 'bg-yellow-100 text-yellow-700 border-yellow-200'
      case 'maintenance': return 'bg-orange-100 text-orange-700 border-orange-200'
      case 'decommissioned': return 'bg-gray-100 text-gray-700 border-gray-200'
      default: return 'bg-gray-100 text-gray-700 border-gray-200'
    }
  }

  // Check if endpoints need patch matrix assignment
  const needsPatchMatrixAssignment = () => {
    const endpoints = form.watch('endpoints') || []
    return endpoints.some(endpoint => 
      !endpoint.port || !endpoint.interface || !endpoint.cable_type || !endpoint.connector_type
    )
  }

  const getIncompleteEndpoints = () => {
    const endpoints = form.watch('endpoints') || []
    return endpoints.filter(endpoint => 
      !endpoint.port || !endpoint.interface || !endpoint.cable_type || !endpoint.connector_type
    ).length
  }

  return (
    <form 
      onSubmit={(e) => {
        console.log('Form onSubmit event triggered on step:', currentStep)
        if (currentStep !== 3) {
          console.log('BLOCKING form onSubmit event - not on final step')
          e.preventDefault()
          e.stopPropagation()
          return false
        }
        console.log('ALLOWING form onSubmit event on final step')
        return form.handleSubmit(handleFormSubmit)(e)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && currentStep !== 4) {
          console.log('Preventing Enter key submission on step:', currentStep)
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      className="space-y-6"
    >
      {/* Top Save Bar for Edit Mode */}
      {mode === 'edit' && (
        <div className="flex justify-between items-center p-4 bg-muted/50 rounded-lg border-l-4 border-primary">
          <div className="flex items-center space-x-4">
            <h3 className="font-medium">Editing Fiber Deployment</h3>
            <span className="text-sm text-muted-foreground">
              Click any step to jump to that section
            </span>
          </div>
          <div className="flex items-center space-x-2">
            <Button variant="outline" onClick={onCancel} disabled={isLoading}>
              Cancel
            </Button>
            <Button
              onClick={() => form.handleSubmit(handleFormSubmit)()}
              disabled={isLoading}
            >
              {isLoading ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between">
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
      
      {/* Wizard Mode Steps */}
      {!isAdvancedMode && (
        <>
          {/* Step 1: Basic Information */}
          {currentStep === 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Cable className="h-5 w-5" />
              <span>Basic Information</span>
            </CardTitle>
            <CardDescription>
              Configure the fiber deployment metadata and basic settings
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                label="Fiber Name"
                required
                error={validationErrors['metadata.name']}
              >
                <Input
                  {...form.register('metadata.name')}
                  placeholder="e.g., DIA-NYC-ASH-100G"
                />
              </FormField>

              <FormField
                label="Connection Type"
                required
                error={validationErrors['metadata.type']}
              >
                <Controller
                  control={form.control}
                  name="metadata.type"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[
                        { value: 'dia', label: 'DIA (Dedicated Internet Access)' },
                        { value: 'wave', label: 'Wave (Point-to-Point)' },
                        { value: 'dzx', label: 'DZX (Exchange Cross-Connect)' },
                      ]}
                    />
                  )}
                />
              </FormField>

              <FormField
                label="Provider"
                required
                error={validationErrors['metadata.provider']}
              >
                <Controller
                  control={form.control}
                  name="metadata.provider"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[
                        ...providerOptions
                          .filter(provider => provider !== 'other')
                          .map(provider => ({
                            value: provider,
                            label: provider
                          })),
                        { value: 'other', label: 'Other (specify in circuit details)' }
                      ]}
                    />
                  )}
                />
              </FormField>

              <FormField
                label="Bandwidth"
                required
                error={validationErrors['metadata.bandwidth']}
              >
                <Controller
                  control={form.control}
                  name="metadata.bandwidth"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[
                        { value: '100M', label: '100 Mbps' },
                        { value: '1G', label: '1 Gbps' },
                        { value: '10G', label: '10 Gbps' },
                        { value: '100G', label: '100 Gbps' },
                      ]}
                      placeholder="Select bandwidth..."
                    />
                  )}
                />
              </FormField>

              <FormField
                label="Status"
                required
                error={validationErrors['metadata.status']}
              >
                <Controller
                  control={form.control}
                  name="metadata.status"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[
                        { value: 'pending', label: 'Pending Installation' },
                        { value: 'active', label: 'Active' },
                        { value: 'maintenance', label: 'Under Maintenance' },
                        { value: 'decommissioned', label: 'Decommissioned' },
                      ]}
                    />
                  )}
                />
              </FormField>

              <FormField
                label="Installation Date"
                required
                error={validationErrors['metadata.installed_date']}
              >
                <Input
                  {...form.register('metadata.installed_date')}
                  type="date"
                />
              </FormField>
            </div>

            {/* Preview */}
            <div className="mt-6 p-4 bg-muted/50 rounded-lg">
              <h4 className="text-sm font-medium mb-2">Preview:</h4>
              <div className="flex items-center space-x-2">
                <Badge className={getTypeColor(form.watch('metadata.type'))}>
                  {form.watch('metadata.type')?.toUpperCase()}
                </Badge>
                <Badge className={getStatusColor(form.watch('metadata.status'))}>
                  {form.watch('metadata.status')}
                </Badge>
                <span className="text-sm text-muted-foreground">
                  {form.watch('metadata.name') || 'Unnamed Fiber'} - {form.watch('metadata.bandwidth')}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Circuit Information */}
      {currentStep === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Network className="h-5 w-5" />
              <span>Circuit Information</span>
            </CardTitle>
            <CardDescription>
              Configure the circuit details and provider information
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                label="Circuit ID"
                required
                error={validationErrors['circuit.circuit_id']}
              >
                <div className="flex space-x-2">
                  <Input
                    {...form.register('circuit.circuit_id')}
                    placeholder="e.g., DIA-ARELION-123456"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={generateCircuitId}
                    title="Auto-generate circuit ID"
                  >
                    Generate
                  </Button>
                </div>
              </FormField>

              <FormField
                label="Provider Reference"
                required
                error={validationErrors['circuit.provider_reference']}
              >
                <Input
                  {...form.register('circuit.provider_reference')}
                  placeholder="Provider's internal circuit reference"
                />
              </FormField>

              <FormField
                label="Diversity"
                required
                error={validationErrors['circuit.diversity']}
              >
                <Controller
                  control={form.control}
                  name="circuit.diversity"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[
                        { value: 'path_diverse', label: 'Path Diverse' },
                        { value: 'building_diverse', label: 'Building Diverse' },
                        { value: 'pop_diverse', label: 'POP Diverse' },
                        { value: 'not_diverse', label: 'Not Diverse' },
                      ]}
                    />
                  )}
                />
              </FormField>

              <FormField
                label="Protection"
                required
                error={validationErrors['circuit.protection']}
              >
                <Controller
                  control={form.control}
                  name="circuit.protection"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[
                        { value: 'unprotected', label: 'Unprotected' },
                        { value: 'protected', label: 'Protected' },
                        { value: '1+1', label: '1+1 Protection' },
                        { value: '1:1', label: '1:1 Protection' },
                      ]}
                    />
                  )}
                />
              </FormField>
            </div>

            {/* Circuit Summary */}
            <div className="mt-6 p-4 bg-muted/50 rounded-lg">
              <h4 className="text-sm font-medium mb-2">Circuit Summary:</h4>
              <div className="space-y-1 text-sm text-muted-foreground">
                <p><span className="font-medium">Circuit ID:</span> {form.watch('circuit.circuit_id') || 'Not specified'}</p>
                <p><span className="font-medium">Provider Ref:</span> {form.watch('circuit.provider_reference') || 'Not specified'}</p>
                <p><span className="font-medium">Diversity:</span> {form.watch('circuit.diversity')?.replace('_', ' ') || 'Not specified'}</p>
                <p><span className="font-medium">Protection:</span> {form.watch('circuit.protection') || 'Not specified'}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Partnership */}
      {currentStep === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Settings className="h-5 w-5" />
              <span>Partnership & Relationship</span>
            </CardTitle>
            <CardDescription>
              Configure the partner relationship and contact information
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                label="Our Role"
                required
                error={validationErrors['connection_relationship.our_role']}
              >
                <Controller
                  control={form.control}
                  name="connection_relationship.our_role"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[
                        { value: 'a_side', label: 'A-Side (We order cross-connect)' },
                        { value: 'z_side', label: 'Z-Side (We issue LOA)' },
                      ]}
                    />
                  )}
                />
              </FormField>

              <FormField
                label="Partner Company"
                error={validationErrors['connection_relationship.partner_company']}
              >
                <Input
                  {...form.register('connection_relationship.partner_company')}
                  placeholder="Partner organization name"
                />
              </FormField>
            </div>

            <div className="border-t pt-4">
              <h4 className="text-sm font-medium mb-3">Partner Contact (Optional)</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  label="Contact Name"
                  error={validationErrors['connection_relationship.partner_contact.name']}
                >
                  <Input
                    {...form.register('connection_relationship.partner_contact.name')}
                    placeholder="Contact person name"
                  />
                </FormField>

                <FormField
                  label="Title"
                  error={validationErrors['connection_relationship.partner_contact.title']}
                >
                  <Input
                    {...form.register('connection_relationship.partner_contact.title')}
                    placeholder="Job title"
                  />
                </FormField>

                <FormField
                  label="Phone"
                  error={validationErrors['connection_relationship.partner_contact.phone']}
                >
                  <Input
                    {...form.register('connection_relationship.partner_contact.phone')}
                    placeholder="+1 (555) 123-4567"
                    type="tel"
                  />
                </FormField>

                <FormField
                  label="Email"
                  error={validationErrors['connection_relationship.partner_contact.email']}
                >
                  <Input
                    {...form.register('connection_relationship.partner_contact.email')}
                    placeholder="contact@partner.com"
                    type="email"
                  />
                </FormField>
              </div>
            </div>

            {/* Partnership Summary */}
            <div className="mt-6 p-4 bg-muted/50 rounded-lg">
              <h4 className="text-sm font-medium mb-2">Partnership Summary:</h4>
              <div className="space-y-1 text-sm text-muted-foreground">
                <p><span className="font-medium">Our Role:</span> {form.watch('connection_relationship.our_role') === 'z_side' ? 'Z-Side (Issue LOA)' : 'A-Side (Order Cross-Connect)'}</p>
                <p><span className="font-medium">Partner:</span> {form.watch('connection_relationship.partner_company') || 'Not specified'}</p>
                {form.watch('connection_relationship.partner_contact.name') && (
                  <p><span className="font-medium">Contact:</span> {form.watch('connection_relationship.partner_contact.name')} ({form.watch('connection_relationship.partner_contact.email')})</p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 4: Endpoints */}
      {currentStep === 3 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Server className="h-5 w-5" />
                <span>Circuit Endpoints</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => append({
                  site_id: '',
                  location: '',
                  datacenter: '',
                  port: '',
          cable_type: '',
          connector_type: '',
                  interface: '',
                })}
              >
                <Plus className="h-4 w-4 mr-1" />
                Add Endpoint
              </Button>
            </CardTitle>
            <CardDescription>
              Configure the endpoints where this fiber connects to sites
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {fields.map((field, index) => (
              <div key={field.id} className="border rounded-lg p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-medium">Endpoint {index + 1}</h4>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      const isLastEndpoint = fields.length === 1;
                      if (isLastEndpoint) {
                        const confirmed = confirm('⚠️ This is the last endpoint. Removing it will leave the fiber with no endpoints.\n\nYou can add endpoints back later. Are you sure you want to continue?');
                        if (!confirmed) return;
                      }
                      remove(index);
                    }}
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <FormField
                    label="Site"
                    required
                    error={validationErrors[`endpoints.${index}.site_id`]}
                  >
                    <Controller
                      control={form.control}
                      name={`endpoints.${index}.site_id` as const}
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={(value) => {
                            field.onChange(value)
                            handleSiteChange(index, value)
                          }}
                          options={[
                            { value: '', label: 'Select a site...' },
                            ...sites.map(site => ({
                              value: site.id,
                              label: `${site.name} (${site.location})`,
                            }))
                          ]}
                        />
                      )}
                    />
                  </FormField>

                  <FormField
                    label="Location"
                    required
                    error={validationErrors[`endpoints.${index}.location`]}
                  >
                    <Input
                      {...form.register(`endpoints.${index}.location` as const)}
                      placeholder="Geographic location"
                    />
                  </FormField>

                  <FormField
                    label="Datacenter"
                    required
                    error={validationErrors[`endpoints.${index}.datacenter`]}
                  >
                    <Input
                      {...form.register(`endpoints.${index}.datacenter` as const)}
                      placeholder="Datacenter facility"
                    />
                  </FormField>

                  <FormField
                    label="Port"
                    error={validationErrors[`endpoints.${index}.port`]}
                    description="Leave empty if assigning via patch matrix"
                  >
                    <Input
                      {...form.register(`endpoints.${index}.port` as const)}
                      placeholder="e.g., Port 1, A-01 (optional)"
                    />
                  </FormField>

                  <FormField
                    label="Interface"
                    error={validationErrors[`endpoints.${index}.interface`]}
                    description="Leave empty if assigning via patch matrix"
                  >
                    <Input
                      {...form.register(`endpoints.${index}.interface` as const)}
                      placeholder="e.g., Ethernet1, Et49/1 (optional)"
                    />
                  </FormField>

                  <FormField
                    label="Connector Type"
                    error={validationErrors[`endpoints.${index}.connector_type`]}
                    description="Can be set later during patch matrix assignment"
                  >
                    <Controller
                      control={form.control}
                      name={`endpoints.${index}.connector_type` as const}
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          options={[
                            { value: '', label: 'Select connector type...' },
                            ...(CONNECTOR_TYPES as any)
                          ]}
                          placeholder="Select connector type..."
                        />
                      )}
                    />
                  </FormField>

                  <FormField
                    label="Cable Type"
                    error={validationErrors[`endpoints.${index}.cable_type`]}
                    description="Can be set later during patch matrix assignment"
                    className="md:col-span-2"
                  >
                    <Controller
                      control={form.control}
                      name={`endpoints.${index}.cable_type` as const}
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          options={[
                            { value: '', label: 'Select cable type...' },
                            ...(CABLE_TYPES as any)
                          ]}
                          placeholder="Select cable type..."
                        />
                      )}
                    />
                  </FormField>
                </div>
              </div>
            ))}

            {validationErrors['endpoints'] && (
              <p className="text-sm text-destructive">{validationErrors['endpoints']}</p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Step 5: Review */}
      {currentStep === 4 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Settings className="h-5 w-5" />
              <span>Review & Confirm</span>
            </CardTitle>
            <CardDescription>
              Review your fiber deployment configuration before {mode === 'create' ? 'creating' : 'updating'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Basic Info Review */}
            <div className="space-y-2">
              <h4 className="text-sm font-medium">Basic Information</h4>
              <div className="bg-muted/50 rounded-lg p-4 space-y-2 text-sm">
                <div className="flex items-center space-x-2">
                  <Badge className={getTypeColor(form.watch('metadata.type'))}>
                    {form.watch('metadata.type')?.toUpperCase()}
                  </Badge>
                  <Badge className={getStatusColor(form.watch('metadata.status'))}>
                    {form.watch('metadata.status')}
                  </Badge>
                </div>
                <p><span className="font-medium">Name:</span> {form.watch('metadata.name')}</p>
                <p><span className="font-medium">Provider:</span> {form.watch('metadata.provider')}</p>
                <p><span className="font-medium">Bandwidth:</span> {form.watch('metadata.bandwidth')}</p>
                <p><span className="font-medium">Installation Date:</span> {form.watch('metadata.installed_date')}</p>
              </div>
            </div>

            {/* Circuit Info Review */}
            <div className="space-y-2">
              <h4 className="text-sm font-medium">Circuit Information</h4>
              <div className="bg-muted/50 rounded-lg p-4 space-y-2 text-sm">
                <p><span className="font-medium">Circuit ID:</span> {form.watch('circuit.circuit_id')}</p>
                <p><span className="font-medium">Provider Reference:</span> {form.watch('circuit.provider_reference')}</p>
                <p><span className="font-medium">Diversity:</span> {form.watch('circuit.diversity')?.replace('_', ' ')}</p>
                <p><span className="font-medium">Protection:</span> {form.watch('circuit.protection')}</p>
              </div>
            </div>

            {/* Endpoints Review */}
            <div className="space-y-2">
              <h4 className="text-sm font-medium">Endpoints ({form.watch('endpoints')?.length})</h4>
              <div className="space-y-3">
                {form.watch('endpoints')?.map((endpoint, index) => {
                  const isIncomplete = !endpoint.port || !endpoint.interface || !endpoint.cable_type || !endpoint.connector_type
                  return (
                    <div key={index} className={`rounded-lg p-4 space-y-2 text-sm ${isIncomplete ? 'bg-yellow-50 border border-yellow-200' : 'bg-muted/50'}`}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                          <MapPin className="h-4 w-4" />
                          <span className="font-medium">Endpoint {index + 1}</span>
                        </div>
                        {isIncomplete && (
                          <Badge variant="outline" className="bg-yellow-100 text-yellow-700 border-yellow-300">
                            Needs Patch Matrix
                          </Badge>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <p><span className="font-medium">Site:</span> {endpoint.site_id || 'Not specified'}</p>
                        <p><span className="font-medium">Location:</span> {endpoint.location || 'Not specified'}</p>
                        <p><span className="font-medium">Port:</span> {endpoint.port || 'To be assigned'}</p>
                        <p><span className="font-medium">Interface:</span> {endpoint.interface || 'To be assigned'}</p>
                        <p><span className="font-medium">Cable Type:</span> {endpoint.cable_type || 'To be assigned'}</p>
                        <p><span className="font-medium">Connector:</span> {endpoint.connector_type || 'To be assigned'}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
              
              {/* Patch Matrix Assignment Guidance */}
              {needsPatchMatrixAssignment() && (
                <div className="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                  <div className="flex items-start space-x-3">
                    <div className="flex-shrink-0">
                      <Settings className="h-5 w-5 text-blue-600" />
                    </div>
                    <div className="space-y-2">
                      <h5 className="text-sm font-medium text-blue-900">Complete Setup with Patch Matrix</h5>
                      <p className="text-sm text-blue-700">
                        {getIncompleteEndpoints()} endpoint{getIncompleteEndpoints() > 1 ? 's need' : ' needs'} port, interface, and cable assignments. 
                        After creating this fiber, visit the site's patch matrix to complete the physical connections.
                      </p>
                      <div className="text-xs text-blue-600 mt-2">
                        💡 <strong>Next steps:</strong> Go to Sites → Select Site → Patch Matrix → Assign this fiber to physical ports
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}
        </>
      )}

      {/* Advanced Mode - Single Form */}
      {isAdvancedMode && (
        <Card>
          <CardHeader>
            <CardTitle>Fiber Deployment Configuration</CardTitle>
            <CardDescription>
              Complete all fiber deployment details in advanced mode
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-8">
            {/* Basic Information */}
            <div>
              <h3 className="text-lg font-semibold mb-4">Basic Information</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField label="Fiber Name" required>
                  <Input
                    {...form.register('metadata.name')}
                    placeholder="e.g., DIA-NYC-ASH-100G"
                  />
                </FormField>
                <FormField label="Connection Type" required>
                  <Controller
                    control={form.control}
                    name="metadata.type"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          { value: 'dia', label: 'DIA (Dedicated Internet Access)' },
                          { value: 'wave', label: 'Wave (Point-to-Point)' },
                          { value: 'dzx', label: 'DZX (Exchange Cross-Connect)' },
                        ]}
                      />
                    )}
                  />
                </FormField>
                <FormField label="Provider" required>
                  <Controller
                    control={form.control}
                    name="metadata.provider"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          ...providerOptions
                            .filter(provider => provider !== 'other')
                            .map(provider => ({
                              value: provider,
                              label: provider
                            })),
                          { value: 'other', label: 'Other (specify in circuit details)' }
                        ]}
                      />
                    )}
                  />
                </FormField>
                <FormField label="Bandwidth" required>
                  <Controller
                    control={form.control}
                    name="metadata.bandwidth"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          { value: '100M', label: '100 Mbps' },
                          { value: '1G', label: '1 Gbps' },
                          { value: '10G', label: '10 Gbps' },
                          { value: '100G', label: '100 Gbps' },
                        ]}
                        placeholder="Select bandwidth..."
                      />
                    )}
                  />
                </FormField>
                <FormField label="Status" required>
                  <Controller
                    control={form.control}
                    name="metadata.status"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          { value: 'pending', label: 'Pending Installation' },
                          { value: 'active', label: 'Active' },
                          { value: 'maintenance', label: 'Under Maintenance' },
                          { value: 'decommissioned', label: 'Decommissioned' },
                        ]}
                      />
                    )}
                  />
                </FormField>
                <FormField label="Installation Date" required>
                  <Input
                    {...form.register('metadata.installed_date')}
                    type="date"
                  />
                </FormField>
              </div>
            </div>

            {/* Circuit Information */}
            <div className="border-t pt-6">
              <h3 className="text-lg font-semibold mb-4">Circuit Information</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField label="Circuit ID" required>
                  <div className="flex space-x-2">
                    <Input
                      {...form.register('circuit.circuit_id')}
                      placeholder="e.g., DIA-ARELION-123456"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={generateCircuitId}
                      title="Auto-generate circuit ID"
                    >
                      Generate
                    </Button>
                  </div>
                </FormField>
                <FormField label="Provider Reference" required>
                  <Input
                    {...form.register('circuit.provider_reference')}
                    placeholder="Provider's internal circuit reference"
                  />
                </FormField>
                <FormField label="Diversity" required>
                  <Controller
                    control={form.control}
                    name="circuit.diversity"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          { value: 'path_diverse', label: 'Path Diverse' },
                          { value: 'building_diverse', label: 'Building Diverse' },
                          { value: 'pop_diverse', label: 'POP Diverse' },
                          { value: 'not_diverse', label: 'Not Diverse' },
                        ]}
                      />
                    )}
                  />
                </FormField>
                <FormField label="Protection" required>
                  <Controller
                    control={form.control}
                    name="circuit.protection"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          { value: 'unprotected', label: 'Unprotected' },
                          { value: 'protected', label: 'Protected' },
                          { value: '1+1', label: '1+1 Protection' },
                          { value: '1:1', label: '1:1 Protection' },
                        ]}
                      />
                    )}
                  />
                </FormField>
              </div>
            </div>

            {/* Partnership Information */}
            <div className="border-t pt-6">
              <h3 className="text-lg font-semibold mb-4">Partnership & Relationship</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField label="Our Role" required>
                  <Controller
                    control={form.control}
                    name="connection_relationship.our_role"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          { value: 'a_side', label: 'A-Side (We order cross-connect)' },
                          { value: 'z_side', label: 'Z-Side (We issue LOA)' },
                        ]}
                      />
                    )}
                  />
                </FormField>
                <FormField label="Partner Company">
                  <Input
                    {...form.register('connection_relationship.partner_company')}
                    placeholder="Partner organization name (optional)"
                  />
                </FormField>
                <FormField label="Contact Name">
                  <Input
                    {...form.register('connection_relationship.partner_contact.name')}
                    placeholder="Contact person name"
                  />
                </FormField>
                <FormField label="Contact Title">
                  <Input
                    {...form.register('connection_relationship.partner_contact.title')}
                    placeholder="Job title"
                  />
                </FormField>
                <FormField label="Contact Phone">
                  <Input
                    {...form.register('connection_relationship.partner_contact.phone')}
                    placeholder="+1 (555) 123-4567"
                    type="tel"
                  />
                </FormField>
                <FormField label="Contact Email">
                  <Input
                    {...form.register('connection_relationship.partner_contact.email')}
                    placeholder="contact@partner.com"
                    type="email"
                  />
                </FormField>
              </div>
            </div>

            {/* Endpoints */}
            <div className="border-t pt-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold">Circuit Endpoints</h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append({
                    site_id: '',
                    location: '',
                    datacenter: '',
                    port: '',
                    cable_type: '',
                    connector_type: '',
                    interface: '',
                  })}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Add Endpoint
                </Button>
              </div>
              {fields.map((field, index) => (
                <div key={field.id} className="border rounded-lg p-4 mb-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-medium">Endpoint {index + 1}</h4>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const isLastEndpoint = fields.length === 1;
                        if (isLastEndpoint) {
                          const confirmed = confirm('⚠️ This is the last endpoint. Removing it will leave the fiber with no endpoints.\n\nYou can add endpoints back later. Are you sure you want to continue?');
                          if (!confirmed) return;
                        }
                        remove(index);
                      }}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <FormField label="Site" required>
                      <Controller
                        control={form.control}
                        name={`endpoints.${index}.site_id` as const}
                        render={({ field }) => (
                          <Select
                            value={field.value}
                            onValueChange={(value) => {
                              field.onChange(value)
                              handleSiteChange(index, value)
                            }}
                            options={[
                              { value: '', label: 'Select a site...' },
                              ...sites.map(site => ({
                                value: site.id,
                                label: `${site.name} (${site.location})`,
                              }))
                            ]}
                          />
                        )}
                      />
                    </FormField>
                    <FormField label="Location" required>
                      <Input
                        {...form.register(`endpoints.${index}.location` as const)}
                        placeholder="Geographic location"
                      />
                    </FormField>
                    <FormField label="Datacenter" required>
                      <Input
                        {...form.register(`endpoints.${index}.datacenter` as const)}
                        placeholder="Data center facility"
                      />
                    </FormField>
                    <FormField label="Port" description="Can be set later during patch matrix assignment">
                      <Input
                        {...form.register(`endpoints.${index}.port` as const)}
                        placeholder="e.g., Et1/1, Gi0/0/1 (optional)"
                      />
                    </FormField>
                    <FormField label="Cable Type" description="Can be set later during patch matrix assignment">
                      <Controller
                        control={form.control}
                        name={`endpoints.${index}.cable_type` as const}
                        render={({ field }) => (
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            options={[
                              { value: '', label: 'Select cable type...' },
                              ...(CABLE_TYPES as any)
                            ]}
                            placeholder="Select cable type..."
                          />
                        )}
                      />
                    </FormField>
                    <FormField label="Connector Type" description="Can be set later during patch matrix assignment">
                      <Controller
                        control={form.control}
                        name={`endpoints.${index}.connector_type` as const}
                        render={({ field }) => (
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            options={[
                              { value: '', label: 'Select connector type...' },
                              ...(CONNECTOR_TYPES as any)
                            ]}
                            placeholder="Select connector type..."
                          />
                        )}
                      />
                    </FormField>
                    <FormField label="Interface" description="Can be set later during patch matrix assignment">
                      <Input
                        {...form.register(`endpoints.${index}.interface` as const)}
                        placeholder="e.g., Ethernet25/1 (optional)"
                      />
                    </FormField>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Navigation Buttons */}
      <div className="flex justify-between">
        <div className="flex space-x-2">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
          >
            Cancel
          </Button>
          {!isAdvancedMode && currentStep > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={prevStep}
            >
              Previous
            </Button>
          )}
        </div>

        <div>
          {isAdvancedMode ? (
            <Button
              type="button"
              disabled={isLoading}
              onClick={() => {
                console.log('Advanced mode form submission clicked')
                form.handleSubmit(handleFormSubmit)()
              }}
            >
              {isLoading ? (mode === 'create' ? 'Creating...' : 'Updating...') : (mode === 'create' ? 'Create Fiber' : 'Update Fiber')}
            </Button>
          ) : currentStep < steps.length - 1 ? (
            <Button
              type="button"
              onClick={nextStep}
            >
              Next
            </Button>
          ) : (
            <Button
              type="button" // Changed to button to prevent accidental submission
              disabled={isLoading}
              onClick={() => {
                console.log('Manual form submission clicked on step:', currentStep)
                form.handleSubmit(handleFormSubmit)()
              }}
            >
              {isLoading ? (mode === 'create' ? 'Creating...' : 'Updating...') : (mode === 'create' ? 'Create Fiber' : 'Update Fiber')}
            </Button>
          )}
        </div>
      </div>

      {/* Bottom Save Bar for Edit Mode */}
      {mode === 'edit' && (
        <div className="flex justify-end items-center p-4 bg-muted/30 rounded-lg border-t-2 border-primary/20">
          <div className="flex items-center space-x-2">
            <Button variant="outline" onClick={onCancel} disabled={isLoading}>
              Cancel
            </Button>
            <Button
              onClick={() => form.handleSubmit(handleFormSubmit)()}
              disabled={isLoading}
            >
              {isLoading ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </div>
      )}
    </form>
  )
}
