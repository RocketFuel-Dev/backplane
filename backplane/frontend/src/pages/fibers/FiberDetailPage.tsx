import { useState, useEffect } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useFiber } from '@/api/hooks'
import { FiberLoaPanel } from '@/components/outputs/FiberLoaPanel'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { NetworkConfigForm } from '@/components/forms/NetworkConfigForm'
import { fiberEndpointLimit, maxFiberEndpoints } from '@/components/forms/FiberForm'
import { 
  Cable, 
  Edit, 
  MapPin, 
  Building,
  AlertCircle,
  CheckCircle2,
  Clock,
  Network,
  Server,
  Zap,
  FileText,
  Users,
  Trash2,
  Plus,
  Settings
} from 'lucide-react'
import { cn } from '@/utils/cn'

export function FiberDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: fiber, isLoading, error, refetch } = useFiber(id!)
  const [showNetworkConfig, setShowNetworkConfig] = useState(false)
  const [patchMatrixConfig, setPatchMatrixConfig] = useState<any>(null)

  // Fetch patch matrix configuration from both connected sites
  useEffect(() => {
    const fetchPatchMatrixConfig = async () => {
      if (!fiber || !fiber.endpoints || fiber.endpoints.length < 2 || !id) return

      try {
        // Fetch both sites' patch matrices
        const [localSiteRes, remoteSiteRes] = await Promise.all([
          fetch(`/api/sites/${fiber.endpoints[0].site_id}`),
          fetch(`/api/sites/${fiber.endpoints[1].site_id}`)
        ])

        const localSite = await localSiteRes.json()
        const remoteSite = await remoteSiteRes.json()

        // Find the connection in the local site's patch matrix
        const localConnection = localSite.data?.patch_matrix?.connections?.find(
          (conn: any) => conn.fiber_ref === id
        )

        // Find the connection in the remote site's patch matrix
        const remoteConnection = remoteSite.data?.patch_matrix?.connections?.find(
          (conn: any) => conn.fiber_ref === id
        )

        if (localConnection?.ip_config) {
          setPatchMatrixConfig({
            localIp: localConnection.ip_config.ip_address || '',
            remoteIp: localConnection.ip_config.remote_ip || '',
            circuitName: localConnection.ip_config.circuit_name || '',
            localSiteId: fiber.endpoints[0].site_id,
            remoteSiteId: fiber.endpoints[1].site_id,
            localInterface: localConnection.switch_interface,
            remoteInterface: remoteConnection?.switch_interface || '',
            localPort: localConnection.patch_panel_port,
            remotePort: remoteConnection?.patch_panel_port || '',
            isAssigned: true,
          })
        }
      } catch (error) {
        console.error('Error fetching patch matrix config:', error)
      }
    }

    fetchPatchMatrixConfig()
  }, [fiber, id])

  // Handle network configuration save - updates patch matrix on both sites
  const handleNetworkConfigSave = async (config: any) => {
    if (!id) return
    
    try {
      // Update local site patch matrix
      const localResponse = await fetch(`/api/sites/${config.localSiteId}/patch-matrix/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ip_config: {
            ip_address: config.localIp,
            remote_ip: config.remoteIp,
            circuit_name: config.circuitName,
          }
        }),
      })

      if (!localResponse.ok) throw new Error('Failed to update local site')

      // Update remote site patch matrix
      const remoteResponse = await fetch(`/api/sites/${config.remoteSiteId}/patch-matrix/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ip_config: {
            ip_address: config.remoteIp,
            remote_ip: config.localIp,
            circuit_name: config.circuitName,
          }
        }),
      })

      if (!remoteResponse.ok) throw new Error('Failed to update remote site')

      alert('Network configuration saved successfully on both sites!')
      refetch() // Refresh fiber data
      setShowNetworkConfig(false)
    } catch (error: any) {
      throw new Error(`Failed to save configuration: ${error.message}`)
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Fiber Details</h1>
            <p className="text-muted-foreground">Loading fiber information...</p>
          </div>
        </div>
      </div>
    )
  }

  if (error || !fiber) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Fiber Details</h1>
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

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'text-green-600'
      case 'pending': return 'text-yellow-600'
      case 'maintenance': return 'text-orange-600'
      case 'decommissioned': return 'text-gray-600'
      default: return 'text-gray-600'
    }
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'active': return CheckCircle2
      case 'pending': return Clock
      case 'maintenance': return AlertCircle
      case 'decommissioned': return AlertCircle
      default: return AlertCircle
    }
  }

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'dia': return 'bg-blue-100 text-blue-700'
      case 'wave': return 'bg-green-100 text-green-700'
      case 'dzx': return 'bg-purple-100 text-purple-700'
      default: return 'bg-gray-100 text-gray-700'
    }
  }

  const StatusIcon = getStatusIcon(fiber.metadata.status)

  // Check if this fiber supports network configuration (WAVE/backbone types)
  const supportsNetworkConfig = fiber.metadata.type === 'wave' || fiber.metadata.type === 'dzx'

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-4">
          <div className="flex items-center space-x-2">
            <Cable className="h-8 w-8 text-primary" />
            <div>
              <h1 className="text-3xl font-bold tracking-tight">{fiber.metadata.name}</h1>
              <div className="flex items-center space-x-2 text-muted-foreground">
                <Building className="h-4 w-4" />
                <span>{fiber.metadata.provider}</span>
                <div className="flex items-center space-x-1">
                  <StatusIcon className={cn("h-4 w-4", getStatusColor(fiber.metadata.status))} />
                  <span className={cn("capitalize", getStatusColor(fiber.metadata.status))}>
                    {fiber.metadata.status}
                  </span>
                </div>
                <span className={cn("px-2 py-1 rounded text-xs font-medium", getTypeColor(fiber.metadata.type))}>
                  {fiber.metadata.type.toUpperCase()}
                </span>
              </div>
            </div>
          </div>
        </div>
        
        <div className="flex items-center space-x-2">
          <Button asChild>
            <Link to={`/fibers/${id}/edit`}>
              <Edit className="h-4 w-4 mr-2" />
              Edit Fiber
            </Link>
          </Button>
          <Button
            variant="destructive"
            onClick={async () => {
              const reason = prompt(`Archive "${fiber.metadata.name}"?\n\nIt is hidden from lists but kept with its history. This can't be undone. Say why it's archived:`);
              if (reason === null) return;

              try {
                const response = await fetch(`/api/fibers/${fiber.id}?reason=${encodeURIComponent(reason.trim() || 'Archived from the fiber page')}`, {
                  method: 'DELETE',
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok || !result.success) throw new Error(result.message || 'Failed to archive fiber');
                navigate('/fibers');
              } catch (error: any) {
                alert(`Error archiving fiber: ${error.message}`);
              }
            }}
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Archive Fiber
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="circuit">Circuit</TabsTrigger>
          <TabsTrigger value="endpoints">Endpoints</TabsTrigger>
          {supportsNetworkConfig && (
            <TabsTrigger value="network">Network Config</TabsTrigger>
          )}
          <TabsTrigger value="partner">Partner & LOA</TabsTrigger>
          <TabsTrigger value="sites">Connected Sites</TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Status</CardTitle>
                <StatusIcon className={cn("h-4 w-4", getStatusColor(fiber.metadata.status))} />
              </CardHeader>
              <CardContent>
                <div className={cn("text-2xl font-bold capitalize", getStatusColor(fiber.metadata.status))}>
                  {fiber.metadata.status}
                </div>
                <p className="text-xs text-muted-foreground">
                  Since: {fiber.metadata.installed_date}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Bandwidth</CardTitle>
                <Zap className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{fiber.metadata.bandwidth}</div>
                <p className="text-xs text-muted-foreground">
                  {fiber.metadata.type.toUpperCase()} connection
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Provider</CardTitle>
                <Building className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{fiber.metadata.provider}</div>
                <p className="text-xs text-muted-foreground">
                  Service provider
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Endpoints</CardTitle>
                <Network className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{fiber.endpoints.length}</div>
                <p className="text-xs text-muted-foreground">
                  Connection points
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Fiber Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <p className="text-sm font-medium">Fiber ID</p>
                  <p className="text-sm text-muted-foreground">{fiber.id}</p>
                </div>
                <div>
                  <p className="text-sm font-medium">Type</p>
                  <span className={cn("px-2 py-1 rounded text-xs font-medium", getTypeColor(fiber.metadata.type))}>
                    {fiber.metadata.type.toUpperCase()}
                  </span>
                </div>
                <div>
                  <p className="text-sm font-medium">Installed Date</p>
                  <p className="text-sm text-muted-foreground">{fiber.metadata.installed_date}</p>
                </div>
                <div>
                  <p className="text-sm font-medium">Bandwidth</p>
                  <p className="text-sm text-muted-foreground">{fiber.metadata.bandwidth}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Circuit Tab */}
        <TabsContent value="circuit" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Network className="h-5 w-5" />
                <span>Circuit Information</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <p className="text-sm font-medium">Circuit ID</p>
                  <p className="text-sm text-muted-foreground font-mono">{fiber.circuit.circuit_id}</p>
                </div>
                <div>
                  <p className="text-sm font-medium">Provider Reference</p>
                  <p className="text-sm text-muted-foreground font-mono">{fiber.circuit.provider_reference}</p>
                </div>
                <div>
                  <p className="text-sm font-medium">Diversity</p>
                  <p className="text-sm text-muted-foreground">{fiber.circuit.diversity.replace(/_/g, ' ')}</p>
                </div>
                <div>
                  <p className="text-sm font-medium">Protection</p>
                  <p className="text-sm text-muted-foreground">{fiber.circuit.protection}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Endpoints Tab */}
        <TabsContent value="endpoints" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex justify-between items-center">
                Circuit Endpoints
                {fiber.endpoints.length > 0 && (
                  <span title={fiber.endpoints.length >= maxFiberEndpoints(fiber.metadata.type) ? fiberEndpointLimit(fiber.metadata.type) : undefined}>
                    <Button
                      size="sm"
                      disabled={fiber.endpoints.length >= maxFiberEndpoints(fiber.metadata.type)}
                      onClick={() => navigate(`/fibers/${id}/edit?step=endpoints&addEndpoint=true`)}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Add Endpoint
                    </Button>
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {fiber.endpoints.length > 0 ? (
                  <>
                    {fiber.endpoints.map((endpoint, index) => (
                      <div key={index} className="border rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-medium flex items-center space-x-2">
                        <MapPin className="h-4 w-4" />
                        <span>{endpoint.location} - {endpoint.datacenter}</span>
                      </h4>
                      <div className="flex items-center space-x-2">
                        <span className="text-sm text-muted-foreground">
                          Endpoint {index + 1}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            const remainingEndpoints = fiber.endpoints.length - 1;
                            const isLastEndpoint = remainingEndpoints === 0;
                            
                            let confirmMessage;
                            if (isLastEndpoint) {
                              confirmMessage = `⚠️ This is the last endpoint for ${fiber.metadata.name}.\n\nRemoving it will:\n• Remove this endpoint from the fiber\n• Remove any patch matrix assignments\n• Leave the fiber with no endpoints (you may want to delete the entire fiber instead)\n\nAre you sure you want to continue?`;
                            } else {
                              confirmMessage = `Are you sure you want to remove the endpoint for ${endpoint.location} (${endpoint.site_id})?\n\nThis will:\n• Remove this endpoint from the fiber\n• Remove any patch matrix assignments for this fiber at this site\n• Leave ${remainingEndpoints} endpoint${remainingEndpoints === 1 ? '' : 's'} remaining`;
                            }
                            
                            const confirmed = confirm(confirmMessage);
                            if (!confirmed) return;

                            try {
                              // Always use the site disconnect endpoint for proper cleanup
                              // This ensures removal of patch matrix connections and site references
                              const response = await fetch(`/api/sites/${endpoint.site_id}/ports/${fiber.id}/assign?removeReference=true`, {
                                method: 'DELETE',
                              });

                              if (!response.ok) {
                                // If the site disconnect fails, try the direct fiber update as fallback
                                const updatedEndpoints = fiber.endpoints.filter((_, i) => i !== index);
                                const fiberResponse = await fetch(`/api/fibers/${fiber.id}`, {
                                  method: 'PUT',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({
                                    ...fiber,
                                    endpoints: updatedEndpoints
                                  })
                                });
                                
                                if (!fiberResponse.ok) {
                                  throw new Error('Failed to remove endpoint');
                                }
                              }

                              // Refresh the page to show updated data
                              window.location.reload();
                            } catch (error: any) {
                              alert(`Error removing endpoint: ${error.message}`);
                            }
                          }}
                          className="text-destructive hover:text-destructive-foreground"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                      <div>
                        <p className="font-medium">Site ID</p>
                        <Button asChild variant="link" className="h-auto p-0 text-primary">
                          <Link to={`/sites/${endpoint.site_id}`}>
                            {endpoint.site_id}
                          </Link>
                        </Button>
                      </div>
                      <div>
                        <p className="font-medium">Port</p>
                        <p className="text-muted-foreground">{endpoint.port}</p>
                      </div>
                      <div>
                        <p className="font-medium">Interface</p>
                        <p className="text-muted-foreground font-mono">{endpoint.interface}</p>
                      </div>
                      <div>
                        <p className="font-medium">Connector</p>
                        <p className="text-muted-foreground">{endpoint.connector_type}</p>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm pt-2 border-t">
                      <div>
                        <p className="font-medium">Cable Type</p>
                        <p className="text-muted-foreground">{endpoint.cable_type}</p>
                      </div>
                      <div>
                        <p className="font-medium">Location</p>
                        <p className="text-muted-foreground">{endpoint.location}</p>
                      </div>
                    </div>
                  </div>
                    ))}
                  </>
                ) : (
                  // Empty endpoints state
                  <div className="text-center py-8 text-muted-foreground">
                    <MapPin className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <h3 className="text-lg font-medium mb-2 text-foreground">No Endpoints</h3>
                    <p className="text-sm mb-4">This fiber has no endpoints configured.</p>
                    <Button onClick={() => navigate(`/fibers/${id}/edit?step=endpoints&addEndpoint=true`)}>
                      <Plus className="h-4 w-4 mr-2" />
                      Add First Endpoint
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Network Configuration Tab */}
        {supportsNetworkConfig && (
          <TabsContent value="network" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  <span className="flex items-center space-x-2">
                    <Settings className="h-5 w-5" />
                    <span>WAVE Network Configuration</span>
                  </span>
                  {patchMatrixConfig && !showNetworkConfig && (
                    <span className="flex items-center space-x-2 text-sm text-green-600">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Configured</span>
                    </span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {!showNetworkConfig && patchMatrixConfig ? (
                  // Display existing configuration
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Local Endpoint */}
                      <Card className="border-2 border-blue-200 bg-blue-50/50">
                        <CardHeader>
                          <CardTitle className="text-sm">Local Endpoint ({patchMatrixConfig.localSiteId})</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          <div>
                            <p className="text-xs font-medium text-muted-foreground">IP Address</p>
                            <p className="text-sm font-mono">{patchMatrixConfig.localIp}</p>
                          </div>
                          <div>
                            <p className="text-xs font-medium text-muted-foreground">Interface</p>
                            <p className="text-sm font-mono">{patchMatrixConfig.localInterface}</p>
                          </div>
                          <div>
                            <p className="text-xs font-medium text-muted-foreground">Patch Panel Port</p>
                            <p className="text-sm">{patchMatrixConfig.localPort}</p>
                          </div>
                        </CardContent>
                      </Card>

                      {/* Remote Endpoint */}
                      <Card className="border-2 border-green-200 bg-green-50/50">
                        <CardHeader>
                          <CardTitle className="text-sm">Remote Endpoint ({patchMatrixConfig.remoteSiteId})</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          <div>
                            <p className="text-xs font-medium text-muted-foreground">IP Address</p>
                            <p className="text-sm font-mono">{patchMatrixConfig.remoteIp}</p>
                          </div>
                          <div>
                            <p className="text-xs font-medium text-muted-foreground">Interface</p>
                            <p className="text-sm font-mono">{patchMatrixConfig.remoteInterface}</p>
                          </div>
                          <div>
                            <p className="text-xs font-medium text-muted-foreground">Patch Panel Port</p>
                            <p className="text-sm">{patchMatrixConfig.remotePort}</p>
                          </div>
                        </CardContent>
                      </Card>
                    </div>

                    {/* Circuit Details */}
                    <div className="pt-4 border-t">
                      <div>
                        <p className="text-sm font-medium">Circuit Name</p>
                        <p className="text-sm text-muted-foreground font-mono">{patchMatrixConfig.circuitName}</p>
                      </div>
                    </div>

                    {/* Edit Button */}
                    <div className="flex justify-end pt-4 border-t">
                      <Button onClick={() => setShowNetworkConfig(true)}>
                        <Edit className="h-4 w-4 mr-2" />
                        Edit Network Configuration
                      </Button>
                    </div>
                  </div>
                ) : showNetworkConfig || !patchMatrixConfig ? (
                  // Show configuration form
                  <NetworkConfigForm
                    fiber={fiber}
                    initialConfig={patchMatrixConfig}
                    onSave={handleNetworkConfigSave}
                    onCancel={patchMatrixConfig ? () => setShowNetworkConfig(false) : undefined}
                  />
                ) : null}

                {/* Empty state */}
                {!showNetworkConfig && !patchMatrixConfig && (
                  <div className="text-center py-8">
                    <Network className="h-12 w-12 mx-auto mb-4 opacity-50 text-muted-foreground" />
                    <h3 className="text-lg font-medium mb-2">No Network Configuration</h3>
                    <p className="text-sm text-muted-foreground mb-4">
                      Configure IP addresses for this {fiber.metadata.type.toUpperCase()} connection. The fiber must be assigned to patch matrix ports on both sites first.
                    </p>
                    <Button onClick={() => setShowNetworkConfig(true)}>
                      <Plus className="h-4 w-4 mr-2" />
                      Configure Network
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Partner & LOA Tab */}
        <TabsContent value="partner" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Partner Relationship */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center space-x-2">
                  <Users className="h-5 w-5" />
                  <span>Partner Relationship</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {fiber.connection_relationship ? (
                  <>
                    <div className="space-y-3">
                      <div>
                        <p className="text-sm font-medium">Our Role</p>
                        <div className="flex items-center space-x-2">
                          <span className={cn(
                            "px-2 py-1 rounded text-xs font-medium",
                            fiber.connection_relationship.our_role === 'a_side' ? "bg-blue-100 text-blue-700" : "bg-green-100 text-green-700"
                          )}>
                            {fiber.connection_relationship.our_role === 'a_side' ? 'A-Side (Ordering)' : 'Z-Side (Issuing LOA)'}
                          </span>
                        </div>
                      </div>
                      
                      <div>
                        <p className="text-sm font-medium">Partner Company</p>
                        <p className="text-sm text-muted-foreground">{fiber.connection_relationship.partner_company}</p>
                      </div>
                      
                      {fiber.connection_relationship.partner_contact && (
                        <div>
                          <p className="text-sm font-medium">Partner Contact</p>
                          <div className="text-sm text-muted-foreground space-y-1">
                            <p>{fiber.connection_relationship.partner_contact.name}</p>
                            <p>{fiber.connection_relationship.partner_contact.title}</p>
                            <p className="font-mono">{fiber.connection_relationship.partner_contact.email}</p>
                            <p className="font-mono">{fiber.connection_relationship.partner_contact.phone}</p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="border-t pt-4">
                      <Button 
                        variant="outline" 
                        size="sm"
                        onClick={() => navigate(`/fibers/${id}/edit`)}
                      >
                        <Edit className="h-4 w-4 mr-2" />
                        Edit Partnership
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="text-center py-6 text-muted-foreground">
                    <Users className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <p>No partner relationship configured</p>
                    <p className="text-xs mt-1">Configure partner details when editing this fiber</p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* LOA Management */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center space-x-2">
                  <FileText className="h-5 w-5" />
                  <span>Letter of Authorization</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {fiber.connection_relationship?.our_role === 'z_side' && fiber.metadata.type === 'dzx' ? (
                  <>
                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                      <div className="flex items-center space-x-2">
                        <CheckCircle2 className="h-4 w-4 text-blue-600" />
                        <p className="text-sm font-medium text-blue-800">LOA Required</p>
                      </div>
                      <p className="text-xs text-blue-600 mt-1">
                        As the Z-side of this DZX connection, you need to generate an LOA for cross-connect authorization.
                      </p>
                    </div>

                    <FiberLoaPanel siteCode={fiber.endpoints?.[0]?.site_id ?? ''} circuitCode={id!} partner={fiber.connection_relationship.partner_company} />
                  </>
                ) : (
                  <div className="text-center py-6 text-muted-foreground">
                    <FileText className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    {fiber.connection_relationship?.our_role === 'a_side' ? (
                      <>
                        <p>LOA not required</p>
                        <p className="text-xs mt-1">As A-side, you order cross-connects from the Z-side's LOA</p>
                      </>
                    ) : fiber.metadata.type !== 'dzx' ? (
                      <>
                        <p>LOA not required</p>
                        <p className="text-xs mt-1">LOAs are only needed for DZX connections</p>
                      </>
                    ) : (
                      <>
                        <p>Configure partner relationship first</p>
                        <p className="text-xs mt-1">LOA generation requires partner relationship setup</p>
                      </>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Connected Sites Tab */}
        <TabsContent value="sites" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Connected Sites</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {fiber.endpoints.map((endpoint, index) => (
                  <div key={index} className="border rounded-lg p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="font-medium flex items-center space-x-2">
                        <Server className="h-4 w-4" />
                        <span>{endpoint.site_id}</span>
                      </h4>
                      <Button asChild size="sm">
                        <Link to={`/sites/${endpoint.site_id}`}>
                          View Site
                        </Link>
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                      <div>
                        <p className="font-medium">Location</p>
                        <p className="text-muted-foreground">{endpoint.location}</p>
                      </div>
                      <div>
                        <p className="font-medium">Datacenter</p>
                        <p className="text-muted-foreground">{endpoint.datacenter}</p>
                      </div>
                      <div>
                        <p className="font-medium">Interface</p>
                        <p className="text-muted-foreground font-mono">{endpoint.interface}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
