import React from 'react'
import { EdgeProps, getBezierPath, EdgeLabelRenderer, BaseEdge } from 'reactflow'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/utils/cn'

export interface FiberEdgeData {
  id: string
  name: string
  type: 'dia' | 'wave' | 'dzx' | 'management_oob'
  provider: string
  bandwidth: string
  status: 'active' | 'pending' | 'maintenance' | 'decommissioned'
}

const FiberEdge: React.FC<EdgeProps<FiberEdgeData>> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}) => {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  })

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'dia': return '#2563eb' // blue
      case 'wave': return '#16a34a' // green  
      case 'dzx': return '#9333ea' // purple
      default: return '#6b7280' // gray
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return '#16a34a' // green
      case 'pending': return '#d97706' // yellow/amber
      case 'maintenance': return '#ea580c' // orange
      case 'decommissioned': return '#6b7280' // gray
      default: return '#6b7280'
    }
  }

  const getTypeBadgeColor = (type: string) => {
    switch (type) {
      case 'dia': return 'bg-blue-100 text-blue-700 border-blue-200'
      case 'wave': return 'bg-green-100 text-green-700 border-green-200'
      case 'dzx': return 'bg-purple-100 text-purple-700 border-purple-200'
      default: return 'bg-gray-100 text-gray-700 border-gray-200'
    }
  }

  const getStatusDash = (status: string) => {
    switch (status) {
      case 'active': return 'none'
      case 'pending': return '8,4'
      case 'maintenance': return '4,4'
      case 'decommissioned': return '2,6'
      default: return 'none'
    }
  }

  const strokeColor = data?.status === 'active' ? getTypeColor(data.type || 'dia') : getStatusColor(data?.status || 'active')
  const strokeWidth = selected ? 4 : data?.status === 'active' ? 3 : 2

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth,
          strokeDasharray: getStatusDash(data?.status || 'active'),
          opacity: data?.status === 'decommissioned' ? 0.5 : 1,
        }}
      />
      
      {data && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
            }}
            className="nodrag nopan"
          >
            <div 
              className={cn(
                "bg-gray-50/100 rounded-lg shadow-sm border-gray-300/60 border p-2 space-y-1 min-w-[140px] cursor-pointer transition-all duration-200 opacity-90 scale-90",
                selected && "ring-2 ring-gray-400 ring-offset-1 opacity-100",
                "hover:shadow-md hover:opacity-100 hover:scale-95"
              )}
            >
              <div className="flex items-center justify-between">
                <Badge className={cn("text-xs", getTypeBadgeColor(data.type))}>
                  {data.type.toUpperCase()}
                </Badge>
                <div className={cn(
                  "w-2 h-2 rounded-full",
                  data.status === 'active' && 'bg-green-500',
                  data.status === 'pending' && 'bg-yellow-500',
                  data.status === 'maintenance' && 'bg-orange-500',
                  data.status === 'decommissioned' && 'bg-gray-500'
                )} />
              </div>
              
              <div className="text-xs">
                <p className="font-medium truncate" title={data.name}>
                  {data.name}
                </p>
                <p className="text-muted-foreground truncate" title={data.provider}>
                  {data.provider}
                </p>
                <p className="text-muted-foreground">
                  {data.bandwidth}
                </p>
              </div>
            </div>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export default FiberEdge
