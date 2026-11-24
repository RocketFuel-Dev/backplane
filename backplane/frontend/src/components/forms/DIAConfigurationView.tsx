import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { 
  Network, 
  Server, 
  Globe, 
  CheckCircle2, 
  AlertCircle,
  Info
} from 'lucide-react'
import { DIAConnection } from './DIAConfigurationSection'

interface DIAConfigurationViewProps {
  siteName: string
  diaConnections: DIAConnection[]
  className?: string
}

export function DIAConfigurationView({
  diaConnections,
  className = ''
}: DIAConfigurationViewProps) {
  
  if (diaConnections.length === 0) {
    return (
      <Card className={className}>
        <CardHeader>
          <div className="flex items-center space-x-2">
            <Globe className="w-5 h-5 text-muted-foreground" />
            <CardTitle className="text-lg">DIA IP Configuration</CardTitle>
          </div>
          <CardDescription>
            No DIA connections configured for this site
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const configuredConnections = diaConnections.filter(conn => conn.ipConfig?.ip_address)
  const unconfiguredConnections = diaConnections.filter(conn => !conn.ipConfig?.ip_address)

  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Globe className="w-5 h-5 text-blue-600" />
            <div>
              <CardTitle className="text-lg">DIA IP Configuration</CardTitle>
              <CardDescription>
                Internet access configurations for {diaConnections.length} DIA connection{diaConnections.length !== 1 ? 's' : ''}
              </CardDescription>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            {configuredConnections.length > 0 && (
              <Badge variant="secondary">
                {configuredConnections.length} Configured
              </Badge>
            )}
            {unconfiguredConnections.length > 0 && (
              <Badge variant="outline">
                {unconfiguredConnections.length} Pending
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Configured DIA Connections */}
        {configuredConnections.map((connection, index) => (
          <div key={connection.id} className="space-y-4">
            {configuredConnections.length > 1 && (
              <div className="flex items-center space-x-2 pb-2 border-b">
                <Network className="w-4 h-4 text-blue-600" />
                <h4 className="font-medium">{connection.description}</h4>
                <Badge variant="outline" className="text-xs">
                  {connection.patchPanelPort} → {connection.switchInterface}
                </Badge>
              </div>
            )}

            {/* Primary IP Configuration */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <p className="text-sm font-medium text-muted-foreground">IP Address</p>
                <p className="text-sm font-mono">{connection.ipConfig?.ip_address || 'Not configured'}</p>
              </div>
              
              <div>
                <p className="text-sm font-medium text-muted-foreground">Gateway</p>
                <p className="text-sm font-mono">{connection.ipConfig?.gateway || 'Not configured'}</p>
              </div>
              
              <div>
                <p className="text-sm font-medium text-muted-foreground">Provider</p>
                <p className="text-sm">{connection.ipConfig?.provider || 'Not specified'}</p>
              </div>
              
              <div>
                <p className="text-sm font-medium text-muted-foreground">Circuit ID</p>
                <p className="text-sm font-mono">{connection.ipConfig?.circuit_id || 'Not specified'}</p>
              </div>
            </div>

            {/* Access Control */}
            {connection.ipConfig?.access_control !== undefined && (
              <div className="flex items-center space-x-2">
                {connection.ipConfig.access_control ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-green-600" />
                    <span className="text-sm">Access control enabled</span>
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
            {connection.ipConfig?.dns_servers && connection.ipConfig.dns_servers.length > 0 && (
              <div>
                <div className="flex items-center space-x-2 mb-2">
                  <Server className="w-4 h-4 text-blue-600" />
                  <p className="text-sm font-medium text-muted-foreground">DNS Servers</p>
                </div>
                <div className="space-y-1">
                  {connection.ipConfig.dns_servers.map((dns, dnsIndex) => (
                    <div key={dnsIndex} className="flex items-center justify-between text-sm">
                      <span className="font-mono">{dns.ip}</span>
                      <span className="text-muted-foreground">{dns.hostname}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Extra Prefixes */}
            {connection.ipConfig?.extra_prefixes && connection.ipConfig.extra_prefixes.length > 0 && (
              <div>
                <div className="flex items-center space-x-2 mb-2">
                  <Network className="w-4 h-4 text-blue-600" />
                  <p className="text-sm font-medium text-muted-foreground">Additional IP Blocks</p>
                </div>
                <div className="space-y-3">
                  {connection.ipConfig.extra_prefixes.map((prefix, prefixIndex) => (
                    <Card key={prefixIndex} className="p-3 border-l-4 border-l-blue-500">
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">Prefix</p>
                          <p className="text-sm font-mono">{prefix.prefix}</p>
                        </div>
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">Next Hop</p>
                          <p className="text-sm font-mono">{prefix.next_hop}</p>
                        </div>
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">VLAN</p>
                          <Badge variant="outline" className="text-xs">
                            VLAN {prefix.vlan}
                          </Badge>
                        </div>
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">Description</p>
                          <p className="text-sm">{prefix.description}</p>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {/* Add separator between multiple connections */}
            {index < configuredConnections.length - 1 && (
              <hr className="my-6" />
            )}
          </div>
        ))}

        {/* Unconfigured DIA Connections */}
        {unconfiguredConnections.length > 0 && (
          <div className="space-y-4">
            {configuredConnections.length > 0 && <hr className="my-6" />}
            
            <div className="flex items-center space-x-2">
              <Info className="w-4 h-4 text-amber-600" />
              <h4 className="font-medium text-muted-foreground">Unconfigured DIA Connections</h4>
            </div>
            
            <div className="grid grid-cols-1 gap-3">
              {unconfiguredConnections.map((connection) => (
                <Card key={connection.id} className="p-3 border-dashed">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium">{connection.description}</p>
                      <p className="text-xs text-muted-foreground">
                        {connection.patchPanelPort} → {connection.switchInterface}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-amber-600 border-amber-200">
                      IP Config Pending
                    </Badge>
                  </div>
                </Card>
              ))}
            </div>
            
            <p className="text-sm text-muted-foreground">
              These DIA connections need IP configuration. Use the edit mode to configure them.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
