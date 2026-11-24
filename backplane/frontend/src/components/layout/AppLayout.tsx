import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { cn } from '@/utils/cn'
import {
  LayoutDashboard,
  Server,
  Cable,
  Network,
  Settings,
  Activity,
  Package,
} from 'lucide-react'
import { GlobalSearch } from '@/components/search/GlobalSearch'

interface AppLayoutProps {
  children: React.ReactNode
}

const navigationItems = [
  {
    title: 'Dashboard',
    href: '/',
    icon: LayoutDashboard,
  },
  {
    title: 'Sites',
    href: '/sites',
    icon: Server,
  },
  {
    title: 'Warehouse',
    href: '/warehouse',
    icon: Package,
  },
  {
    title: 'Fibers',
    href: '/fibers',
    icon: Cable,
  },
  {
    title: 'Network Topology',
    href: '/topology',
    icon: Network,
  },
  {
    title: 'Connections',
    href: '/connections',
    icon: Activity,
  },
  {
    title: 'Settings',
    href: '/settings',
    icon: Settings,
  },
]

export function AppLayout({ children }: AppLayoutProps) {
  const location = useLocation()

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="container flex h-14 items-center">
          <div className="mr-4 hidden md:flex">
            <Link to="/" className="mr-6 flex items-center space-x-2">
              <Network className="h-6 w-6" />
              <span className="hidden font-bold sm:inline-block">BackPlane</span>
            </Link>
          </div>
          <nav className="flex items-center space-x-6 text-sm font-medium">
            {navigationItems.slice(0, 5).map((item) => {
              const Icon = item.icon
              const isActive = location.pathname === item.href || 
                             (item.href !== '/' && location.pathname.startsWith(item.href))
              
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  className={cn(
                    "flex items-center space-x-2 transition-colors hover:text-foreground/80",
                    isActive ? "text-foreground" : "text-foreground/60"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span className="hidden sm:inline">{item.title}</span>
                </Link>
              )
            })}
          </nav>
          <div className="flex flex-1 items-center justify-between space-x-2 md:justify-end">
            <div className="w-full flex-1 md:w-auto md:flex-none max-w-sm">
              {(location.pathname === '/sites' || location.pathname === '/fibers') && (
                <GlobalSearch currentPage={location.pathname.substring(1) as 'sites' | 'fibers'} />
              )}
            </div>
            <nav className="flex items-center">
              <Link
                to="/settings"
                className={cn(
                  "flex items-center space-x-2 transition-colors hover:text-foreground/80",
                  location.pathname === '/settings' ? "text-foreground" : "text-foreground/60"
                )}
              >
                <Settings className="h-4 w-4" />
                <span className="hidden sm:inline">Settings</span>
              </Link>
            </nav>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="container mx-auto py-6">
        {children}
      </main>
    </div>
  )
}
