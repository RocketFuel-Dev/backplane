import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { IPAddressPairInput } from './IPAddressPairInput'
import { AlertCircle, Save, Network, ExternalLink, CheckCircle2 } from 'lucide-react'
import { FiberDeploymentType } from '../../../../shared/types'
import { Link } from 'react-router-dom'

interface PatchMatrixConfig {
  localIp: string
  remoteIp: string
  circuitName: string
  localSiteId: string
  remoteSiteId: string
  localInterface: string
  remoteInterface: string
  localPort: string
  remotePort: string
  isAssigned: boolean
}

interface NetworkConfigFormProps {
  fiber: FiberDeploymentType
  initialConfig?: PatchMatrixConfig | null
  onSave: (config: PatchMatrixConfig) => Promise<void>
  onCancel?: () => void
}

export function NetworkConfigForm({ fiber, initialConfig, onSave, onCancel }: NetworkConfigFormProps) {
  const [subnetMask, setSubnetMask] = useState<number>(31)
  const [isSaving, setIsSaving] = useState(false)

  // Determine local and remote endpoints
  const localEndpoint = fiber.endpoints[0]
  const remoteEndpoint = fiber.endpoints[1]

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm({
    defaultValues: {
      local_ip: initialConfig?.localIp || '',
      remote_ip: initialConfig?.remoteIp || '',
      circuit_name: initialConfig?.circuitName || `${localEndpoint?.site_id}_${remoteEndpoint?.site_id}_${fiber.metadata.type.toUpperCase()}`,
    }
  })

  const localIP = watch('local_ip')
  const remoteIP = watch('remote_ip')

  const onSubmit = async (data: any) => {
    setIsSaving(true)
    
    try {
      const config: PatchMatrixConfig = {
        localIp: data.local_ip,
        remoteIp: data.remote_ip,
        circuitName: data.circuit_name,
        localSiteId: localEndpoint.site_id,
        remoteSiteId: remoteEndpoint?.site_id || '',
        localInterface: localEndpoint.interface || '',
        remoteInterface: remoteEndpoint?.interface || '',
        localPort: localEndpoint.port || '',
        remotePort: remoteEndpoint?.port || '',
        isAssigned: !!localEndpoint.port,
      }

      await onSave(config)
    } catch (error: any) {
      alert(`Error saving configuration: ${error.message}`)
    } finally {
      setIsSaving(false)
    }
  }

  const isFullyAssigned = localEndpoint?.port && remoteEndpoint?.port

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {/* Patch Matrix Assignment Status */}
      <Card className={isFullyAssigned ? 'border-green-200 bg-green-50/50' : 'border-orange-200 bg-orange-50/50'}>
        <CardHeader>
          <CardTitle className="text-sm flex items-center justify-between">
            <span className="flex items-center space-x-2">
              {isFullyAssigned ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                  <span className="text-green-800">Patch Matrix: Fully Assigned</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-4 w-4 text-orange-600" />
                  <span className="text-orange-800">Patch Matrix: Assignment Required</span>
                </>
              )}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Local Site */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-medium text-muted-foreground">Local Site</Label>
                <Link to={`/sites/${localEndpoint?.site_id}`} className="text-xs text-primary hover:underline flex items-center space-x-1">
                  <span>{localEndpoint?.site_id}</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
              {localEndpoint?.port ? (
                <div className="flex items-center space-x-2">
                  <Badge variant="outline" className="bg-green-100 text-green-800 border-green-300">
                    {localEndpoint.port} → {localEndpoint.interface}
                  </Badge>
                </div>
              ) : (
                <div className="text-xs text-orange-600">Not assigned to patch matrix</div>
              )}
            </div>

            {/* Remote Site */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-medium text-muted-foreground">Remote Site</Label>
                {remoteEndpoint && (
                  <Link to={`/sites/${remoteEndpoint.site_id}`} className="text-xs text-primary hover:underline flex items-center space-x-1">
                    <span>{remoteEndpoint.site_id}</span>
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
              </div>
              {remoteEndpoint?.port ? (
                <div className="flex items-center space-x-2">
                  <Badge variant="outline" className="bg-green-100 text-green-800 border-green-300">
                    {remoteEndpoint.port} → {remoteEndpoint.interface}
                  </Badge>
                </div>
              ) : (
                <div className="text-xs text-orange-600">
                  {remoteEndpoint ? 'Not assigned to patch matrix' : 'No remote endpoint configured'}
                </div>
              )}
            </div>
          </div>

          {!isFullyAssigned && (
            <div className="text-xs text-muted-foreground pt-2 border-t">
              <AlertCircle className="h-3 w-3 inline mr-1" />
              Assign this fiber to patch matrix ports at both sites before configuring network settings.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Point-to-Point IP Configuration */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Network className="h-5 w-5" />
            <span>Point-to-Point IP Configuration</span>
          </CardTitle>
          <CardDescription>
            Configure IP addresses for this {fiber.metadata.type.toUpperCase()} connection between {localEndpoint?.site_id} and {remoteEndpoint?.site_id}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Subnet Mask Selection */}
          <div className="space-y-2">
            <Label>Subnet Mask</Label>
            <Select value={subnetMask.toString()} onValueChange={(v) => setSubnetMask(parseInt(v))}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="31">/31 (2 IPs - Recommended)</SelectItem>
                <SelectItem value="30">/30 (4 IPs - Legacy)</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              /31 subnets are recommended for modern point-to-point links
            </p>
          </div>

          {/* IP Address Pair */}
          <IPAddressPairInput
            localIP={localIP}
            remoteIP={remoteIP}
            onLocalIPChange={(value) => setValue('local_ip', value)}
            onRemoteIPChange={(value) => setValue('remote_ip', value)}
            localLabel={`Local IP (${localEndpoint?.site_id})`}
            remoteLabel={`Remote IP (${remoteEndpoint?.site_id})`}
            subnetMask={subnetMask}
          />

          {/* Interfaces (read-only from patch matrix) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Local Interface</Label>
              <Input
                value={localEndpoint?.interface || 'Not assigned'}
                disabled
                className="bg-muted"
              />
              <p className="text-xs text-muted-foreground">
                From patch matrix assignment
              </p>
            </div>

            <div className="space-y-2">
              <Label>Remote Interface</Label>
              <Input
                value={remoteEndpoint?.interface || 'Not assigned'}
                disabled
                className="bg-muted"
              />
              <p className="text-xs text-muted-foreground">
                From patch matrix assignment
              </p>
            </div>
          </div>

          {/* Circuit Name */}
          <div className="space-y-2">
            <Label htmlFor="circuit_name">Circuit Name</Label>
            <Input
              id="circuit_name"
              {...register('circuit_name', { required: 'Circuit name is required' })}
              placeholder="ASH_NYC_WAVE"
            />
            {errors.circuit_name && (
              <p className="text-xs text-destructive">{errors.circuit_name.message}</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Coming Soon Features */}
      <Card className="bg-muted/50 border-dashed">
        <CardHeader>
          <CardTitle className="text-sm text-muted-foreground">Advanced Features (Coming Soon)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs text-muted-foreground">
          <div>• BGP Configuration (AS numbers, neighbor IPs, authentication)</div>
          <div>• Network Monitoring (ping targets, RTT thresholds, health checks)</div>
          <div>• QoS Settings (traffic shaping, priority queues)</div>
        </CardContent>
      </Card>

      {/* Action Buttons */}
      <div className="flex justify-end space-x-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={isSaving}>
          <Save className="h-4 w-4 mr-2" />
          {isSaving ? 'Saving...' : 'Save Configuration'}
        </Button>
      </div>
    </form>
  )
}

