import { useState, useEffect } from 'react'
import { useParams, Link, useSearchParams } from 'react-router-dom'
import { 
  useSite, 
  useSiteFibers, 
  useSiteInventory, 
  useUnassignInventory, 
  useUpdateInventoryStatus, 
  useMoveInventory,
  useDisconnectPort,
  useUpdateFiber,
  useUpdateDevice,
} from '@/api/hooks'
import type { SiteDevice } from '@/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DocumentsPanel } from '@/components/outputs/DocumentsPanel'
import PatchMatrixContainer from '@/components/patchMatrix/PatchMatrixContainer'
import { InventoryTable } from '@/components/inventory/InventoryTable'
import { MoveInventoryDialog } from '@/components/inventory/MoveInventoryDialog'
import RackView from '@/components/rack/RackView'
import { DIAConfigurationView } from '@/components/forms/DIAConfigurationView'
import { DIAConnection } from '@/components/forms/DIAConfigurationSection'
import { OOBManagementView } from '@/components/forms/OOBManagementView'
import { DevicesPanel, managementSummary } from '@/components/devices/DevicesPanel'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { OOBManagementConnection } from '@/components/forms/OOBManagementSection'
import {
  Server,
  Edit,
  FileText,
  MapPin,
  Activity,
  Network,
  Cable,
  AlertCircle,
  CheckCircle2,
  Clock,

  Zap,
  Grid3X3,
  Package,
} from 'lucide-react'
import { cn } from '@/utils/cn'
import { useToast } from '@/hooks/use-toast'

export function SiteDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const { data: site, isLoading, error } = useSite(id!)
  const { data: fibers, isLoading: fibersLoading, error: fibersError } = useSiteFibers(id!)

  const { data: inventory, isLoading: inventoryLoading, error: inventoryError } = useSiteInventory(id!)
  const { toast } = useToast()
  // The Network tab's device (management is per device), and editing it.
  const [networkDeviceId, setNetworkDeviceId] = useState('')
  const [managingDevice, setManagingDevice] = useState<SiteDevice | null>(null)
  const updateDevice = useUpdateDevice()

  
  // Mutations for inventory and port operations
  const unassignInventoryMutation = useUnassignInventory()
  const updateInventoryStatusMutation = useUpdateInventoryStatus()
  const moveInventoryMutation = useMoveInventory()
  const disconnectPortMutation = useDisconnectPort()
  const updateFiberMutation = useUpdateFiber()
  
  // Debug site fiber data (minimal logging)
  if (site && fibers) {
    console.log(`Site ${id}: ${site.fiber_connections?.length || 0} connected, ${fibers.length} loaded`)
  }
  
  // Get initial tab from URL or default to 'overview'
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') || 'overview')

  const [moving, setMoving] = useState<any | null>(null)

  // Sync tab with URL on mount and when searchParams change
  useEffect(() => {
    const tabFromUrl = searchParams.get('tab')
    if (tabFromUrl && tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl)
    }
  }, [searchParams])

  // Update URL when tab changes
  const handleTabChange = (newTab: string) => {
    setActiveTab(newTab)
    setSearchParams({ tab: newTab })
  }

  // Function to switch to patch matrix tab
  const switchToPatchMatrixTab = () => {
    handleTabChange('patch-matrix')
  }

  // Fiber disconnect handler
  const handleDisconnectFiber = async (fiber: any, isAssigned: boolean) => {
    if (!site) return;

    try {
      if (isAssigned) {
        // If assigned to patch matrix, use the disconnect port mutation
        await disconnectPortMutation.mutateAsync({
          siteId: site.id,
          fiberId: fiber.id,
          removeReference: true,
        })
      } else {
        // If not assigned, just remove the fiber endpoint
        const updatedEndpoints = fiber.endpoints.filter((ep: any) => ep.site_id !== site.id);
        await updateFiberMutation.mutateAsync({
          id: fiber.id,
          fiberData: {
            ...fiber,
            endpoints: updatedEndpoints,
          },
        })
      }

      toast({
        title: 'Success',
        description: `Successfully disconnected ${fiber.metadata?.name || fiber.id} from this site`,
      })
    } catch (error: any) {
      toast({
        title: 'Error',
        description: `Disconnect failed: ${error.message}`,
        variant: 'destructive',
      })
    }
  }

  // Inventory assignment handlers
  const handleAssignInventory = async (_item: any) => {
    if (!site) return;
    
    // Show a message that they should assign from the connection status instead
    alert('To assign inventory, please go to the Patch Matrix tab and change the connection status to "Installed". You will be prompted to select compatible inventory items.')
  }

  const handleUnassignInventory = async (item: any) => {
    if (!site) return;
    try {
      await unassignInventoryMutation.mutateAsync({
        siteId: site.id,
        itemId: item.id,
      })

      toast({
        title: 'Success',
        description: 'Inventory unassigned from connection',
      })
    } catch (error: any) {
      toast({
        title: 'Error',
        description: `Unassignment failed: ${error.message}`,
        variant: 'destructive',
      })
    }
  }

  const handleMoveInventory = async (to: string, quantity?: number) => {
    if (!site || !moving) return;
    const item = moving;
    try {
      await moveInventoryMutation.mutateAsync({ siteId: site.id, itemId: item.id, to, quantity });
      toast({ title: 'Moved', description: `${item.model} moved to ${to === 'WAREHOUSE' ? 'the warehouse' : to}` });
    } catch (error: any) {
      toast({ title: 'Error', description: `Move failed: ${error.message}`, variant: 'destructive' });
      throw error;
    }
  }

  const handleStatusChange = async (item: any, newStatus: 'damaged' | 'retired') => {
    if (!site) return;
    
    const confirmMessage = newStatus === 'damaged' 
      ? `Mark ${item.model} (${item.serial_number || 'n/a'}) as damaged?`
      : `Retire ${item.model} (${item.serial_number || 'n/a'})? This item will no longer be available for use.`;
    
    if (!window.confirm(confirmMessage)) {
      return;
    }

    try {
      await updateInventoryStatusMutation.mutateAsync({
        siteId: site.id,
        itemId: item.id,
        status: newStatus,
      })

      toast({
        title: 'Success',
        description: `Item status updated to ${newStatus}`,
      })
    } catch (error: any) {
      toast({
        title: 'Error',
        description: `Status update failed: ${error.message}`,
        variant: 'destructive',
      })
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Site Details</h1>
            <p className="text-muted-foreground">Loading site information...</p>
          </div>
        </div>
      </div>
    )
  }

  if (error || !site) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Site Details</h1>
            <p className="text-muted-foreground">Site not found</p>
          </div>
        </div>
        <Card className="border-destructive">
          <CardContent className="pt-6">
            <div className="flex items-center space-x-2">
              <AlertCircle className="h-5 w-5 text-destructive" />
              <p className="text-sm text-destructive">
                {error?.message || `Site with ID '${id}' not found`}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Extract DIA connections from site data for display
  const diaConnections: DIAConnection[] = site?.patch_matrix?.connections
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

  // Extract OOB management connection from site data
  const oobConnection: OOBManagementConnection | null = (() => {
    const conn = site?.patch_matrix?.connections?.find(c => c.connection_type === 'management_oob')
    if (!conn) return null
    return {
      id: conn.fiber_ref || 'oob',
      patchPanelPort: conn.patch_panel_port,
      switchInterface: conn.switch_interface,
      connectorType: conn.connector_type,
      cableType: conn.cable_type,
      description: conn.description,
      ipConfig: conn.ip_config as OOBManagementConnection['ipConfig'],
    }
  })()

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

  const StatusIcon = getStatusIcon(site.metadata.status)

  const managedDevices = site.devices.filter(d => d.management)
  const networkDevice = managedDevices.find(d => d.id === networkDeviceId) ?? managedDevices[0]

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center space-x-4">
          <div className="flex items-center space-x-2">
            <Server className="h-8 w-8 text-primary" />
            <div>
              <h1 className="text-3xl font-bold tracking-tight">{site.metadata.name}</h1>
              <div className="flex items-center space-x-2 text-muted-foreground">
                <MapPin className="h-4 w-4" />
                <span>{site.metadata.location}</span>
                <div className="flex items-center space-x-1">
                  <StatusIcon className={cn("h-4 w-4", getStatusColor(site.metadata.status))} />
                  <span className={cn("capitalize", getStatusColor(site.metadata.status))}>
                    {site.metadata.status}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
        
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => handleTabChange('runbooks')}>
            <FileText className="h-4 w-4 mr-2" />
            Documents
          </Button>
          <Button asChild>
            <Link to={`/sites/${id}/edit`}>
              <Edit className="h-4 w-4 mr-2" />
              Edit Site
            </Link>
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="device">Devices</TabsTrigger>
          <TabsTrigger value="network">Network</TabsTrigger>
          <TabsTrigger value="power">Power</TabsTrigger>
          <TabsTrigger value="patch-matrix">
            <Grid3X3 className="h-4 w-4 mr-1" />
            Patch Matrix
          </TabsTrigger>
          <TabsTrigger value="fibers">Fibers</TabsTrigger>
          <TabsTrigger value="runbooks">Documents</TabsTrigger>
          <TabsTrigger value="inventory">
            <Package className="h-4 w-4 mr-1" />
            Inventory
          </TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Status</CardTitle>
                <StatusIcon className={cn("h-4 w-4", getStatusColor(site.metadata.status))} />
              </CardHeader>
              <CardContent>
                <div className={cn("text-2xl font-bold capitalize", getStatusColor(site.metadata.status))}>
                  {site.metadata.status}
                </div>
                <p className="text-xs text-muted-foreground">
                  Deployed: {site.metadata.deployed_date}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Connections</CardTitle>
                <Activity className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{site.patch_matrix.connections.length}</div>
                <p className="text-xs text-muted-foreground">
                  Active connections
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Fibers</CardTitle>
                <Cable className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{site.fiber_connections.length}</div>
                <p className="text-xs text-muted-foreground">
                  Fiber deployments
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Site Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <p className="text-sm font-medium">Site ID</p>
                  <p className="text-sm text-muted-foreground">{site.id}</p>
                </div>
                <div>
                  <p className="text-sm font-medium">Template</p>
                  <p className="text-sm text-muted-foreground">{site.metadata.template}</p>
                </div>
                <div>
                  <p className="text-sm font-medium">Rack Location</p>
                  <p className="text-sm text-muted-foreground">{site.metadata.rack_location}</p>
                </div>
                <div>
                  <p className="text-sm font-medium">Rack Dimensions</p>
                  <p className="text-sm text-muted-foreground">
                    {site.metadata.rack_dimensions.height} × {site.metadata.rack_dimensions.width} × {site.metadata.rack_dimensions.depth}
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium">Patch Panel</p>
                  <p className="text-sm text-muted-foreground">
                    {site.metadata.patch_panel.max_ports} ports • U{site.metadata.patch_panel.rack_unit}
                  </p>
                </div>
                {/* Show port naming if custom (new format) OR if legacy port_range exists */}
                {((site.metadata.patch_panel.port_naming && site.metadata.patch_panel.port_naming.strategy !== 'standard') || 
                  (site.metadata.patch_panel as any).port_range) && (
                  <div>
                    <p className="text-sm font-medium">Port Naming</p>
                    <p className="text-sm text-muted-foreground">
                      {/* New format */}
                      {site.metadata.patch_panel.port_naming?.strategy === 'range' && site.metadata.patch_panel.port_naming.port_range}
                      {site.metadata.patch_panel.port_naming?.strategy === 'prefix' && `${site.metadata.patch_panel.port_naming.port_prefix} (${site.metadata.patch_panel.port_naming.port_format})`}
                      {site.metadata.patch_panel.port_naming?.strategy === 'custom' && `${site.metadata.patch_panel.port_naming.custom_ports?.length || 0} custom ports`}
                      {site.metadata.patch_panel.port_naming?.strategy === 'pair' && (
                        <span>
                          Pair-based: {site.metadata.patch_panel.port_naming.pair_range} 
                          {site.metadata.patch_panel.port_naming.pair_label_format === 'custom' && site.metadata.patch_panel.port_naming.pair_custom_label 
                            ? ` (${site.metadata.patch_panel.port_naming.pair_custom_label})`
                            : ' (Port)'
                          }
                        </span>
                      )}
                      {/* Legacy format (port_range directly on patch_panel) */}
                      {!site.metadata.patch_panel.port_naming && (site.metadata.patch_panel as any).port_range && (
                        <span className="flex items-center gap-2">
                          {(site.metadata.patch_panel as any).port_range}
                          <span className="text-xs px-1.5 py-0.5 bg-yellow-100 text-yellow-700 rounded">Legacy Format</span>
                        </span>
                      )}
                    </p>
                  </div>
                )}
              </div>
              
              {/* Facility Information Section */}
              {site.facility && (
                <div className="mt-6 pt-6 border-t">
                  <h4 className="text-sm font-semibold mb-3">Facility Information</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <p className="text-sm font-medium">Provider</p>
                      <p className="text-sm text-muted-foreground">{site.facility.provider || 'Not specified'}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium">Facility ID</p>
                      <p className="text-sm text-muted-foreground">{site.facility.facility_id || 'Not specified'}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium">Address</p>
                      <p className="text-sm text-muted-foreground">{site.facility.address || 'Not specified'}</p>
                    </div>
                    {site.facility.cage_info && (
                      <>
                        <div>
                          <p className="text-sm font-medium">Cage Number</p>
                          <p className="text-sm text-muted-foreground">{site.facility.cage_info.cage_number || 'Not specified'}</p>
                        </div>
                        <div>
                          <p className="text-sm font-medium">Cabinet Number</p>
                          <p className="text-sm text-muted-foreground">{site.facility.cage_info.cabinet_number || 'Not specified'}</p>
                        </div>
                        <div>
                          <p className="text-sm font-medium">Demarc Panel</p>
                          <p className="text-sm text-muted-foreground">{site.facility.cage_info.demarc_panel || 'Not specified'}</p>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Rack View Visualization */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Server className="h-5 w-5" />
                Equipment Rack Visualization
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <RackView
                site={site}
                connections={site.patch_matrix.connections}
                rackHeight={parseInt(site.metadata.rack_dimensions.height) || 42}
              />
              <p className="text-xs text-muted-foreground mt-4 text-center">
                Live view of equipment rack showing the patch panel (U{site.metadata.patch_panel.rack_unit}), the site's
                devices and active connections
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Devices Tab */}
        <TabsContent value="device" className="space-y-4">
          <DevicesPanel siteId={id!} devices={site.devices} siteActive={site.metadata.status === 'active'} connections={site.patch_matrix?.connections} />
        </TabsContent>

        {/* Network Tab */}
        <TabsContent value="network" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Network className="h-5 w-5" />
                <span>Network Configuration</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <p className="text-sm font-medium">Router IP</p>
                  <p className="text-sm text-muted-foreground font-mono">{site.network.router_ip}</p>
                </div>
              </div>
              {/* Management belongs to each device; with several, pick one. It's edited with the device's other details. */}
              {managedDevices.length === 0 ? (
                <p className="text-sm text-muted-foreground">No device with management settings yet; add one on the Devices tab.</p>
              ) : (
                <div className="space-y-3 border-t pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {managedDevices.length > 1 ? (
                      <Select value={networkDevice!.id} onValueChange={setNetworkDeviceId}>
                        <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {managedDevices.map(d => <SelectItem key={d.id} value={d.id}>{d.hostname}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : <p className="text-sm font-medium font-mono">{networkDevice!.hostname}</p>}
                    <Button size="sm" variant="outline" onClick={() => setManagingDevice(networkDevice!)}>Edit device</Button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm font-medium">Management</p>
                      <p className="text-sm text-muted-foreground">{managementSummary(networkDevice!)}</p>
                    </div>
                    {networkDevice!.management?.oob_gateway && (
                      <div>
                        <p className="text-sm font-medium">Gateway</p>
                        <p className="text-sm text-muted-foreground font-mono">{networkDevice!.management.oob_gateway}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* DIA Configuration View */}
          <DIAConfigurationView
            siteName={site.metadata.name}
            diaConnections={diaConnections}
          />

          {/* OOB Management View */}
          <OOBManagementView
            siteName={site.metadata.name}
            siteId={id!}
            oobConnection={oobConnection}
            managementConfig={networkDevice?.management}
          />
          <DeviceDialog
            open={!!managingDevice}
            onOpenChange={open => { if (!open) setManagingDevice(null) }}
            siteId={id!}
            device={managingDevice ?? undefined}
            siteDeviceIds={site.devices.map(d => d.id)}
            siteActive={site.metadata.status === 'active'}
            connections={site.patch_matrix?.connections}
            onSave={async fields => {
              await updateDevice.mutateAsync({ siteId: id!, deviceId: managingDevice!.id, device: fields })
              toast({ title: 'Device saved' })
            }}
          />
        </TabsContent>

        {/* Power Tab */}
        <TabsContent value="power" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Zap className="h-5 w-5" />
                <span>Power Management</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {site.power_management ? (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm font-medium">Power Circuit</p>
                      <p className="text-sm text-muted-foreground">
                        {site.power_management.power_circuit.specification}
                      </p>
                      <p className="text-xs text-muted-foreground capitalize">
                        {site.power_management.power_circuit.type} circuit
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-medium">PDU</p>
                      <p className="text-sm text-muted-foreground">
                        {site.power_management.pdu.model_description}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {site.power_management.pdu.outlet_type} outlets
                        {site.power_management.pdu.rack_position && (
                          ` • ${site.power_management.pdu.rack_position}`
                        )}
                      </p>
                    </div>
                  </div>

                  {site.power_management.power_circuit.type === 'redundant' && (
                    <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                      <div className="flex items-center space-x-2">
                        <CheckCircle2 className="h-4 w-4 text-green-600" />
                        <p className="text-sm font-medium text-green-800">Redundant Power Configuration</p>
                      </div>
                      <p className="text-xs text-green-600 mt-1">
                        This site has redundant power circuits for high availability
                      </p>
                    </div>
                  )}

                </>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <Zap className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No power management configuration available for this site.</p>
                  <p className="text-sm mt-2">
                    Power management settings can be configured when editing the site.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>


        {/* Patch Matrix Tab */}
        <TabsContent value="patch-matrix" className="space-y-4">
          <PatchMatrixContainer site={site} />
        </TabsContent>

        {/* Fibers Tab */}
        <TabsContent value="fibers" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Connected Fiber Deployments</CardTitle>
              <Button variant="outline" size="sm" asChild>
                <Link to="/fibers/create">
                  <Cable className="h-4 w-4 mr-2" />
                  Add New Fiber
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {fibersLoading ? (
                <div className="text-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-2"></div>
                  <span className="text-muted-foreground">Loading fibers...</span>
                </div>
              ) : fibersError ? (
                <div className="text-center py-8">
                  <AlertCircle className="h-8 w-8 mx-auto mb-2 text-destructive" />
                  <p className="text-destructive">Error loading fibers: {fibersError.message}</p>
                </div>
              ) : fibers && fibers.length > 0 ? (
                <div className="space-y-4">
                  {fibers.map((fiber) => {
                    // Check if fiber is assigned to patch matrix
                    const isAssigned = site?.patch_matrix?.connections?.some(conn => conn.fiber_ref === fiber.id)
                    const patchConnection = site?.patch_matrix?.connections?.find(conn => conn.fiber_ref === fiber.id)
                    
                    return (
                      <div key={fiber.id} className="border rounded-lg p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="font-medium">{fiber.metadata.name}</h4>
                          <div className="flex items-center space-x-2">
                            <span className={cn(
                              "px-2 py-1 rounded text-xs font-medium",
                              fiber.metadata.type === 'dia' && "bg-blue-100 text-blue-700",
                              fiber.metadata.type === 'wave' && "bg-green-100 text-green-700",
                              fiber.metadata.type === 'dzx' && "bg-purple-100 text-purple-700"
                            )}>
                              {fiber.metadata.type.toUpperCase()}
                            </span>
                            <span className={cn(
                              "px-2 py-1 rounded text-xs font-medium",
                              isAssigned ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"
                            )}>
                              {isAssigned ? "Assigned" : "Unassigned"}
                            </span>
                          </div>
                        </div>
                        
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                          <div>
                            <p className="font-medium">Provider</p>
                            <p className="text-muted-foreground">{fiber.metadata.provider}</p>
                          </div>
                          <div>
                            <p className="font-medium">Bandwidth</p>
                            <p className="text-muted-foreground">{fiber.metadata.bandwidth}</p>
                          </div>
                          <div>
                            <p className="font-medium">Circuit ID</p>
                            <p className="text-muted-foreground font-mono">{fiber.circuit.circuit_id}</p>
                          </div>
                        </div>

                        {isAssigned && patchConnection && (
                          <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                            <div className="flex items-center space-x-2 mb-2">
                              <CheckCircle2 className="h-4 w-4 text-green-600" />
                              <span className="text-sm font-medium text-green-800">Patch Matrix Assignment</span>
                            </div>
                            <div className="grid grid-cols-2 gap-4 text-sm text-green-700">
                              <div>
                                <span className="font-medium">Panel Port:</span> {patchConnection.patch_panel_port}
                              </div>
                              <div>
                                <span className="font-medium">Switch Interface:</span> {patchConnection.switch_interface}
                              </div>
                            </div>
                          </div>
                        )}

                        {!isAssigned && (
                          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
                            <div className="flex items-center space-x-2 mb-2">
                              <Clock className="h-4 w-4 text-yellow-600" />
                              <span className="text-sm font-medium text-yellow-800">Ready for Assignment</span>
                            </div>
                            <p className="text-sm text-yellow-700">
                              This fiber is connected to the site but not assigned to a patch matrix port. 
                              Use the <strong>Patch Matrix</strong> tab to assign it.
                            </p>
                          </div>
                        )}
                        
                        <div className="flex items-center space-x-2">
                          <Button asChild variant="outline" size="sm">
                            <Link to={`/fibers/${fiber.id}`}>View Details</Link>
                          </Button>
                          {!isAssigned && (
                            <Button variant="outline" size="sm" onClick={switchToPatchMatrixTab}>
                              <Grid3X3 className="h-4 w-4 mr-1" />
                              Assign to Patch
                            </Button>
                          )}
                          <Button 
                            variant="outline" 
                            size="sm"
                            onClick={async () => {
                              const confirmMessage = isAssigned 
                                ? `Are you sure you want to disconnect ${fiber.metadata.name} from ${site.metadata.name}?\n\nThis will remove:\n• The patch matrix assignment\n• The fiber endpoint from this site\n• The fiber from this site's connection list`
                                : `Are you sure you want to disconnect ${fiber.metadata.name} from ${site.metadata.name}?\n\nThis will remove:\n• The fiber endpoint from this site\n• The fiber from this site's connection list`;
                              
                              const confirmed = confirm(confirmMessage);
                              if (!confirmed) return;
                              
                              await handleDisconnectFiber(fiber, isAssigned);
                            }}
                            className="text-destructive hover:text-destructive-foreground"
                          >
                            Disconnect
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <Cable className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No fiber deployments connected to this site.</p>
                  <p className="text-sm mt-2">
                    Create a new fiber deployment or connect existing fibers to this site.
                  </p>
                  <div className="flex items-center justify-center gap-2 mt-4">
                    <Button asChild variant="outline">
                      <Link to="/fibers/create">
                        <Cable className="h-4 w-4 mr-2" />
                        Create New Fiber
                      </Link>
                    </Button>
                    <Button 
                      variant="outline" 
                      onClick={() => {
                        // Scroll to fiber management section
                        const element = document.getElementById('fiber-connection-management')
                        element?.scrollIntoView({ behavior: 'smooth' })
                      }}
                    >
                      <Network className="h-4 w-4 mr-2" />
                      Connect Existing Fiber
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Fiber Connection Management */}
          <Card id="fiber-connection-management">
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                <span>Fiber Connection Management</span>
                <Badge variant="outline">Site-Side Management</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                <div>
                  <h4 className="font-medium mb-3">Connect Existing Fibers to This Site</h4>
                  <p className="text-sm text-muted-foreground mb-4">
                    Search and connect existing fiber deployments to this site. This will make them available 
                    for patch matrix assignment.
                  </p>
                  
                  <div className="border rounded-lg p-4 bg-blue-50">
                    <div className="flex items-center space-x-2 mb-3">
                      <Network className="h-4 w-4 text-blue-600" />
                      <span className="text-sm font-medium text-blue-900">Quick Connect Workflow</span>
                    </div>
                    <p className="text-sm text-blue-700 mb-3">
                      To connect a fiber to this site, you can:
                    </p>
                    <ol className="text-sm text-blue-700 space-y-1 list-decimal list-inside">
                      <li>Go to the fiber's detail page and add this site as an endpoint</li>
                      <li>Edit the fiber and add <code className="bg-blue-100 px-1 rounded">{site.id}</code> as a site endpoint</li>
                      <li>Or create a new fiber deployment with this site pre-selected</li>
                    </ol>
                    <div className="flex items-center gap-2 mt-4">
                      <Button size="sm" asChild>
                        <Link to="/fibers">
                          <Cable className="h-4 w-4 mr-1" />
                          Browse All Fibers
                        </Link>
                      </Button>
                      <Button size="sm" variant="outline" asChild>
                        <Link to={`/fibers/create?site=${site.id}`}>
                          <Cable className="h-4 w-4 mr-1" />
                          Create New Fiber
                        </Link>
                      </Button>
                    </div>
                  </div>
                </div>

                {fibers && fibers.length > 0 && (
                  <div>
                    <h4 className="font-medium mb-3">Disconnect Fibers from This Site</h4>
                    <p className="text-sm text-muted-foreground mb-4">
                      Remove fiber connections from this site. This will also remove any patch matrix assignments.
                    </p>
                    
                    <div className="space-y-2">
                      {fibers.map((fiber) => {
                        const isAssigned = site?.patch_matrix?.connections?.some(conn => conn.fiber_ref === fiber.id)
                        
                        return (
                          <div key={fiber.id} className="flex items-center justify-between p-3 border rounded">
                            <div>
                              <span className="font-medium">{fiber.metadata.name}</span>
                              <div className="text-sm text-muted-foreground">
                                {fiber.metadata.provider} • {fiber.metadata.bandwidth}
                                {isAssigned && <span className="text-green-600 ml-2">• Assigned to Patch Matrix</span>}
                              </div>
                            </div>
                            <Button 
                              variant="outline" 
                              size="sm"
                              onClick={async () => {
                                const confirmMessage = isAssigned 
                                  ? `Are you sure you want to disconnect ${fiber.metadata.name} from this site?\n\nThis will remove:\n• The patch matrix assignment\n• The fiber endpoint from this site\n• The fiber from this site's connection list`
                                  : `Are you sure you want to disconnect ${fiber.metadata.name} from this site?\n\nThis will remove:\n• The fiber endpoint from this site\n• The fiber from this site's connection list`;
                                
                                const confirmed = confirm(confirmMessage);
                                if (!confirmed) return;
                                
                                await handleDisconnectFiber(fiber, isAssigned);
                              }}
                            >
                              Disconnect
                            </Button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Documents Tab (the runbooks value preserves existing deep links). */}
        <TabsContent value="runbooks" className="space-y-4">
          <DocumentsPanel siteCode={id!} />
        </TabsContent>

        {/* Inventory Tab */}
        <TabsContent value="inventory" className="space-y-4">
          <InventoryTable
            items={inventory || []}
            siteId={id!}
            loading={inventoryLoading}
            onAssign={handleAssignInventory}
            onUnassign={handleUnassignInventory}
            onStatusChange={handleStatusChange}
            onMove={setMoving}
          />
          <MoveInventoryDialog item={moving} onOpenChange={open => { if (!open) setMoving(null) }} fromSiteId={site?.id} onMove={handleMoveInventory} />
          {inventoryError && (
            <Card className="border-destructive">
              <CardContent className="pt-6">
                <div className="flex items-center space-x-2">
                  <AlertCircle className="h-5 w-5 text-destructive" />
                  <p className="text-sm text-destructive">
                    Error loading inventory: {inventoryError.message}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

      </Tabs>
    </div>
  )
}
