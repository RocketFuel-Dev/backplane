import React from 'react'
import { Handle, Position, NodeProps } from 'reactflow'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { 
  Globe, 
  Building2, 
  Zap, 
  AlertCircle, 
  CheckCircle2, 
  Clock
} from 'lucide-react'
import { cn } from '@/utils/cn'

export interface ConnectionEndpointData {
  id: string
  type: 'dia' | 'dzx'
  name: string
  description: string
  provider: string
  bandwidth: string
  status: 'active' | 'pending' | 'maintenance' | 'decommissioned'
  connectedSiteId: string
  connectedSiteName: string
}

const ConnectionEndpointNode: React.FC<NodeProps<ConnectionEndpointData>> = ({ data, selected }) => {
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

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'dia': return Globe // Internet connection
      case 'dzx': return Building2 // Exchange building
      default: return Zap
    }
  }

  const getTypeBadgeColor = (type: string) => {
    switch (type) {
      case 'dia': return 'bg-blue-100 text-blue-700 border-blue-200'
      case 'dzx': return 'bg-purple-100 text-purple-700 border-purple-200'
      default: return 'bg-gray-100 text-gray-700 border-gray-200'
    }
  }

  const StatusIcon = getStatusIcon(data.status)
  const TypeIcon = getTypeIcon(data.type)

  return (
    <>
      {/* Connection handles for incoming connections */}
      <Handle
        type="target"
        position={Position.Top}
        id="top"
        className="w-2 h-2 bg-primary border border-white"
        style={{ top: -4 }}
      />
      <Handle
        type="target"
        position={Position.Left}
        id="left"
        className="w-2 h-2 bg-primary border border-white"
        style={{ left: -4 }}
      />
      <Handle
        type="target"
        position={Position.Right}
        id="right"
        className="w-2 h-2 bg-primary border border-white"
        style={{ right: -4 }}
      />
      <Handle
        type="target"
        position={Position.Bottom}
        id="bottom"
        className="w-2 h-2 bg-primary border border-white"
        style={{ bottom: -4 }}
      />

      <Card 
        className={cn(
          "min-w-[160px] max-w-[220px] transition-all duration-200",
          "bg-gray-50/100 border-gray-300/60 shadow-sm opacity-85",
          selected && "ring-2 ring-gray-400 ring-offset-1 opacity-100",
          "hover:shadow-md hover:scale-95 hover:opacity-100 cursor-pointer scale-90" // Smaller and muted
        )}
      >
        <CardContent className="p-2 space-y-1">
          {/* Header with icon and status */}
          <div className="flex items-start justify-between">
            <div className="flex items-center space-x-1 min-w-0 flex-1">
              <TypeIcon className={cn(
                "h-3 w-3 flex-shrink-0",
                data.type === 'dia' && 'text-blue-500',
                data.type === 'dzx' && 'text-purple-500'
              )} />
              <div className="min-w-0 flex-1">
                <Badge className={cn("text-xs h-4", getTypeBadgeColor(data.type))}>
                  {data.type.toUpperCase()}
                </Badge>
              </div>
            </div>
            <div className={cn(
              "w-2 h-2 rounded-full flex-shrink-0 ml-1",
              data.status === 'active' && 'bg-green-500',
              data.status === 'pending' && 'bg-yellow-500',
              data.status === 'maintenance' && 'bg-orange-500',
              data.status === 'decommissioned' && 'bg-gray-500'
            )} />
          </div>

          {/* Connection description */}
          <div className="text-xs">
            <p className="font-medium break-words leading-tight text-foreground" title={data.description}>
              {data.description}
            </p>
            <p className="text-muted-foreground break-words leading-tight" title={data.provider}>
              {data.provider}
            </p>
          </div>

          {/* Bandwidth and status */}
          <div className="flex items-center justify-between text-xs pt-1 border-t border-border/50">
            <span className="text-muted-foreground">
              {data.bandwidth}
            </span>
            <div className="flex items-center space-x-1">
              <StatusIcon className={cn("h-2 w-2", getStatusColor(data.status))} />
              <span className={cn("text-xs", getStatusColor(data.status))}>
                {data.status}
              </span>
            </div>
          </div>

          {/* Connected site reference */}
          <div className="text-xs pt-1 border-t border-border/50">
            <p className="text-muted-foreground break-words leading-tight" title={`Connected to ${data.connectedSiteName}`}>
              → {data.connectedSiteName}
            </p>
          </div>
        </CardContent>
      </Card>
    </>
  )
}

export default ConnectionEndpointNode
