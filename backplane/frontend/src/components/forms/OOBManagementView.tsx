import { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { 
  Network, 
  Server, 
  Shield, 
  CheckCircle2, 
  AlertCircle,
  Info,
  Cable,
  Edit
} from 'lucide-react'
import { OOBManagementConnection, OOBManagementSection } from './OOBManagementSection'
import { useUpdateOOBConfig } from '@/api/hooks'
import { useQueryClient } from '@tanstack/react-query'

interface OOBManagementViewProps {
  siteName: string
  siteId: string
  oobConnection: OOBManagementConnection | null
  managementConfig?: {
    type: string
    oob_ip?: string
    oob_gateway?: string
    oob_interface?: string
  }
  className?: string
}

export function OOBManagementView({
  siteId,
  oobConnection,
  managementConfig,
  className = ''
}: OOBManagementViewProps) {
  const [isEditing, setIsEditing] = useState(false)
  const queryClient = useQueryClient()
  const updateOOBConfig = useUpdateOOBConfig()
  
  const isOOBMode = managementConfig?.type === 'oob_dedicated'
  const hasOOBConnection = oobConnection !== null
  const isConfigured = isOOBMode && hasOOBConnection && oobConnection?.ipConfig?.ip_address

  const handleSave = async (config: any) => {
    try {
      await updateOOBConfig.mutateAsync({
        siteId,
        config,
      })
      queryClient.invalidateQueries({ queryKey: ['site', siteId] })
      setIsEditing(false)
    } catch (error) {
      console.error('Failed to save OOB configuration:', error)
      throw error
    }
  }

  if (!isOOBMode && !hasOOBConnection) {
    return (
      <Card className={className}>
        <CardHeader>
          <div className="flex items-center space-x-2">
            <Shield className="w-5 h-5 text-muted-foreground" />
            <CardTitle className="text-lg">Out-of-Band Management</CardTitle>
          </div>
          <CardDescription>
            This site uses in-band management. No dedicated OOB connection configured.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  // If in edit mode, show the editable section
  if (isEditing) {
    return (
      <div className={className}>
        <OOBManagementSection
          oobConnection={oobConnection}
          managementConfig={managementConfig}
          onSave={handleSave}
          isLoading={updateOOBConfig.isPending}
        />
        <Button
          variant="outline"
          onClick={() => setIsEditing(false)}
          className="mt-2"
        >
          Cancel
        </Button>
      </div>
    )
  }

  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Shield className="w-5 h-5 text-blue-600" />
            <div>
              <CardTitle className="text-lg">Out-of-Band Management</CardTitle>
              <CardDescription>
                Dedicated management interface configuration
              </CardDescription>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            {isConfigured ? (
              <Badge variant="secondary" className="bg-green-50 text-green-700 border-green-200">
                <CheckCircle2 className="w-3 h-3 mr-1" />
                Configured
              </Badge>
            ) : (
              <Badge variant="outline" className="text-amber-600 border-amber-200">
                <AlertCircle className="w-3 h-3 mr-1" />
                Pending Configuration
              </Badge>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsEditing(true)}
            >
              <Edit className="w-4 h-4 mr-2" />
              Edit IP Config
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Management VRF Information */}
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
          <div className="flex items-center space-x-2 mb-2">
            <Info className="w-4 h-4 text-blue-600" />
            <h4 className="font-medium text-blue-900">Management VRF Architecture</h4>
          </div>
          <p className="text-sm text-blue-800">
            This site uses a dedicated Management VRF (MGMT) for complete isolation between 
            management and production traffic. SSH, SNMP, and Syslog operate exclusively through 
            the OOB interface.
          </p>
        </div>

        {/* Physical Connection */}
        {oobConnection && (
          <div>
            <div className="flex items-center space-x-2 pb-2 border-b mb-4">
              <Cable className="w-4 h-4 text-blue-600" />
              <h4 className="font-medium">Physical Connection</h4>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <p className="text-sm font-medium text-muted-foreground">Patch Panel Port</p>
                <p className="text-sm font-mono">{oobConnection.patchPanelPort}</p>
              </div>
              
              <div>
                <p className="text-sm font-medium text-muted-foreground">Switch Interface</p>
                <p className="text-sm font-mono">{oobConnection.switchInterface}</p>
              </div>
              
              <div>
                <p className="text-sm font-medium text-muted-foreground">Connector Type</p>
                <p className="text-sm">{oobConnection.connectorType}</p>
              </div>
              
              <div>
                <p className="text-sm font-medium text-muted-foreground">Cable Type</p>
                <p className="text-sm">{oobConnection.cableType}</p>
              </div>
            </div>

            <div className="mt-3">
              <p className="text-sm text-muted-foreground">{oobConnection.description}</p>
            </div>
          </div>
        )}

        {/* IP Configuration */}
        {isConfigured && oobConnection?.ipConfig && (
          <div>
            <div className="flex items-center space-x-2 pb-2 border-b mb-4">
              <Network className="w-4 h-4 text-blue-600" />
              <h4 className="font-medium">Management VRF IP Configuration</h4>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <p className="text-sm font-medium text-muted-foreground">Management IP</p>
                <p className="text-sm font-mono">{oobConnection.ipConfig.ip_address}</p>
              </div>
              
              <div>
                <p className="text-sm font-medium text-muted-foreground">Gateway</p>
                <p className="text-sm font-mono">{oobConnection.ipConfig.gateway || 'Not configured'}</p>
              </div>
              
              <div>
                <p className="text-sm font-medium text-muted-foreground">Provider</p>
                <p className="text-sm">{oobConnection.ipConfig.provider || 'Not specified'}</p>
              </div>
              
              <div>
                <p className="text-sm font-medium text-muted-foreground">Circuit ID</p>
                <p className="text-sm font-mono">{oobConnection.ipConfig.circuit_id || 'Not specified'}</p>
              </div>
            </div>

            {/* Access Control */}
            {oobConnection.ipConfig.access_control !== undefined && (
              <div className="flex items-center space-x-2 mt-4">
                {oobConnection.ipConfig.access_control ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-green-600" />
                    <span className="text-sm">Access control enabled - ACL applied to Management interface</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 text-amber-600" />
                    <span className="text-sm">Access control disabled</span>
                  </>
                )}
              </div>
            )}

            {/* DNS Servers */}
            {oobConnection.ipConfig.dns_servers && oobConnection.ipConfig.dns_servers.length > 0 && (
              <div className="mt-4">
                <div className="flex items-center space-x-2 mb-2">
                  <Server className="w-4 h-4 text-blue-600" />
                  <p className="text-sm font-medium text-muted-foreground">DNS Servers (Management VRF)</p>
                </div>
                <div className="space-y-1">
                  {oobConnection.ipConfig.dns_servers.map((dns, dnsIndex) => (
                    <div key={dnsIndex} className="flex items-center justify-between text-sm">
                      <span className="font-mono">{dns.ip}</span>
                      <span className="text-muted-foreground">{dns.hostname}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Network Configuration Summary */}
        {managementConfig && (
          <div>
            <div className="flex items-center space-x-2 pb-2 border-b mb-4">
              <Shield className="w-4 h-4 text-blue-600" />
              <h4 className="font-medium">Management Configuration Summary</h4>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Management Type:</span>
                <Badge variant="outline">
                  {managementConfig.type === 'oob_dedicated' ? 'OOB Dedicated' : managementConfig.type}
                </Badge>
              </div>

              {managementConfig.oob_interface && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Interface:</span>
                  <span className="font-mono">{managementConfig.oob_interface}</span>
                </div>
              )}

              {managementConfig.oob_ip && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">VRF IP:</span>
                  <span className="font-mono">{managementConfig.oob_ip}</span>
                </div>
              )}

              {managementConfig.oob_gateway && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">VRF Gateway:</span>
                  <span className="font-mono">{managementConfig.oob_gateway}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Security Notice */}
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
          <div className="flex items-start space-x-2">
            <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5" />
            <div>
              <h4 className="font-medium text-amber-900 text-sm">Security Configuration</h4>
              <p className="text-xs text-amber-800 mt-1">
                The OOB management interface has ACLs applied to restrict access to whitelisted IPs only. 
                Management traffic is completely isolated in the MGMT VRF, separate from production traffic.
              </p>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

