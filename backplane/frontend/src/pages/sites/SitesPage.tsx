import { useMemo, useState, useEffect } from 'react'
import { Link, useSearchParams, useNavigate } from 'react-router-dom'
import { useSites } from '@/api/hooks'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Pagination } from '@/components/ui/pagination'
import { Plus, Server, MapPin, Activity, LayoutGrid, List } from 'lucide-react'
import { cn } from '@/utils/cn'

export function SitesPage() {
  const [urlSearchParams] = useSearchParams()
  const navigate = useNavigate()
  
  // View mode state (stored in localStorage)
  const [viewMode, setViewMode] = useState<'card' | 'list'>(() => {
    const saved = localStorage.getItem('sitesViewMode')
    return (saved === 'list' || saved === 'card') ? saved : 'card'
  })

  // Save view mode preference
  useEffect(() => {
    localStorage.setItem('sitesViewMode', viewMode)
  }, [viewMode])
  
  // Get search parameters from URL
  const searchParams = useMemo(() => ({
    q: urlSearchParams.get('q') || '',
    status: urlSearchParams.get('status') || '',
    location: urlSearchParams.get('location') || '',
    deviceModel: urlSearchParams.get('deviceModel') || '',
    template: urlSearchParams.get('template') || '',
    page: parseInt(urlSearchParams.get('page') || '1'),
    pageSize: 20,
  }), [urlSearchParams])

  const { data, isLoading, error } = useSites(searchParams)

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
            <h1 className="text-3xl font-bold tracking-tight">Sites</h1>
            <p className="text-muted-foreground">Loading site deployments...</p>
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
            <h1 className="text-3xl font-bold tracking-tight">Sites</h1>
            <p className="text-muted-foreground">Failed to load sites</p>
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

  const sites = data?.items || []
  const total = data?.total || 0
  const stats = data?.stats || {
    total: 0,
    byStatus: { active: 0, pending: 0, maintenance: 0, decommissioned: 0 },
    uniqueLocations: 0,
    totalConnections: 0,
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

  const totalPages = Math.ceil((data?.total || 0) / searchParams.pageSize)

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Sites</h1>
          <p className="text-muted-foreground">
            Manage site deployments and configurations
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
            <Link to="/sites/create">
              <Plus className="h-4 w-4 mr-2" />
              Create Site
            </Link>
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Sites</CardTitle>
            <Server className="h-4 w-4 text-muted-foreground" />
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
            <CardTitle className="text-sm font-medium">Pending</CardTitle>
            <Activity className="h-4 w-4 text-yellow-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-600">
              {stats.byStatus.pending}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Locations</CardTitle>
            <MapPin className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {stats.uniqueLocations}
            </div>
          </CardContent>
        </Card>
      </div>


      {/* Sites View - Card or List */}
      {viewMode === 'card' ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {sites.map((site) => (
            <Card key={site.id} className="hover:shadow-md transition-shadow">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-2">
                    <Server className="h-5 w-5 text-primary" />
                    <CardTitle className="text-lg">{site.name}</CardTitle>
                  </div>
                  <div className={cn(
                    "w-3 h-3 rounded-full",
                    getStatusColor(site.status)
                  )} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center space-x-2 text-sm text-muted-foreground">
                  <MapPin className="h-4 w-4" />
                  <span>{site.location}</span>
                </div>
                
                <div className="space-y-1">
                  <p className="text-sm">
                    <span className="font-medium">Device:</span> {site.deviceModel || 'Unknown'}
                  </p>
                  <p className="text-sm">
                    <span className="font-medium">Connections:</span> {site.connectionCount}
                  </p>
                  <p className="text-sm">
                    <span className="font-medium">Status:</span> 
                    <span className={cn(
                      "ml-1 capitalize",
                      site.status === 'active' && 'text-green-600',
                      site.status === 'pending' && 'text-yellow-600',
                      site.status === 'maintenance' && 'text-orange-600',
                      site.status === 'decommissioned' && 'text-gray-600'
                    )}>
                      {site.status}
                    </span>
                  </p>
                </div>

                <div className="flex space-x-2 pt-2">
                  <Button asChild size="sm" className="flex-1">
                    <Link to={`/sites/${site.id}`}>View</Link>
                  </Button>
                  <Button asChild variant="outline" size="sm" className="flex-1">
                    <Link to={`/sites/${site.id}/edit`}>Edit</Link>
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
                <TableHead>Location</TableHead>
                <TableHead>Device</TableHead>
                <TableHead>Connections</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sites.map((site) => (
                <TableRow key={site.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center space-x-2">
                      <Server className="h-4 w-4 text-primary" />
                      <span>{site.name}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center space-x-2">
                      <MapPin className="h-4 w-4 text-muted-foreground" />
                      <span>{site.location}</span>
                    </div>
                  </TableCell>
                  <TableCell>{site.deviceModel || 'Unknown'}</TableCell>
                  <TableCell>{site.connectionCount}</TableCell>
                  <TableCell>
                    <div className="flex items-center space-x-2">
                      <div className={cn("w-3 h-3 rounded-full", getStatusColor(site.status))} />
                      <span className={cn(
                        "capitalize text-sm",
                        site.status === 'active' && 'text-green-600',
                        site.status === 'pending' && 'text-yellow-600',
                        site.status === 'maintenance' && 'text-orange-600',
                        site.status === 'decommissioned' && 'text-gray-600'
                      )}>
                        {site.status}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end space-x-2">
                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/sites/${site.id}`}>View</Link>
                      </Button>
                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/sites/${site.id}/edit`}>Edit</Link>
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
      {sites.length === 0 && (
        <Card>
          <CardContent className="text-center py-8">
            <Server className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <CardTitle className="mb-2">No sites found</CardTitle>
            <CardDescription className="mb-4">
              Get started by creating your first site deployment.
            </CardDescription>
            <Button asChild>
              <Link to="/sites/create">
                <Plus className="h-4 w-4 mr-2" />
                Create Site
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Pagination */}
      {sites.length > 0 && (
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
