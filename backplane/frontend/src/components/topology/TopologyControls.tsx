import React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { 
  Filter, 
  LayoutGrid, 
  ZoomIn, 
  ZoomOut, 
  Maximize,
  Download,
  RefreshCw,
  GitBranch,
  Map,
  Layers
} from 'lucide-react'

import { CONNECTION_STATUSES, CONNECTION_TYPES, type FilterOption, type TopologyFilters } from './graph'

export interface TopologyControlsProps {
  filters: TopologyFilters
  onFiltersChange: (filters: TopologyFilters) => void
  layout: 'force' | 'hierarchical' | 'geographic'
  onLayoutChange: (layout: 'force' | 'hierarchical' | 'geographic') => void
  onZoomIn: () => void
  onZoomOut: () => void
  onFitView: () => void
  onExport: () => void
  onRefresh: () => void
  providerOptions: FilterOption[]
  locationOptions: FilterOption[]
  typeCounts: Record<string, number>
  statusCounts: Record<string, number>
  totalNodes: number
  totalEdges: number
  isLoading?: boolean
}

export function TopologyControls({
  filters,
  onFiltersChange,
  layout,
  onLayoutChange,
  onZoomIn,
  onZoomOut,
  onFitView,
  onExport,
  onRefresh,
  providerOptions,
  locationOptions,
  typeCounts,
  statusCounts,
  totalNodes,
  totalEdges,
  isLoading = false,
}: TopologyControlsProps) {
  const handleFilterChange = <K extends keyof TopologyFilters>(key: K, value: TopologyFilters[K]) => {
    onFiltersChange({ ...filters, [key]: value })
  }

  return (
    <div className="space-y-4">
      {/* Layout Controls */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center space-x-2">
            <LayoutGrid className="h-4 w-4" />
            <span>Layout & View</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Layout Selection */}
          <div className="space-y-2">
            <label className="text-xs font-medium">Layout Algorithm</label>
            <Select value={layout} onValueChange={onLayoutChange}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="force">Force Directed</SelectItem>
                <SelectItem value="hierarchical">Hierarchical</SelectItem>
                <SelectItem value="geographic">Geographic</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Zoom Controls */}
          <div className="flex space-x-1">
            <Button size="sm" variant="outline" onClick={onZoomIn} title="Zoom In">
              <ZoomIn className="h-3 w-3" />
            </Button>
            <Button size="sm" variant="outline" onClick={onZoomOut} title="Zoom Out">
              <ZoomOut className="h-3 w-3" />
            </Button>
            <Button size="sm" variant="outline" onClick={onFitView} title="Fit to View">
              <Maximize className="h-3 w-3" />
            </Button>
            <Button 
              size="sm" 
              variant="outline" 
              onClick={onRefresh} 
              title="Refresh"
              disabled={isLoading}
            >
              <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
            </Button>
            <Button size="sm" variant="outline" onClick={onExport} title="Export">
              <Download className="h-3 w-3" />
            </Button>
          </div>

          {/* Network Statistics */}
          <div className="pt-2 border-t space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Sites:</span>
              <span className="font-medium">{totalNodes}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Connections:</span>
              <span className="font-medium">{totalEdges}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Connection Type Filters */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center space-x-2">
            <GitBranch className="h-4 w-4" />
            <span>Connection Types</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {CONNECTION_TYPES.map(type => (
            <label key={type.value} className="flex items-center space-x-2 text-xs">
              <Checkbox
                checked={filters.types.includes(type.value)}
                onCheckedChange={(checked) => handleFilterChange('types', toggle(filters.types, type.value, checked === true))}
              />
              <Badge className={`${type.badge} text-xs`}>{type.label}</Badge>
              <span className="text-muted-foreground flex-1">{type.description}</span>
              <span className="text-muted-foreground tabular-nums">{typeCounts[type.value] ?? 0}</span>
            </label>
          ))}
        </CardContent>
      </Card>

      {/* Status Filters */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center space-x-2">
            <Filter className="h-4 w-4" />
            <span>Connection Status</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {CONNECTION_STATUSES.map(status => (
            <label key={status.value} className="flex items-center space-x-2 text-xs">
              <Checkbox
                checked={filters.statuses.includes(status.value)}
                onCheckedChange={(checked) => handleFilterChange('statuses', toggle(filters.statuses, status.value, checked === true))}
              />
              <div className={`w-2 h-2 rounded-full ${status.dot}`} />
              <span className="flex-1">{status.label}</span>
              <span className="text-muted-foreground tabular-nums">{statusCounts[status.value] ?? 0}</span>
            </label>
          ))}
        </CardContent>
      </Card>

      <OptionFilter
        title="Providers"
        icon={<Layers className="h-4 w-4" />}
        hint="All connections shown. Tick providers to show only theirs and the sites they reach."
        options={providerOptions}
        selected={filters.providers}
        onChange={providers => handleFilterChange('providers', providers)}
      />

      <OptionFilter
        title="Locations"
        icon={<Map className="h-4 w-4" />}
        hint="All sites shown. Tick locations to show only the sites there."
        options={locationOptions}
        selected={filters.locations}
        onChange={locations => handleFilterChange('locations', locations)}
      />
    </div>
  )
}


function toggle<T>(list: T[], value: T, on: boolean): T[] {
  return on ? (list.includes(value) ? list : [...list, value]) : list.filter(v => v !== value)
}

/** A list of checkboxes where none ticked means all; every option is listed, the list scrolls when long. */
function OptionFilter({ title, icon, hint, options, selected, onChange }: {
  title: string
  icon: React.ReactNode
  hint: string
  options: FilterOption[]
  selected: string[]
  onChange: (selected: string[]) => void
}) {
  if (options.length === 0) return null
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center space-x-2">
          {icon}
          <span className="flex-1">{title}</span>
          {selected.length > 0 && (
            <button type="button" className="text-xs font-normal text-primary hover:underline" onClick={() => onChange([])}>
              Clear ({selected.length})
            </button>
          )}
        </CardTitle>
        {selected.length === 0 && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardHeader>
      <CardContent className="space-y-2 max-h-64 overflow-y-auto">
        {options.map(option => (
          <label key={option.value} className="flex items-center space-x-2 text-xs">
            <Checkbox
              checked={selected.includes(option.value)}
              onCheckedChange={(checked) => onChange(toggle(selected, option.value, checked === true))}
            />
            <span className={`truncate flex-1 ${option.value === '' ? 'italic text-muted-foreground' : ''}`} title={option.label}>{option.label}</span>
            <span className="text-muted-foreground tabular-nums">{option.count}</span>
          </label>
        ))}
      </CardContent>
    </Card>
  )
}
