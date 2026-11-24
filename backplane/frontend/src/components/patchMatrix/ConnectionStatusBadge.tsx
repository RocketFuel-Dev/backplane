import { useRef, useState } from 'react'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useConnectionStatuses, useUpdateConnectionStatus, useSiteInventory, useAssignInventory, useSite } from '@/api/hooks'
import { ChevronDown, CheckCircle, Clock, Loader2, XCircle } from 'lucide-react'
import { cn } from '@/utils/cn'
import { InventoryAssignmentDialog } from '../inventory/InventoryAssignmentDialog'

interface ConnectionStatusBadgeProps {
  siteId: string
  interfaceName: string
  /** The device the interface is on, when the site has several. */
  deviceId?: string
  /** Through a converter, the connection's segments (inventory is chosen per segment). */
  segments?: { patch_id: string; from: string; to: string; connector_type?: string; cable_type?: string }[]
  currentStatus?: string
  connectorType?: string
  cableType?: string
  className?: string
  showEdit?: boolean
}

export function ConnectionStatusBadge({
  siteId,
  interfaceName,
  deviceId,
  segments,
  currentStatus = 'planned',
  connectorType,
  cableType,
  className = '',
  showEdit = true,
}: ConnectionStatusBadgeProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [showInventoryDialog, setShowInventoryDialog] = useState(false)
  // Through a converter, inventory is assigned segment by segment, then the connection is installed.
  const [segmentIndex, setSegmentIndex] = useState(0)
  const advance = useRef(false)
  const segment = segments?.[segmentIndex]
  const lastSegment = !segments || segmentIndex >= segments.length - 1

  const { data: availableStatuses = [] } = useConnectionStatuses()
  const { data: inventory = [] } = useSiteInventory(siteId)
  const { data: site } = useSite(siteId)
  const updateStatus = useUpdateConnectionStatus()
  const assignInventory = useAssignInventory()

  // Filter inventory to only assignable types (transceiver, cable, adapter)
  const assignableInventory = inventory.filter((item): item is typeof item & { type: 'transceiver' | 'cable' | 'adapter' } => 
    item.type === 'transceiver' || item.type === 'cable' || item.type === 'adapter'
  )

  const handleStatusChange = async (newStatus: string) => {
    // If changing to installed, check if inventory is assigned
    if (newStatus === 'installed' && (!connectorType || !cableType)) {
      alert('Cannot mark as installed: missing connector or cable type information')
      setIsOpen(false)
      return
    }

    // A connection can be installed only once the switch is, which an Active site's is. Checked before the inventory
    // dialog opens, so no optics get assigned to a connection that then can't be installed.
    if (newStatus === 'installed' && site && site.metadata?.status !== 'active') {
      alert("The switch isn't installed at this site yet: set the site to Active (Edit Site) before installing a connection")
      setIsOpen(false)
      return
    }

    if (newStatus === 'installed') {
      // Check if inventory is already assigned
      // This would need to be passed from parent component or fetched
      // For now, we'll show the inventory assignment dialog
      setIsOpen(false)
      setShowInventoryDialog(true)
      return
    }

    try {
      const result = await updateStatus.mutateAsync({
        siteId,
        interfaceName,
        deviceId,
        status: newStatus,
      })
      setIsOpen(false)
      
      // Show feedback about inventory unassignment if it occurred
      if ((result as any)?.unassignmentPerformed) {
        console.log(`✅ Status changed to "${newStatus}" - Inventory automatically unassigned`)
      }
    } catch (error) {
      console.error('Failed to update connection status:', error)
      alert(`Failed to update status: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  const markInstalled = async () => {
    await updateStatus.mutateAsync({ siteId, interfaceName, deviceId, status: 'installed' })
    setShowInventoryDialog(false)
    setSegmentIndex(0)
  }

  const handleInventoryAssign = async (selection: { adapterItemId?: string; transceiverItemId?: string; cableItemId?: string; patchId?: string }) => {
    try {
      await assignInventory.mutateAsync({ siteId, connectionInterface: interfaceName, deviceId, ...selection, patchId: segment?.patch_id })
      // More segments to go: the dialog moves on to the next one instead of closing.
      if (!lastSegment) { advance.current = true; return }

      // After inventory is assigned, update the status to installed
      await updateStatus.mutateAsync({
        siteId,
        interfaceName,
        deviceId,
        status: 'installed',
      })
      setShowInventoryDialog(false)
    } catch (error) {
      console.error('Failed to assign inventory:', error)
      alert(`Failed to assign inventory: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  const getStatusConfig = (status: string | undefined) => {
    const statusStr = String(status || 'planned').toLowerCase()
    
    switch (statusStr) {
      case 'installed':
        return {
          label: 'Installed',
          variant: 'default' as const,
          className: 'bg-green-500 hover:bg-green-600',
          icon: CheckCircle,
        }
      case 'planned':
        return {
          label: 'Planned',
          variant: 'secondary' as const,
          className: 'bg-blue-500 hover:bg-blue-600 text-white',
          icon: Clock,
        }
      case 'in-progress':
        return {
          label: 'In Progress',
          variant: 'default' as const,
          className: 'bg-yellow-500 hover:bg-yellow-600',
          icon: Loader2,
        }
      case 'decommissioned':
        return {
          label: 'Decommissioned',
          variant: 'secondary' as const,
          className: 'bg-gray-500 hover:bg-gray-600 text-white',
          icon: XCircle,
        }
      default:
        return {
          label: status || 'Planned',
          variant: 'outline' as const,
          className: '',
          icon: Clock,
        }
    }
  }

  const statusConfig = getStatusConfig(currentStatus)
  const StatusIcon = statusConfig.icon

  if (!showEdit) {
    return (
      <Badge 
        variant={statusConfig.variant} 
        className={cn(statusConfig.className, className)}
      >
        <StatusIcon className="h-3 w-3 mr-1" />
        {statusConfig.label}
      </Badge>
    )
  }

  return (
    <>
    <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn('h-auto py-1 px-2', className)}
          disabled={updateStatus.isPending}
        >
          <Badge 
            variant={statusConfig.variant} 
            className={cn(statusConfig.className, 'pointer-events-none')}
          >
            <StatusIcon className="h-3 w-3 mr-1" />
            {statusConfig.label}
          </Badge>
          <ChevronDown className="h-3 w-3 ml-1 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {availableStatuses.map((statusItem: any) => {
          // Handle both string array and object array from API
          const statusValue = typeof statusItem === 'string' ? statusItem : statusItem.value
          const config = getStatusConfig(statusValue)
          const Icon = config.icon
          const isCurrent = statusValue.toLowerCase() === String(currentStatus || 'planned').toLowerCase()
          return (
            <DropdownMenuItem
              key={statusValue}
              onClick={() => handleStatusChange(statusValue)}
              disabled={isCurrent || updateStatus.isPending}
            >
              <Icon className="h-4 w-4 mr-2" />
              {config.label}
              {isCurrent && ' (current)'}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>

    {/* Inventory Assignment Dialog */}
    <InventoryAssignmentDialog
      key={segmentIndex}
      open={showInventoryDialog}
      onOpenChange={open => {
        if (!open && advance.current) { advance.current = false; setSegmentIndex(i => i + 1); return }
        setShowInventoryDialog(open)
        if (!open) setSegmentIndex(0)
      }}
      segmentLabel={segment ? `${segment.from} → ${segment.to}` : undefined}
      // The panel side of a converter path has its own cabling; with none recorded, any item fits.
      anyCompatible={!!segment && segmentIndex === 0 && !segment.connector_type && !segment.cable_type}
      assignLabel={segment && !lastSegment ? 'Assign & Next Segment' : undefined}
      onSkip={segment ? () => {
        if (!lastSegment) { setSegmentIndex(i => i + 1); return }
        markInstalled().catch(error => alert(`Failed to update status: ${error instanceof Error ? error.message : 'Unknown error'}`))
      } : undefined}
      interfaceName={interfaceName}
      connectorType={segment && segmentIndex === 0 && (segment.connector_type || segment.cable_type) ? segment.connector_type : connectorType}
      cableType={segment && segmentIndex === 0 && (segment.connector_type || segment.cable_type) ? segment.cable_type : cableType}
      inventory={assignableInventory}
      onAssign={handleInventoryAssign}
    />
    </>
  )
}

