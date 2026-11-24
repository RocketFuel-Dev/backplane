import { Routes, Route, Navigate } from 'react-router-dom'
import { AppLayout } from '@/components/layout/AppLayout'
import { Dashboard } from '@/pages/Dashboard'
import { SitesPage } from '@/pages/sites/SitesPage'
import { SiteDetailPage } from '@/pages/sites/SiteDetailPage'
import { SiteCreatePage } from '@/pages/sites/SiteCreatePage'
import { SiteEditPage } from '@/pages/sites/SiteEditPage'
import { FibersPage } from '@/pages/fibers/FibersPage'
import { FiberDetailPage } from '@/pages/fibers/FiberDetailPage'
import { FiberCreatePage } from '@/pages/fibers/FiberCreatePage'
import { FiberEditPage } from '@/pages/fibers/FiberEditPage'
import { NetworkTopologyPage } from '@/pages/NetworkTopologyPage'
import { ConnectionsPage } from '@/pages/ConnectionsPage'
import { WarehousePage } from '@/pages/WarehousePage'
import SettingsPage from '@/pages/SettingsPage'
import { Toaster } from '@/components/ui/toaster'

function App() {
  return (
    <AppLayout>
      <Routes>
        {/* Dashboard */}
        <Route path="/" element={<Dashboard />} />
        
        {/* Sites */}
        <Route path="/sites" element={<SitesPage />} />
        <Route path="/sites/create" element={<SiteCreatePage />} />
        <Route path="/sites/:id" element={<SiteDetailPage />} />
        <Route path="/sites/:id/edit" element={<SiteEditPage />} />

        {/* Warehouse */}
        <Route path="/warehouse" element={<WarehousePage />} />

        {/* Fibers */}
        <Route path="/fibers" element={<FibersPage />} />
        <Route path="/fibers/create" element={<FiberCreatePage />} />
        <Route path="/fibers/:id" element={<FiberDetailPage />} />
        <Route path="/fibers/:id/edit" element={<FiberEditPage />} />
        
        {/* Network Topology */}
        <Route path="/topology" element={<NetworkTopologyPage />} />
        
        {/* Connections */}
        <Route path="/connections" element={<ConnectionsPage />} />
        
        {/* Settings */}
        <Route path="/settings" element={<SettingsPage />} />
        
        {/* Catch all - redirect to dashboard */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {/* Where useToast's notifications appear. */}
      <Toaster />
    </AppLayout>
  )
}

export default App
