import { useMemo, useState, useEffect } from 'react'
import { Link, useSearchParams, useNavigate } from 'react-router-dom'
import { useFibers } from '@/api/hooks'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Pagination } from '@/components/ui/pagination'
import { Plus, Cable, Building, Zap, Network, Activity, LayoutGrid, List } from 'lucide-react'
import { cn } from '@/utils/cn'

export function FibersPage() {
  const [urlSearchParams] = useSearchParams()
  const navigate = useNavigate()
  
  // View mode state (stored in localStorage)
  const [viewMode, setViewMode] = useState<'card' | 'list'>(() => {
    const saved = localStorage.getItem('fibersViewMode')
    return (saved === 'list' || saved === 'card') ? saved : 'card'
  })

  // Save view mode preference
  useEffect(() => {
    localStorage.setItem('fibersViewMode', viewMode)
  }, [viewMode])
  
  // Get search parameters from URL
  const searchParams = useMemo(() => ({
    q: urlSearchParams.get('q') || '',
    status: urlSearchParams.get('status') || '',
    provider: urlSearchParams.get('provider') || '',
    type: urlSearchParams.get('type') || '',
    bandwidth: urlSearchParams.get('bandwidth') || '',
    page: parseInt(urlSearchParams.get('page') || '1'),
    pageSize: 20,
  }), [urlSearchParams])

  const { data, isLoading, error } = useFibers(searchParams)

  // Pagination handler
  const handlePageChange = (newPage: number) => {
    const params = new URLSearchParams(urlSearchParams)
    params.set('page', newPage.toString())
    navigate({ search: params.toString() })
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Fibers</h1>
            <p className="text-muted-foreground">Loading fiber deployments...</p>
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Fibers</h1>
            <p className="text-muted-foreground">Failed to load fibers</p>
          </div>
        </div>
        <Card className="border-destructive">
          <CardContent className="pt-6">
            <p className="text-sm text-destructive">{error.message}</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  const fibers = data?.items || []
  const total = data?.total || 0
  const stats = data?.stats || {
    total: 0,
    byStatus: { active: 0, pending: 0, maintenance: 0, decommissioned: 0 },
    byType: { dia: 0, wave: 0, dzx: 0 },
    uniqueProviders: 0,
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'bg-green-500'
      case 'pending': return 'bg-yellow-500'
      case 'maintenance': return 'bg-orange-500'
      case 'decommissioned': return 'bg-gray-500'
      default: return 'bg-gray-500'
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

  const totalPages = Math.ceil((data?.total || 0) / searchParams.pageSize)

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Fibers</h1>
          <p className="text-muted-foreground">
            Manage fiber deployments and circuit connections
          </p>
        </div>
        <div className="flex items-center space-x-2">
          {/* View mode toggle */}
          <div className="flex items-center border rounded-md">
            <Button
              variant={viewMode === 'card' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setViewMode('card')}
              className="rounded-r-none"
            >
              <LayoutGrid className="h-4 w-4" />
              <span className="ml-2 hidden sm:inline">Cards</span>
            </Button>
            <Button
              variant={viewMode === 'list' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setViewMode('list')}
              className="rounded-l-none"
            >
              <List className="h-4 w-4" />
              <span className="ml-2 hidden sm:inline">List</span>
            </Button>
          </div>
          <Button asChild>
            <Link to="/fibers/create">
              <Plus className="h-4 w-4 mr-2" />
              Create Fiber
            </Link>
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Fibers</CardTitle>
            <Cable className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active</CardTitle>
            <Activity className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              {stats.byStatus.active}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">DIA Circuits</CardTitle>
            <Zap className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">
              {stats.byType.dia}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">WAVE</CardTitle>
            <Network className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              {stats.byType.wave}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">DZX</CardTitle>
            <Network className="h-4 w-4 text-purple-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-600">
              {stats.byType.dzx}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Providers</CardTitle>
            <Building className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.uniqueProviders}</div>
          </CardContent>
        </Card>
      </div>


      {/* Fibers View - Card or List */}
      {viewMode === 'card' ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {fibers.map((fiber) => (
            <Card key={fiber.id} className="hover:shadow-md transition-shadow">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-2">
                    <Cable className="h-5 w-5 text-primary" />
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-lg truncate">{fiber.name}</CardTitle>
                      <div className="flex items-center space-x-2 mt-1">
                        <span className={cn("px-2 py-1 rounded text-xs font-medium", getTypeColor(fiber.type))}>
                          {fiber.type.toUpperCase()}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className={cn(
                    "w-3 h-3 rounded-full flex-shrink-0",
                    getStatusColor(fiber.status)
                  )} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center space-x-2 text-sm text-muted-foreground">
                  <Building className="h-4 w-4" />
                  <span className="truncate">{fiber.provider}</span>
                </div>
                
                <div className="space-y-1">
                  <p className="text-sm">
                    <span className="font-medium">Bandwidth:</span> {fiber.bandwidth}
                  </p>
                  <p className="text-sm">
                    <span className="font-medium">Endpoints:</span> {fiber.endpoints.length}
                  </p>
                  <p className="text-sm">
                    <span className="font-medium">Status:</span> 
                    <span className={cn(
                      "ml-1 capitalize",
                      fiber.status === 'active' && 'text-green-600',
                      fiber.status === 'pending' && 'text-yellow-600',
                      fiber.status === 'maintenance' && 'text-orange-600',
                      fiber.status === 'decommissioned' && 'text-gray-600'
                    )}>
                      {fiber.status}
                    </span>
                  </p>
                </div>

                {/* Endpoints preview */}
                <div className="text-sm">
                  <p className="font-medium mb-1">Connected Sites:</p>
                  <div className="space-y-1">
                    {fiber.endpoints.slice(0, 2).map((endpoint, index) => (
                      <div key={index} className="text-muted-foreground flex items-center space-x-1">
                        <Network className="h-3 w-3" />
                        <span className="truncate">{endpoint}</span>
                      </div>
                    ))}
                    {fiber.endpoints.length > 2 && (
                      <p className="text-muted-foreground text-xs">
                        +{fiber.endpoints.length - 2} more
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex space-x-2 pt-2">
                  <Button asChild size="sm" className="flex-1">
                    <Link to={`/fibers/${fiber.id}`}>View</Link>
                  </Button>
                  <Button asChild variant="outline" size="sm" className="flex-1">
                    <Link to={`/fibers/${fiber.id}/edit`}>Edit</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>Bandwidth</TableHead>
                <TableHead>Endpoints</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fibers.map((fiber) => (
                <TableRow key={fiber.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center space-x-2">
                      <Cable className="h-4 w-4 text-primary" />
                      <span>{fiber.name}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className={cn("px-2 py-1 rounded text-xs font-medium", getTypeColor(fiber.type))}>
                      {fiber.type.toUpperCase()}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center space-x-2">
                      <Building className="h-4 w-4 text-muted-foreground" />
                      <span>{fiber.provider}</span>
                    </div>
                  </TableCell>
                  <TableCell>{fiber.bandwidth}</TableCell>
                  <TableCell>
                    <div className="text-sm">
                      {fiber.endpoints.slice(0, 2).map((endpoint, index) => (
                        <div key={index} className="flex items-center space-x-1">
                          <Network className="h-3 w-3 text-muted-foreground" />
                          <span className="truncate">{endpoint}</span>
                        </div>
                      ))}
                      {fiber.endpoints.length > 2 && (
                        <span className="text-muted-foreground text-xs">
                          +{fiber.endpoints.length - 2} more
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center space-x-2">
                      <div className={cn("w-3 h-3 rounded-full", getStatusColor(fiber.status))} />
                      <span className={cn(
                        "capitalize text-sm",
                        fiber.status === 'active' && 'text-green-600',
                        fiber.status === 'pending' && 'text-yellow-600',
                        fiber.status === 'maintenance' && 'text-orange-600',
                        fiber.status === 'decommissioned' && 'text-gray-600'
                      )}>
                        {fiber.status}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end space-x-2">
                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/fibers/${fiber.id}`}>View</Link>
                      </Button>
                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/fibers/${fiber.id}/edit`}>Edit</Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Empty state */}
      {fibers.length === 0 && (
        <Card>
          <CardContent className="text-center py-8">
            <Cable className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <CardTitle className="mb-2">No fiber deployments found</CardTitle>
            <CardDescription className="mb-4">
              Get started by creating your first fiber deployment.
            </CardDescription>
            <Button asChild>
              <Link to="/fibers/create">
                <Plus className="h-4 w-4 mr-2" />
                Create Fiber
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Pagination */}
      {fibers.length > 0 && (
        <Pagination
          currentPage={searchParams.page}
          totalPages={totalPages}
          totalItems={total}
          pageSize={searchParams.pageSize}
          onPageChange={handlePageChange}
        />
      )}
    </div>
  )
}
