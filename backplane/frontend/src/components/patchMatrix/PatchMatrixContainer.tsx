// PatchMatrixContainer.tsx - Main container with state management
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { SiteDeployment, FiberDeployment } from '../../types';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Checkbox } from '../ui/checkbox';
import { Settings, AlertTriangle, CheckCircle, Cable, List, Network } from 'lucide-react';
import { cn } from '../../utils/cn';
import { CONNECTOR_TYPES, CABLE_TYPES, generateSwitchInterfaces } from '../../../../shared/constants';
import { generateSitePortNames } from '../../../../shared/portUtils';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';
import { EditConnectionDialog } from './EditConnectionDialog';
import { useAssignPort, useDisconnectPort, useUpdateConnection } from '../../api/hooks';
import InteractivePatchMatrix from './InteractivePatchMatrix';
import ValidationPanel from './ValidationPanel';
import { 
  validatePortAssignment, 
  getValidDropZones,
  PORT_CAPABILITIES,
  type ValidationResult 
} from './PortRulesEngine';
import { deviceInterfaces, interfaceValue, parseInterfaceValue, siteSwitch } from '../../utils/devices';

interface PatchMatrixContainerProps {
  site: SiteDeployment;
  className?: string;
}

const PatchMatrixContainer: React.FC<PatchMatrixContainerProps> = ({
  site,
  className = '',
}) => {
  // Mutations for port operations
  const assignPortMutation = useAssignPort();
  const disconnectPortMutation = useDisconnectPort();
  const updateConnectionMutation = useUpdateConnection();

  // View mode state
  const [viewMode, setViewMode] = React.useState<'list' | 'visual'>('list');
  
  // State for assignment dropdowns
  const [selectedAssignments, setSelectedAssignments] = React.useState<Record<string, { patchPort: string, switchInterface: string, connectorType: string, cableType: string, description: string }>>({});
  
  // Drag state for visual patch matrix
  const [dragState, setDragState] = React.useState<{
    phase: 'fiber-to-patch' | 'patch-to-switch' | null;
    fiberId: string | null;
    validPatchPorts: string[];
    validDropZones: (number | string)[]; // Can include 'Management1'
    hoveredPort: string | null;
  }>({
    phase: null,
    fiberId: null,
    validPatchPorts: [],
    validDropZones: [],
    hoveredPort: null
  });
  
  // Validation state
  const [validationResult, setValidationResult] = React.useState<ValidationResult | null>(null);
  
  // State for disconnect modal
  const [disconnectModal, setDisconnectModal] = React.useState<{
    isOpen: boolean;
    fiberId: string;
    fiberName: string;
    switchInterface: string;
    removeReference: boolean;
  }>({
    isOpen: false,
    fiberId: '',
    fiberName: '',
    switchInterface: '',
    removeReference: false,
  });

  // State for edit connection dialog
  const [editDialog, setEditDialog] = React.useState<{
    isOpen: boolean;
    connection: any | null;
  }>({
    isOpen: false,
    connection: null,
  });

  // Fetch ALL fibers connected to this site, same as Fibers tab
  const { data: allSiteFibers = [], isLoading: fibersLoading } = useQuery<FiberDeployment[]>({
    queryKey: ['sites', site.id, 'fibers'],
    staleTime: 0, // Always refetch to ensure fresh data
    queryFn: async () => {
      try {
        const apiUrl = `/api/sites/${site.id}/fibers`;
        
        const response = await fetch(apiUrl);
        
        if (!response.ok) {
          const errorText = await response.text();
          console.error('❌ API Error Response:', errorText)
          throw new Error(`API Error ${response.status}: ${errorText}`);
        }
        
        const result = await response.json();
      
      // Extract data - this endpoint returns { success: true, data: [...] }
      if (result.success && Array.isArray(result.data)) {
        return result.data;
      }
      
      // Fallback for unexpected structure
      console.warn('Unexpected API response structure:', result);
      return [];
      } catch (error) {
        console.error('PatchMatrix API Error:', error);
        throw error; // Re-throw to let React Query handle it
      }
    },
  });

  // Filter to only unassigned fibers (not in patch matrix)
  const availableFibers = React.useMemo(() => {
    if (!allSiteFibers || !Array.isArray(allSiteFibers)) return [];
    
    // Get fiber IDs already assigned in patch matrix
    const assignedFiberIds = site.patch_matrix?.connections?.map((conn: any) => conn.fiber_ref) || [];
    
    // Filter out assigned fibers
    const unassigned = allSiteFibers.filter(fiber => !assignedFiberIds.includes(fiber.id));
    
    console.log(`PatchMatrix: ${allSiteFibers.length} total fibers, ${assignedFiberIds.length} assigned, ${unassigned.length} available for assignment`);
    
    return unassigned;
  }, [allSiteFibers, site.patch_matrix?.connections]);

  // Generate available patch panel ports using site-specific naming
  // Ports where a fiber is still delivered without a patch (after a disconnect): not free for another fiber.
  const deliveredPorts = new Map<string, string>(
    allSiteFibers.flatMap((fiber: FiberDeployment) => (fiber.endpoints ?? [])
      .filter((end: any) => end.site_id === site.id && end.port && !site.patch_matrix?.connections?.some((c: any) => c.patch_panel_port === end.port))
      .map((end: any): [string, string] => [String(end.port), fiber.id])),
  );

  const availablePatchPorts = generateSitePortNames(site.metadata.patch_panel)
    .filter((portStr: string) => {
      // Filter out ports that are already used in patch matrix connections
      const usedPorts = site.patch_matrix?.connections?.map((conn: any) => conn.patch_panel_port) || [];
      return !usedPorts.includes(portStr);
    });

  // The interfaces connections can end on, per device (the site's switch first). With one device the select lists
  // its interfaces by name; with several, grouped by device, each value naming its device.
  const connections: any[] = site.patch_matrix?.connections || [];
  const interfaceGroups = deviceInterfaces(site, model => generateSwitchInterfaces(model as any)).map(({ device, interfaces }) => ({
    device,
    options: interfaces.map(iface => ({ value: interfaceValue(site, device.id, iface), label: iface })),
  }));
  const severalDevices = interfaceGroups.length > 1;
  const usedInterfaces = new Set(connections.map(conn => interfaceValue(site, conn.device_id, conn.switch_interface)));
  const availableInterfaceGroups = interfaceGroups.map(group => ({ ...group, options: group.options.filter(o => !usedInterfaces.has(o.value)) }));
  /** A connection's interface as shown: with several devices, the device's name first. */
  const interfaceLabel = (conn: any) => severalDevices && conn.device_name ? `${conn.device_name} / ${conn.switch_interface}` : conn.switch_interface;
  /** A connection's interface, and the converter it runs through first, if any. */
  const pathLabel = (conn: any) => conn.via ? `${conn.via.device_name} → ${interfaceLabel(conn)}` : interfaceLabel(conn);
  // Converters a connection can run through: those no other connection uses.
  const converters = (site.devices ?? []).filter(d => d.kind === 'converter');
  const freeConverters = (own?: string) => converters.filter(c => c.id === own || !connections.some(conn => conn.via?.device_id === c.id && conn.status !== 'decommissioned'));

  const handleAssignmentChange = (fiberId: string, field: 'patchPort' | 'switchInterface' | 'connectorType' | 'cableType' | 'description', value: string | number) => {
    setSelectedAssignments(prev => ({
      ...prev,
      [fiberId]: {
        ...prev[fiberId],
        [field]: value
      }
    }));
  };

  const handleAssignFiber = async (fiberId: string) => {
    const assignment = selectedAssignments[fiberId];
    if (!assignment?.patchPort || !assignment?.switchInterface || !assignment?.connectorType || !assignment?.cableType) {
      alert('Please select patch port, switch interface, connector type, and cable type');
      return;
    }

    try {
      const fiber = availableFibers.find(f => f.id === fiberId);
      const fiberName = fiber?.metadata?.name || fiberId;
      const connectionType = fiber?.metadata?.type || 'service';

      // Auto-generate description if not provided
      const description = assignment.description || `${connectionType.toUpperCase()} connection - ${fiberName}`;

      await assignPortMutation.mutateAsync({
        siteId: site.id,
        fiberId: fiberId,
        patchPanelPort: assignment.patchPort,
        switchInterface: parseInterfaceValue(assignment.switchInterface).iface,
        deviceId: parseInterfaceValue(assignment.switchInterface).deviceId,
        connectorType: assignment.connectorType,
        cableType: assignment.cableType,
        description: description,
      });

      alert(`✅ Successfully assigned ${fiberName}\n` +
            `📍 Patch Panel Port: ${assignment.patchPort}\n` +
            `🔌 Switch Interface: ${assignment.switchInterface}\n` +
            `🔗 Connector: ${assignment.connectorType}\n` +
            `📡 Cable: ${assignment.cableType}\n` +
            `📝 Description: ${description}`);
      
      // Clear the selection
      setSelectedAssignments(prev => {
        const newState = { ...prev };
        delete newState[fiberId];
        return newState;
      });
      // Data will automatically refresh via React Query cache invalidation
    } catch (error) {
      alert(`❌ Assignment failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  };

  const openDisconnectModal = (fiberId: string, switchInterface: string) => {
    if (!fiberId) {
      alert('Invalid fiber ID');
      return;
    }
    
    // Find the fiber to get its name
    const fiber = allSiteFibers.find(f => f.id === fiberId);
    const fiberName = fiber?.metadata?.name || fiberId;
    
    setDisconnectModal({
      isOpen: true,
      fiberId,
      fiberName,
      switchInterface,
      removeReference: false,
    });
  };

  const handleDisconnectConfirm = async () => {
    const { fiberId, fiberName, removeReference } = disconnectModal;
    
    try {
      await disconnectPortMutation.mutateAsync({
        siteId: site.id,
        fiberId: fiberId,
        removeReference: removeReference,
      });

      // Close modal - data will automatically refresh via React Query cache invalidation
      setDisconnectModal({
        isOpen: false,
        fiberId: '',
        fiberName: '',
        switchInterface: '',
        removeReference: false,
      });

      alert(`✅ Successfully disconnected ${fiberName}`);
    } catch (error) {
      alert(`❌ Disconnect failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  };

  const openEditDialog = (connection: any) => {
    // The dialog picks an interface by its select value (device-qualified when it isn't on the site's switch).
    setEditDialog({
      isOpen: true,
      connection: { ...connection, switch_interface: interfaceValue(site, connection.device_id, connection.switch_interface) },
    });
  };

  const handleEditConnectionSave = async (updatedFields: any) => {
    if (!editDialog.connection) return;
    const before = editDialog.connection;

    // Changing how an installed connection is built takes it back to In progress (the backend's rule): ports moved,
    // or a recorded connector, cable or media type replaced. Inventory that no longer fits is released.
    const replaced = (key: 'connector_type' | 'cable_type' | 'media_type') =>
      updatedFields[key] !== undefined && !!before[key] && updatedFields[key] !== before[key];
    const viaChanged = (updatedFields.via_device_id ?? '') !== (before.via?.device_id ?? '');
    // Through a converter, the panel side's own connector and cable.
    const panelBefore = before.segments?.[0] ?? {}
    const panelReplaced = (key: 'connector_type' | 'cable_type') =>
      !viaChanged && !!updatedFields.via_device_id && !!panelBefore[key] && (updatedFields[`panel_${key}`] ?? '') !== panelBefore[key];
    const rebuilt = before.status === 'installed' && (updatedFields.patch_panel_port !== before.patch_panel_port ||
      updatedFields.switch_interface !== before.switch_interface || viaChanged || replaced('connector_type') || replaced('cable_type') || replaced('media_type') ||
      panelReplaced('connector_type') || panelReplaced('cable_type'));
    // Adding, changing or removing the converter lays the connection out again; its inventory is released.
    if (viaChanged && !rebuilt && !window.confirm(`Changing the converter lays ${before.fiber_ref} out again; its assigned inventory is released. Continue?`)) return;
    if (rebuilt && !window.confirm(
      `${interfaceLabel({ ...before, switch_interface: parseInterfaceValue(before.switch_interface).iface })} is installed. Saving this change sets it back to In progress until it's installed as changed.` +
      (replaced('cable_type') || replaced('media_type') ? ' Its cable will be released.' : '') +
      (replaced('connector_type') ? ' Its transceiver and adapter will be released.' : '') +
      (panelReplaced('cable_type') ? ' The panel side\'s cable will be released.' : '') +
      (panelReplaced('connector_type') ? ' The panel side\'s optics will be released.' : '') +
      (viaChanged ? ' Its converter changes, so all its inventory is released.' : '') +
      ' Continue?')) return;

    try {
      await updateConnectionMutation.mutateAsync({
        siteId: site.id,
        switchInterface: parseInterfaceValue(before.switch_interface).iface,
        deviceId: before.device_id,
        patchPanelPort: updatedFields.patch_panel_port,
        ...(updatedFields.switch_interface !== before.switch_interface ? {
          newSwitchInterface: parseInterfaceValue(updatedFields.switch_interface).iface,
          newDeviceId: parseInterfaceValue(updatedFields.switch_interface).deviceId ?? siteSwitch(site)?.id,
        } : {}),
        connectorType: updatedFields.connector_type,
        cableType: updatedFields.cable_type,
        description: updatedFields.description,
        mediaType: updatedFields.media_type,
        ...(viaChanged ? { viaDeviceId: updatedFields.via_device_id ?? '' } : {}),
        ...(updatedFields.via_device_id ? { panelConnectorType: updatedFields.panel_connector_type ?? '', panelCableType: updatedFields.panel_cable_type ?? '' } : {}),
      });

      alert(rebuilt ? `✅ Connection updated and set back to In progress` : `✅ Successfully updated connection`);
      setEditDialog({ isOpen: false, connection: null });
    } catch (error) {
      throw error; // Let the dialog handle the error display
    }
  };
  
  // Visual patch matrix: handle fiber drop on patch panel
  const handleVisualPatchPanelDrop = React.useCallback((fiberId: string, patchPort: string) => {
    console.log('✅ Phase 1 complete: Fiber assigned to patch panel', { fiberId, patchPort });
    
    // Get fiber to calculate valid switch ports for phase 2
    const fiber = allSiteFibers.find((f: FiberDeployment) => f.id === fiberId);
    if (!fiber) return;
    
    // Calculate valid switch port drop zones for phase 2
    const currentAssignments = (site.patch_matrix?.connections || []).map((c: any) => {
      const match = c.switch_interface.match(/(\d+)\/1$/);
      return {
        portNumber: match ? parseInt(match[1], 10) : (c.switch_interface === 'Management1' ? 'Management1' : 0),
        interface: c.switch_interface
      };
    });
    
    const validDropZones = getValidDropZones(fiber, currentAssignments);
    
    console.log('🎯 Phase 2: Click a switch port to complete assignment', { validDropZones });
    
    // Store first phase assignment and prepare for phase 2 (CLICK mode, not drag)
    setDragState({
      phase: 'patch-to-switch',
      fiberId: fiberId,
      validPatchPorts: [],
      validDropZones,
      hoveredPort: null
    });
  }, [allSiteFibers, site.patch_matrix?.connections]);
  
  // Visual patch matrix: complete assignment with switch port drop
  const handleVisualSwitchPortDrop = React.useCallback((
    fiberId: string, 
    patchPort: string, 
    switchInterface: string,
    details: { connectorType: string; cableType: string; description?: string }
  ) => {
    // Get fiber to determine connection details
    const fiber = allSiteFibers.find((f: FiberDeployment) => f.id === fiberId);
    if (!fiber) return;
    
    // Extract port number for validation - handle Management1 specially
    const portMatch = switchInterface.match(/(\d+)\/1$/);
    const portNumber = portMatch ? parseInt(portMatch[1], 10) : (switchInterface === 'Management1' ? 'Management1' : 0);
    
    // Validate the assignment
    const connectionType = fiber.metadata?.type as 'dia' | 'wave' | 'dzx' | 'backbone' | 'management_oob';
    const speed = fiber.metadata?.bandwidth?.includes('100M') ? '100M' : 
                  fiber.metadata?.bandwidth?.includes('1G') ? '1G' :
                  fiber.metadata?.bandwidth?.includes('10G') ? '10G' : '100G';
    const currentAssignments = (site.patch_matrix?.connections || []).map((c: any) => {
      const match = c.switch_interface.match(/(\d+)\/1$/);
      return {
        portNumber: match ? parseInt(match[1], 10) : (c.switch_interface === 'Management1' ? 'Management1' : 0),
        interface: c.switch_interface
      };
    });
    
    const validation = validatePortAssignment(portNumber, connectionType, speed, currentAssignments);
    setValidationResult(validation);
    
    if (!validation.valid) {
      // Show validation errors, don't proceed with assignment
      return;
    }
    
    // Proceed with assignment using user-confirmed details
    assignPortMutation.mutate({
      siteId: site.id,
      fiberId,
      patchPanelPort: patchPort,
      switchInterface,
      connectorType: details.connectorType,
      cableType: details.cableType,
      description: details.description
    });
    
    // Reset drag state
    setDragState({
      phase: null,
      fiberId: null,
      validPatchPorts: [],
      validDropZones: [],
      hoveredPort: null
    });
    
    // Clear validation after successful assignment
    setTimeout(() => setValidationResult(null), 3000);
  }, [allSiteFibers, site, assignPortMutation]);
  
  // Handle fiber drag start (for visual mode)
  const handleFiberDragStart = React.useCallback((fiberId: string) => {
    console.log('🎯 Starting fiber drag:', fiberId);
    const fiber = allSiteFibers.find((f: FiberDeployment) => f.id === fiberId);
    if (!fiber) {
      console.error('Fiber not found:', fiberId);
      return;
    }
    
    // Calculate valid patch ports (all available ones, and the port this fiber is delivered to)
    const validPatchPorts = availablePatchPorts.filter(port => !deliveredPorts.has(port) || deliveredPorts.get(port) === fiberId);
    
    // Calculate valid switch port drop zones based on fiber type
    const currentAssignments = (site.patch_matrix?.connections || []).map((c: any) => {
      const match = c.switch_interface.match(/(\d+)\/1$/);
      return {
        portNumber: match ? parseInt(match[1], 10) : (c.switch_interface === 'Management1' ? 'Management1' : 0),
        interface: c.switch_interface
      };
    });
    
    const validDropZones = getValidDropZones(fiber, currentAssignments);
    
    const newDragState = {
      phase: 'fiber-to-patch' as const,
      fiberId,
      validPatchPorts,
      validDropZones,
      hoveredPort: null
    };
    
    console.log('Setting drag state:', newDragState);
    setDragState(newDragState);
  }, [allSiteFibers, availablePatchPorts, deliveredPorts, site.patch_matrix?.connections]);

  if (fibersLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-2"></div>
          <span className="text-muted-foreground">Loading patch matrix...</span>
        </div>
      </div>
    );
  }


  return (
    <div className={`patch-matrix-container ${className}`}>
      {/* Header */}
      <div className="mb-6">
        <h2 className="text-2xl font-bold">Patch Matrix Configuration</h2>
        <p className="text-muted-foreground">
          7280CR3A-32S Switch • Current connections and available fibers for {site.metadata?.name || site.id}
        </p>
      </div>

      {/* Main content area - Simple placeholder for now */}
      <div className="space-y-6">
        {/* Current patch matrix connections */}
        <Card>
          <CardHeader>
            <CardTitle>Current Patch Matrix Configuration</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {site.patch_matrix?.connections && Array.isArray(site.patch_matrix.connections) 
                ? site.patch_matrix.connections.map((connection: any, index: number) => (
                <div key={index} className="border rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-medium">{connection.description}</h4>
                    <div className="flex items-center space-x-2">
                      <ConnectionStatusBadge
                        siteId={site.id}
                        interfaceName={connection.switch_interface}
                        deviceId={connection.device_id}
                        segments={connection.segments}
                        currentStatus={connection.status}
                        connectorType={connection.connector_type}
                        cableType={connection.cable_type}
                        showEdit={true}
                      />
                      <Badge 
                        variant="outline"
                        className={
                          connection.connection_type === 'dia' ? 'bg-blue-100 text-blue-700' :
                          connection.connection_type === 'wave' ? 'bg-green-100 text-green-700' :
                          connection.connection_type === 'dzx' ? 'bg-purple-100 text-purple-700' :
                          'bg-gray-100 text-gray-700'
                        }
                      >
                        {connection.connection_type.toUpperCase()}
                      </Badge>
                    </div>
                  </div>

                  {/* Connection Summary */}
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium text-blue-900">Connection Summary</span>
                      <div className="flex items-center space-x-2">
                        <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200 text-xs">
                          {connection.connector_type || 'QSFP-100G-LR4'}
                        </Badge>
                        <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200 text-xs">
                          {connection.cable_type || 'LC/LC'}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex items-center space-x-4 text-sm text-blue-700">
                      <span className="font-medium">{connection.patch_panel_port}</span>
                      <span>→</span>
                      <span className="font-mono">{pathLabel(connection)}</span>
                      <span>→</span>
                      <span className="text-xs opacity-75">{connection.media_type || 'Single-Mode Fiber'}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 text-sm">
                    <div>
                      <p className="font-medium">Patch Panel Port</p>
                      <p className="text-muted-foreground">{connection.patch_panel_port}</p>
                    </div>
                    <div>
                      <p className="font-medium">{severalDevices ? 'Device Interface' : 'Switch Interface'}</p>
                      <p className="text-muted-foreground font-mono">{pathLabel(connection)}</p>
                    </div>
                    <div>
                      <p className="font-medium">Connector Type</p>
                      <div className="flex items-center space-x-1">
                        <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200">
                          {connection.connector_type || 'QSFP-100G-LR4'}
                        </Badge>
                      </div>
                    </div>
                    <div>
                      <p className="font-medium">Cable Type</p>
                      <div className="flex items-center space-x-1">
                        <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">
                          {connection.cable_type || 'LC/LC'}
                        </Badge>
                      </div>
                    </div>
                    <div>
                      <p className="font-medium">Media Type</p>
                      <p className="text-muted-foreground text-xs">{connection.media_type || 'Single-Mode Fiber'}</p>
                    </div>
                    <div>
                      <p className="font-medium">Fiber Reference</p>
                      <p className="text-muted-foreground font-mono text-xs">{connection.fiber_ref || 'N/A'}</p>
                    </div>
                  </div>
                  
                  <div className="flex justify-end space-x-2 pt-3 border-t">
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => openEditDialog(connection)}
                      className="text-blue-600 hover:text-blue-700"
                    >
                      Edit
                    </Button>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => openDisconnectModal(connection.fiber_ref, connection.switch_interface)}
                      className="text-destructive hover:text-destructive"
                    >
                      Disconnect
                    </Button>
                  </div>
                </div>
              )) : []}
              
              {(!site.patch_matrix?.connections || !Array.isArray(site.patch_matrix.connections) || site.patch_matrix.connections.length === 0) && (
                <div className="text-center py-8 text-muted-foreground">
                  <AlertTriangle className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No patch matrix connections configured for this site.</p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Available fibers */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>Available Fibers for Assignment</span>
              <Badge variant="secondary">
                {Array.isArray(availableFibers) ? availableFibers.length : 0} available
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {Array.isArray(availableFibers) ? availableFibers.map(fiber => (
                <Card 
                  key={fiber.id} 
                  className={cn(
                    "border-dashed border-2 hover:border-solid hover:border-blue-300 transition-all cursor-move",
                    dragState?.fiberId === fiber.id && "border-blue-500 border-solid bg-blue-50 shadow-lg scale-105"
                  )}
                  draggable={viewMode === 'visual'}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', fiber.id);
                    handleFiberDragStart(fiber.id);
                  }}
                  onDragEnd={() => {
                    // Clear drag state styling if phase 1 wasn't completed
                    // (Phase 1 completion will set it to 'patch-to-switch', so we only clear if still in 'fiber-to-patch')
                    setDragState(prev => {
                      if (prev?.phase === 'fiber-to-patch') {
                        return {
                          phase: null,
                          fiberId: null,
                          validPatchPorts: [],
                          validDropZones: [],
                          hoveredPort: null
                        };
                      }
                      return prev;
                    });
                  }}
                >
                  <CardContent className="p-4">
                    {viewMode === 'visual' && (
                      <div className="mb-2 flex items-center text-xs text-blue-600 font-medium">
                        <Cable className="h-3 w-3 mr-1" />
                        Drag onto patch panel to assign
                      </div>
                    )}
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <h4 className="font-medium">{fiber.metadata?.name || fiber.id}</h4>
                        <div className="flex items-center space-x-2 mt-1">
                          <Badge variant="outline" className={cn(
                            fiber.metadata?.type === 'dia' && "bg-blue-50 text-blue-700 border-blue-200",
                            fiber.metadata?.type === 'wave' && "bg-green-50 text-green-700 border-green-200", 
                            fiber.metadata?.type === 'dzx' && "bg-purple-50 text-purple-700 border-purple-200"
                          )}>
                            {fiber.metadata?.type?.toUpperCase() || 'Unknown'}
                          </Badge>
                          <Badge variant="secondary">
                            {fiber.metadata?.bandwidth || 'Unknown'}
                          </Badge>
                        </div>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-sm mb-4">
                      <div>
                        <span className="font-medium text-muted-foreground">Provider:</span>
                        <p>{fiber.metadata?.provider || 'Unknown'}</p>
                      </div>
                      <div>
                        <span className="font-medium text-muted-foreground">Circuit ID:</span>
                        <p className="font-mono text-xs">{fiber.circuit?.circuit_id || fiber.id}</p>
                      </div>
                      <div>
                        <span className="font-medium text-muted-foreground">Status:</span>
                        <p className="text-green-600 capitalize">{fiber.metadata?.status || 'Unknown'}</p>
                      </div>
                      <div>
                        <span className="font-medium text-muted-foreground">Cable Type:</span>
                        <div className="flex items-center space-x-1">
                          <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">
                            {fiber.endpoints?.[0]?.cable_type || 'LC/LC'}
                          </Badge>
                        </div>
                      </div>
                      <div>
                        <span className="font-medium text-muted-foreground">Current Connector:</span>
                        <div className="flex items-center space-x-1">
                          <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                            {fiber.endpoints?.[0]?.connector_type || 'Not Set'}
                          </Badge>
                        </div>
                      </div>
                      <div>
                        <span className="font-medium text-muted-foreground">Connection Status:</span>
                        <p className="text-yellow-600">🔄 Ready for Assignment</p>
                      </div>
                    </div>

                    {/* Quick Assignment - Only show in List View */}
                    {viewMode === 'list' && (
                    <div className="bg-gray-50 rounded-lg p-3 mb-4">
                      <h5 className="text-sm font-medium mb-2">Quick Assignment</h5>
                      <p className="text-xs text-muted-foreground mb-3">
                        Assign this fiber to an available patch panel port, switch interface, connector type, and cable type.
                      </p>
                      
                      <div className="grid grid-cols-1 gap-3">
                        {/* Description Input */}
                        <div>
                          <label className="text-xs font-medium text-muted-foreground">Connection Description (Optional)</label>
                          <input
                            type="text"
                            className="w-full mt-1 text-xs border rounded px-2 py-1.5"
                            placeholder={`${(fiber.metadata?.type || 'service').toUpperCase()} connection - ${fiber.metadata?.name || fiber.id}`}
                            value={selectedAssignments[fiber.id]?.description || ''}
                            onChange={(e) => handleAssignmentChange(fiber.id, 'description', e.target.value)}
                          />
                        </div>

                        {/* Port and Interface Selection */}
                        <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
                          <div>
                            <label className="text-xs font-medium text-muted-foreground">Patch Port</label>
                            <select 
                              className="w-full mt-1 text-xs border rounded px-2 py-1"
                              value={selectedAssignments[fiber.id]?.patchPort || ''}
                              onChange={(e) => handleAssignmentChange(fiber.id, 'patchPort', e.target.value)}
                            >
                              <option value="">Select Port...</option>
                              {availablePatchPorts.filter(port => !deliveredPorts.has(port) || deliveredPorts.get(port) === fiber.id).map((port: string) => (
                                <option key={port} value={port}>{port}{deliveredPorts.get(port) === fiber.id ? ' (delivered here)' : ''}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-xs font-medium text-muted-foreground">Switch Interface</label>
                            <select 
                              className="w-full mt-1 text-xs border rounded px-2 py-1"
                              value={selectedAssignments[fiber.id]?.switchInterface || ''}
                              onChange={(e) => handleAssignmentChange(fiber.id, 'switchInterface', e.target.value)}
                            >
                              <option value="">Select Interface...</option>
                              {severalDevices
                                ? availableInterfaceGroups.map(group => (
                                  <optgroup key={group.device.id} label={group.device.hostname}>
                                    {group.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                                  </optgroup>
                                ))
                                : availableInterfaceGroups[0]?.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="text-xs font-medium text-muted-foreground">Connector Type</label>
                            <select 
                              className="w-full mt-1 text-xs border rounded px-2 py-1"
                              value={selectedAssignments[fiber.id]?.connectorType || ''}
                              onChange={(e) => handleAssignmentChange(fiber.id, 'connectorType', e.target.value)}
                            >
                              <option value="">Select Connector...</option>
                              {CONNECTOR_TYPES.map(connector => (
                                <option key={connector.value} value={connector.value}>{connector.label}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-xs font-medium text-muted-foreground">Cable Type</label>
                            <select 
                              className="w-full mt-1 text-xs border rounded px-2 py-1"
                              value={selectedAssignments[fiber.id]?.cableType || ''}
                              onChange={(e) => handleAssignmentChange(fiber.id, 'cableType', e.target.value)}
                            >
                              <option value="">Select Cable...</option>
                              {CABLE_TYPES.map(cable => (
                                <option key={cable.value} value={cable.value}>{cable.label}</option>
                              ))}
                            </select>
                          </div>
                          <div className="flex items-end">
                            <Button 
                              size="sm" 
                              className="w-full text-xs"
                              onClick={() => handleAssignFiber(fiber.id)}
                              disabled={!selectedAssignments[fiber.id]?.patchPort || !selectedAssignments[fiber.id]?.switchInterface || !selectedAssignments[fiber.id]?.connectorType || !selectedAssignments[fiber.id]?.cableType}
                            >
                              Assign
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                    )}

                    <div className="flex items-center justify-between">
                      <Button variant="ghost" size="sm" asChild>
                        <a href={`/fibers/${fiber.id}`}>
                          <Cable className="h-3 w-3 mr-1" />
                          View Details
                        </a>
                      </Button>
                      
                      {viewMode === 'visual' ? (
                        <div className="text-xs text-blue-600 font-medium">
                          ⬇️ Drag to patch panel below
                        </div>
                      ) : (
                        <div className="text-xs text-muted-foreground">
                          Ready for patch matrix assignment
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )) : []}
              
              {(!Array.isArray(availableFibers) || availableFibers.length === 0) && (
                <div className="text-center py-8 text-muted-foreground">
                  <CheckCircle className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p className="text-lg font-medium">No fibers ready for assignment</p>
                  <p className="text-sm mt-2">
                    All fibers connected to this site are already assigned to patch matrix ports.
                  </p>
                  <div className="mt-4 p-4 bg-blue-50 rounded-lg text-left max-w-md mx-auto">
                    <p className="text-sm font-medium text-blue-900 mb-2">To assign more fibers:</p>
                    <ol className="text-xs text-blue-700 space-y-1 list-decimal list-inside">
                      <li>Go to <strong>Fibers</strong> → Create/Edit a fiber</li>
                      <li>Add <code className="bg-blue-100 px-1 rounded">{site.id}</code> as an endpoint</li>
                      <li>Leave Port/Interface fields empty</li>
                      <li>Save and return here to assign</li>
                    </ol>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* View Mode Toggle */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle>Patch Matrix View</CardTitle>
              <div className="flex gap-2">
                <Button
                  variant={viewMode === 'list' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setViewMode('list')}
                >
                  <List className="h-4 w-4 mr-2" />
                  List View
                </Button>
                <Button
                  variant={viewMode === 'visual' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setViewMode('visual')}
                >
                  <Network className="h-4 w-4 mr-2" />
                  Visual Mode
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {viewMode === 'visual' ? (
              <div className="space-y-4">
                {/* Validation Panel */}
                {validationResult && (
                  <ValidationPanel
                    errors={validationResult.errors}
                    warnings={validationResult.warnings}
                    suggestions={validationResult.suggestions}
                  />
                )}
                
                {/* Interactive Visual Patch Matrix */}
                <InteractivePatchMatrix
                  patchPanel={{
                    type: (site.metadata.patch_panel.max_ports || 48) <= 24 ? '24-port' : '48-port',
                    portNames: generateSitePortNames(site.metadata.patch_panel),
                    ports: Object.fromEntries(
                      generateSitePortNames(site.metadata.patch_panel).map(portName => {
                        const assignment = site.patch_matrix?.connections?.find(
                          (c: any) => c.patch_panel_port === portName
                        );
                        return [portName, {
                          portName,
                          assignment,
                          deliveredFiber: deliveredPorts.get(portName),
                          status: assignment ? 'assigned' : deliveredPorts.has(portName) ? 'delivered' : 'available'
                        }];
                      })
                    )
                  }}
                  switchPorts={Object.fromEntries(
                    Object.entries(PORT_CAPABILITIES).map(([num, cap]) => [
                      num,
                      {
                        portNumber: cap.portNumber,
                        interface: cap.interface,
                        group: cap.group,
                        maxSpeed: cap.maxSpeed,
                        breakoutCapable: cap.breakoutCapable,
                        assignment: site.patch_matrix?.connections?.find(
                          (c: any) => c.switch_interface === cap.interface
                        ),
                        status: site.patch_matrix?.connections?.some(
                          (c: any) => c.switch_interface === cap.interface
                        ) ? 'assigned' : 'available'
                      }
                    ])
                  )}
                  dragState={dragState}
                  onPatchPanelDrop={handleVisualPatchPanelDrop}
                  onSwitchPortDrop={handleVisualSwitchPortDrop}
                  connections={site.patch_matrix?.connections || []}
                  allFibers={allSiteFibers}
                />
                
                {/* Instructions */}
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                  <h4 className="text-sm font-semibold text-blue-900 mb-2">
                    How to Use Visual Patch Matrix
                  </h4>
                  <ul className="text-xs text-blue-800 space-y-1">
                    <li>• Drag fibers from the table above onto patch panel ports</li>
                    <li>• Then drag from the patch panel port to a switch port</li>
                    <li>• Valid ports are highlighted during drag operations</li>
                    <li>• Hardware rules enforce optimal port allocation</li>
                  </ul>
                </div>
              </div>
            ) : (
              <div className="text-sm text-gray-600">
                Switch to Visual Mode to see the interactive patch matrix with drag-and-drop fiber assignment.
              </div>
            )}
          </CardContent>
        </Card>

        {/* Connector & Cable Information */}
        <Card>
          <CardHeader>
            <CardTitle>Connector & Cable Information</CardTitle>
            <p className="text-sm text-muted-foreground mt-2">
              Reference guide for supported transceivers and cable types
            </p>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Connector Types */}
              <div>
                <h4 className="font-medium mb-3 flex items-center">
                  <Cable className="h-4 w-4 mr-2 text-orange-500" />
                  Supported Connector Types
                </h4>
                <div className="space-y-2">
                  {CONNECTOR_TYPES.map(connector => (
                    <div key={connector.value} className="flex items-center space-x-2">
                      <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200 text-xs">
                        {connector.value}
                      </Badge>
                      <span className="text-sm text-muted-foreground">
                        {connector.value.includes('100G') ? '100 Gbps' : 
                         connector.value.includes('10G') ? '10 Gbps' : 
                         connector.value.includes('1G') ? '1 Gbps' : 
                         connector.value.includes('40G') ? '40 Gbps' : 'Variable'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Cable Types */}
              <div>
                <h4 className="font-medium mb-3 flex items-center">
                  <Settings className="h-4 w-4 mr-2 text-gray-500" />
                  Common Cable Types
                </h4>
                <div className="space-y-2">
                  <div className="flex items-center space-x-2">
                    <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200 text-xs">LC/LC</Badge>
                    <span className="text-sm text-muted-foreground">Lucent Connector - most common</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200 text-xs">LC/UPC</Badge>
                    <span className="text-sm text-muted-foreground">Ultra Physical Contact</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200 text-xs">LC/APC</Badge>
                    <span className="text-sm text-muted-foreground">Angled Physical Contact</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200 text-xs">MPO-12</Badge>
                    <span className="text-sm text-muted-foreground">Multi-fiber Push-On (12 strand)</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
              <h5 className="text-sm font-medium text-blue-900 mb-2">💡 Compatibility Notes</h5>
              <ul className="text-xs text-blue-700 space-y-1">
                <li>• QSFP connectors typically use LC/LC or MPO cables</li>
                <li>• QSA+SFP adapters allow 10G SFP+ modules in QSFP ports</li>
                <li>• Single-Mode Fiber (SMF) is used for long-distance connections</li>
                <li>• Connector type determines the transceiver, cable type determines the physical connector</li>
              </ul>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Disconnect Confirmation Modal */}
      <Dialog open={disconnectModal.isOpen} onOpenChange={(open) => {
        if (!open) {
          setDisconnectModal({
            isOpen: false,
            fiberId: '',
            fiberName: '',
            switchInterface: '',
            removeReference: false,
          });
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disconnect Fiber</DialogTitle>
            <DialogDescription>
              Choose how you want to disconnect <strong>{disconnectModal.fiberName}</strong> from patch matrix port connected to <strong>{disconnectModal.switchInterface}</strong>.
            </DialogDescription>
          </DialogHeader>
          
          <div className="py-4 space-y-4">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="remove-reference"
                checked={disconnectModal.removeReference}
                onCheckedChange={(checked) =>
                  setDisconnectModal(prev => ({ ...prev, removeReference: checked === true }))
                }
              />
              <label 
                htmlFor="remove-reference"
                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
              >
                Also remove fiber connection from {site.metadata.name}
              </label>
            </div>
            
            <div className="text-xs text-muted-foreground space-y-1">
              <p><strong>Unchecked:</strong> Fiber stays connected to site, just removes patch matrix assignment (can be reassigned later)</p>
              <p><strong>Checked:</strong> Completely disconnects fiber from site (removes from both patch matrix and site fiber list)</p>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDisconnectModal({
                isOpen: false,
                fiberId: '',
                fiberName: '',
                switchInterface: '',
                removeReference: false,
              })}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDisconnectConfirm}
            >
              {disconnectModal.removeReference ? 'Fully Disconnect' : 'Remove from Patch Matrix'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Connection Dialog */}
      <EditConnectionDialog
        isOpen={editDialog.isOpen}
        onClose={() => setEditDialog({ isOpen: false, connection: null })}
        connection={editDialog.connection}
        siteId={site.id}
        patchPanel={site.metadata.patch_panel}
        usedPatchPorts={site.patch_matrix?.connections?.map((conn: any) => conn.patch_panel_port).filter((p: string) => p !== editDialog.connection?.patch_panel_port) || []}
        interfaceGroups={interfaceGroups.map(group => ({ ...group, options: group.options.filter(o => !usedInterfaces.has(o.value) || o.value === editDialog.connection?.switch_interface) }))}
        converters={freeConverters(editDialog.connection?.via?.device_id)}
        onSave={handleEditConnectionSave}
      />
    </div>
  );
};

export default PatchMatrixContainer;
