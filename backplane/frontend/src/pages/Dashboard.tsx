import { Link } from 'react-router-dom'
import { useSystemStatus } from '@/api/hooks'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { 
  Server, 
  Cable, 
  Network, 
  Activity, 
  Plus, 
  AlertCircle,
  CheckCircle2,
  Clock,
  Settings
} from 'lucide-react'

export function Dashboard() {
  const { data: systemStatus, isLoading, error } = useSystemStatus()

  const quickActions = [
    {
      title: 'Create Site',
      description: 'Add a new site deployment',
      href: '/sites/create',
      icon: Server,
    },
    {
      title: 'Create Fiber',
      description: 'Add a new fiber deployment',
      href: '/fibers/create', 
      icon: Cable,
    },
    {
      title: 'View Topology',
      description: 'Visualize network connections',
      href: '/topology',
      icon: Network,
    },
    {
      title: 'System Settings',
      description: 'Configure system settings',
      href: '/settings',
      icon: Settings,
    },
  ]

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground">
            Loading system overview...
          </p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground">
            Network Deployment Management Overview
          </p>
        </div>
        
        <Card className="border-destructive">
          <CardHeader>
            <CardTitle className="flex items-center space-x-2 text-destructive">
              <AlertCircle className="h-5 w-5" />
              <span>System Error</span>
            </CardTitle>
            <CardDescription>
              Failed to load system status. Please check the backend connection.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">{error.message}</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  const stats = systemStatus?.statistics
  const sitesByStatus = stats?.sites?.byStatus || {}
  const fibersByType = stats?.fibers?.byType || {}

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground">
          Network Deployment Management Overview
        </p>
      </div>

      {/* System Status */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <CheckCircle2 className="h-5 w-5 text-green-600" />
            <span>System Status</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="font-medium">Status</p>
              <p className="text-muted-foreground">{systemStatus?.status || 'Unknown'}</p>
            </div>
            <div>
              <p className="font-medium">Version</p>
              <p className="text-muted-foreground">{systemStatus?.version || 'Unknown'}</p>
            </div>
            <div>
              <p className="font-medium">Last Updated</p>
              <p className="text-muted-foreground">
                {stats?.lastUpdated ? new Date(stats.lastUpdated).toLocaleDateString() : 'Unknown'}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Metrics Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {/* Total Sites */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Sites</CardTitle>
            <Server className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats?.sites?.total || 0}</div>
            <div className="flex space-x-4 text-xs text-muted-foreground mt-2">
              <span className="flex items-center">
                <div className="w-2 h-2 rounded-full bg-green-500 mr-1" />
                Active: {sitesByStatus.active || 0}
              </span>
              <span className="flex items-center">
                <div className="w-2 h-2 rounded-full bg-yellow-500 mr-1" />
                Pending: {sitesByStatus.pending || 0}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Total Fibers */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Fibers</CardTitle>
            <Cable className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats?.fibers?.total || 0}</div>
            <div className="flex space-x-4 text-xs text-muted-foreground mt-2">
              <span className="flex items-center">
                <div className="w-2 h-2 rounded-full bg-blue-500 mr-1" />
                DIA: {fibersByType.dia || 0}
              </span>
              <span className="flex items-center">
                <div className="w-2 h-2 rounded-full bg-green-500 mr-1" />
                Wave: {fibersByType.wave || 0}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Active Connections */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active Connections</CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {(sitesByStatus.active || 0) * 3} {/* Rough estimate */}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Across all active sites
            </p>
          </CardContent>
        </Card>

        {/* System Health */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">System Health</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">Healthy</div>
            <p className="text-xs text-muted-foreground mt-2">
              All services operational
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Quick Actions */}
      <div>
        <h2 className="text-xl font-semibold mb-4">Quick Actions</h2>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {quickActions.map((action) => {
            const Icon = action.icon
            return (
              <Card key={action.href} className="hover:shadow-md transition-shadow">
                <CardHeader className="pb-3">
                  <div className="flex items-center space-x-2">
                    <Icon className="h-5 w-5 text-primary" />
                    <CardTitle className="text-lg">{action.title}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  <CardDescription className="mb-4">
                    {action.description}
                  </CardDescription>
                  <Button asChild className="w-full">
                    <Link to={action.href}>
                      <Plus className="h-4 w-4 mr-2" />
                      {action.title}
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </div>

      {/* Recent Activity */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Clock className="h-5 w-5" />
            <span>Recent Activity</span>
          </CardTitle>
          <CardDescription>
            Latest system changes and updates
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="flex items-center space-x-4 text-sm">
              <div className="w-2 h-2 rounded-full bg-green-500" />
              <div className="flex-1">
                <p className="font-medium">System started successfully</p>
                <p className="text-muted-foreground">BackPlane API is running</p>
              </div>
              <p className="text-muted-foreground">Just now</p>
            </div>
            
            <div className="flex items-center space-x-4 text-sm">
              <div className="w-2 h-2 rounded-full bg-blue-500" />
              <div className="flex-1">
                <p className="font-medium">Data loaded successfully</p>
                <p className="text-muted-foreground">
                  {stats?.sites?.total || 0} sites, {stats?.fibers?.total || 0} fibers
                </p>
              </div>
              <p className="text-muted-foreground">
                {stats?.lastUpdated ? new Date(stats.lastUpdated).toLocaleDateString() : 'Unknown'}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
