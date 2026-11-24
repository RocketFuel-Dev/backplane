import React from 'react'
import { Handle, Position, NodeProps } from 'reactflow'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Server, AlertCircle, CheckCircle2, Clock } from 'lucide-react'
import { cn } from '@/utils/cn'

export interface SiteNodeData {
  id: string
  name: string
  location: string
  status: 'active' | 'pending' | 'maintenance' | 'decommissioned'
  deviceModel?: string
  connectionCount: number
}

const SiteNode: React.FC<NodeProps<SiteNodeData>> = ({ data, selected }) => {
  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'active': return CheckCircle2
      case 'pending': return Clock
      case 'maintenance': return AlertCircle
      case 'decommissioned': return AlertCircle
      default: return AlertCircle
    }
  }

  const getStatusBadgeColor = (status: string) => {
    switch (status) {
      case 'active': return 'bg-green-100 text-green-700 border-green-200'
      case 'pending': return 'bg-yellow-100 text-yellow-700 border-yellow-200'
      case 'maintenance': return 'bg-orange-100 text-orange-700 border-orange-200'
      case 'decommissioned': return 'bg-gray-100 text-gray-700 border-gray-200'
      default: return 'bg-gray-100 text-gray-700 border-gray-200'
    }
  }

  const StatusIcon = getStatusIcon(data.status)

  return (
    <>
      <Handle
        type="target"
        position={Position.Top}
        id="top"
        className="w-3 h-3 bg-primary border-2 border-white"
        style={{ top: -6 }}
      />
      <Handle
        type="target"
        position={Position.Left}
        id="left"
        className="w-3 h-3 bg-primary border-2 border-white"
        style={{ left: -6 }}
      />
      <Handle
        type="target"
        position={Position.Right}
        id="right"
        className="w-3 h-3 bg-primary border-2 border-white"
        style={{ right: -6 }}
      />
      <Handle
        type="target"
        position={Position.Bottom}
        id="bottom"
        className="w-3 h-3 bg-primary border-2 border-white"
        style={{ bottom: -6 }}
      />

      <Card 
        className={cn(
          "min-w-[200px] max-w-[240px] transition-all duration-200",
          "bg-gradient-to-br from-white to-blue-50/30 border-2 shadow-lg",
          selected && "ring-2 ring-primary ring-offset-2 shadow-2xl",
          "hover:shadow-2xl hover:scale-105 cursor-pointer hover:border-primary/50"
        )}
      >
        <CardContent className="p-3 space-y-2">
          {/* Header */}
          <div className="flex items-start justify-between">
            <div className="flex items-center space-x-2 min-w-0 flex-1">
              <Server className="h-4 w-4 text-primary flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold break-words leading-tight">{data.name}</h3>
                <p className="text-xs text-muted-foreground break-words leading-tight">{data.location}</p>
              </div>
            </div>
            <div className={cn(
              "w-3 h-3 rounded-full flex-shrink-0 ml-2",
              data.status === 'active' && 'bg-green-500',
              data.status === 'pending' && 'bg-yellow-500',
              data.status === 'maintenance' && 'bg-orange-500',
              data.status === 'decommissioned' && 'bg-gray-500'
            )} />
          </div>

          {/* Status Badge */}
          <div className="flex items-center justify-between">
            <Badge className={cn("text-xs", getStatusBadgeColor(data.status))}>
              <StatusIcon className="h-3 w-3 mr-1" />
              {data.status}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {data.connectionCount} connections
            </span>
          </div>

          {/* Device Info */}
          <div className="pt-1 border-t">
            <p className="text-xs text-muted-foreground break-words leading-tight">
              {data.deviceModel || 'Unknown Model'}
            </p>
          </div>
        </CardContent>
      </Card>

      <Handle
        type="source"
        position={Position.Top}
        id="top"
        className="w-3 h-3 bg-primary border-2 border-white"
        style={{ top: -6 }}
      />
      <Handle
        type="source"
        position={Position.Left}
        id="left"
        className="w-3 h-3 bg-primary border-2 border-white"
        style={{ left: -6 }}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="right"
        className="w-3 h-3 bg-primary border-2 border-white"
        style={{ right: -6 }}
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom"
        className="w-3 h-3 bg-primary border-2 border-white"
        style={{ bottom: -6 }}
      />
    </>
  )
}

export default SiteNode
