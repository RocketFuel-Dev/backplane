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

export interface TopologyFilters {
  showDia: boolean
  showWave: boolean
  showDzx: boolean
  showActive: boolean
  showPending: boolean
  showMaintenance: boolean
  showDecommissioned: boolean
  providers: string[]
  locations: string[]
}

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
  availableProviders: string[]
  availableLocations: string[]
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
  availableProviders,
  availableLocations,
  totalNodes,
  totalEdges,
  isLoading = false,
}: TopologyControlsProps) {
  const handleFilterChange = (key: keyof TopologyFilters, value: any) => {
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
        <CardContent className="space-y-3">
          <div className="space-y-2">
            <label className="flex items-center space-x-2 text-xs">
              <Checkbox
                checked={filters.showDia}
                onCheckedChange={(checked) => handleFilterChange('showDia', checked)}
              />
              <Badge className="bg-blue-100 text-blue-700 border-blue-200 text-xs">DIA</Badge>
              <span className="text-muted-foreground">Internet Access</span>
            </label>
            <label className="flex items-center space-x-2 text-xs">
              <Checkbox
                checked={filters.showWave}
                onCheckedChange={(checked) => handleFilterChange('showWave', checked)}
              />
              <Badge className="bg-green-100 text-green-700 border-green-200 text-xs">WAVE</Badge>
              <span className="text-muted-foreground">Point-to-Point</span>
            </label>
            <label className="flex items-center space-x-2 text-xs">
              <Checkbox
                checked={filters.showDzx}
                onCheckedChange={(checked) => handleFilterChange('showDzx', checked)}
              />
              <Badge className="bg-purple-100 text-purple-700 border-purple-200 text-xs">DZX</Badge>
              <span className="text-muted-foreground">Cross-Connect</span>
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Status Filters */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center space-x-2">
            <Filter className="h-4 w-4" />
            <span>Status Filters</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2">
            <label className="flex items-center space-x-2 text-xs">
              <Checkbox
                checked={filters.showActive}
                onCheckedChange={(checked) => handleFilterChange('showActive', checked)}
              />
              <div className="w-2 h-2 rounded-full bg-green-500" />
              <span>Active</span>
            </label>
            <label className="flex items-center space-x-2 text-xs">
              <Checkbox
                checked={filters.showPending}
                onCheckedChange={(checked) => handleFilterChange('showPending', checked)}
              />
              <div className="w-2 h-2 rounded-full bg-yellow-500" />
              <span>Pending</span>
            </label>
            <label className="flex items-center space-x-2 text-xs">
              <Checkbox
                checked={filters.showMaintenance}
                onCheckedChange={(checked) => handleFilterChange('showMaintenance', checked)}
              />
              <div className="w-2 h-2 rounded-full bg-orange-500" />
              <span>Maintenance</span>
            </label>
            <label className="flex items-center space-x-2 text-xs">
              <Checkbox
                checked={filters.showDecommissioned}
                onCheckedChange={(checked) => handleFilterChange('showDecommissioned', checked)}
              />
              <div className="w-2 h-2 rounded-full bg-gray-500" />
              <span>Decommissioned</span>
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Provider Filters */}
      {availableProviders.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center space-x-2">
              <Layers className="h-4 w-4" />
              <span>Providers</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {availableProviders.slice(0, 5).map(provider => (
              <label key={provider} className="flex items-center space-x-2 text-xs">
                <Checkbox
                  checked={filters.providers.includes(provider)}
                  onCheckedChange={(checked) => {
                    const newProviders = checked
                      ? [...filters.providers, provider]
                      : filters.providers.filter(p => p !== provider)
                    handleFilterChange('providers', newProviders)
                  }}
                />
                <span className="truncate">{provider}</span>
              </label>
            ))}
            {availableProviders.length > 5 && (
              <p className="text-xs text-muted-foreground">
                +{availableProviders.length - 5} more providers
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Location Filters */}
      {availableLocations.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center space-x-2">
              <Map className="h-4 w-4" />
              <span>Locations</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {availableLocations.slice(0, 5).map(location => (
              <label key={location} className="flex items-center space-x-2 text-xs">
                <Checkbox
                  checked={filters.locations.includes(location)}
                  onCheckedChange={(checked) => {
                    const newLocations = checked
                      ? [...filters.locations, location]
                      : filters.locations.filter(l => l !== location)
                    handleFilterChange('locations', newLocations)
                  }}
                />
                <span className="truncate">{location}</span>
              </label>
            ))}
            {availableLocations.length > 5 && (
              <p className="text-xs text-muted-foreground">
                +{availableLocations.length - 5} more locations
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
