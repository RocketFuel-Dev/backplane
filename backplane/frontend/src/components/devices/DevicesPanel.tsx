import React, { useState } from 'react'
import { Cpu, Pencil, Plus, Trash2, Wrench } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { useAddDevice, useInstallDevice, useRemoveDevice, useUpdateDevice } from '../../api/hooks'
import { useToast } from '../../hooks/use-toast'
import type { SiteDevice } from '../../types'
import { DeviceDialog } from './DeviceDialog'

const KIND_LABELS: Record<string, string> = { switch: 'Switch', converter: 'Media converter', server: 'Server', other: 'Other' }

/** How a device is managed, in a few words. */
export const managementSummary = (device: SiteDevice) => !device.management ? null
  : device.management.type === 'oob_dedicated'
    ? `Out-of-band on ${device.management.oob_interface || 'Management1'}${device.management.oob_ip ? `, ${device.management.oob_ip}` : ''}`
    : 'In-band (single IP)'

interface DevicesPanelProps {
  siteId: string
  devices: SiteDevice[]
  siteActive: boolean
  /** The site's connections, for an in-band device's address. */
  connections?: React.ComponentProps<typeof DeviceDialog>['connections']
}

/** The site's Devices tab: each device with its details, ports and management, and adding, editing and removing them. */
export const DevicesPanel: React.FC<DevicesPanelProps> = ({ siteId, devices, siteActive, connections }) => {
  const { toast } = useToast()
  const addDevice = useAddDevice()
  const updateDevice = useUpdateDevice()
  const installDevice = useInstallDevice()
  const removeDevice = useRemoveDevice()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<SiteDevice | null>(null)

  const act = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action()
      toast({ title: done })
    } catch (error) {
      toast({ title: 'Not done', description: error instanceof Error ? error.message : 'Unknown error', variant: 'destructive' })
    }
  }
  const remove = (device: SiteDevice) => {
    if (!window.confirm(`Remove ${device.hostname} from this site? It stays in the site's inventory and can be added again.`)) return
    void act(() => removeDevice.mutateAsync({ siteId, deviceId: device.id }), `${device.hostname} removed from the site`)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {devices.length === 0 ? 'No devices at this site yet.' : `${devices.length} device${devices.length === 1 ? '' : 's'} at this site.`}
        </p>
        <Button size="sm" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4 mr-1" /> Add device
        </Button>
      </div>

      {devices.map(device => (
        <Card key={device.id}>
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Cpu className="h-5 w-5" />
                <span className="font-mono">{device.hostname}</span>
                <Badge variant="secondary">{KIND_LABELS[device.kind] ?? device.kind}</Badge>
                <Badge variant={device.status === 'installed' ? 'default' : 'outline'}>{device.status === 'installed' ? 'Installed' : 'Planned'}</Badge>
              </CardTitle>
              <div className="flex flex-wrap gap-2 justify-end">
                {device.status === 'planned' && (
                  <Button size="sm" variant="outline" onClick={() => act(() => installDevice.mutateAsync({ siteId, deviceId: device.id }), `${device.hostname} installed`)}>
                    <Wrench className="h-4 w-4 mr-1" /> Install
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => setEditing(device)}>
                  <Pencil className="h-4 w-4 mr-1" /> Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => remove(device)} aria-label={`Remove ${device.hostname}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div><p className="font-medium">Model</p><p className="text-muted-foreground">{device.model || 'Not specified'}</p></div>
              <div><p className="font-medium">Serial number</p><p className="text-muted-foreground font-mono">{device.serial || 'Not specified'}</p></div>
              <div><p className="font-medium">Rack unit</p><p className="text-muted-foreground">{device.rack_unit ? `U${device.rack_unit}` : 'Not rack-mounted'}</p></div>
              {device.kind === 'switch' && <div><p className="font-medium">OS version</p><p className="text-muted-foreground">{device.os_version || 'Not specified'}</p></div>}
            </div>
            {device.ports && (
              <div className="text-sm">
                <p className="font-medium">Ports</p>
                <p className="text-muted-foreground">{device.ports.length ? device.ports.map(p => p.label).join(', ') : 'None described'}</p>
              </div>
            )}
            {device.management && (
              <div className="text-sm">
                <p className="font-medium">Management</p>
                <p className="text-muted-foreground">{managementSummary(device)}{device.management.oob_gateway ? ` via ${device.management.oob_gateway}` : ''}</p>
              </div>
            )}
            {device.eos_image_url && (
              <a href={device.eos_image_url} target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline">Download EOS image</a>
            )}
            {device.unsupported_transceiver?.enabled && (
              <p className="text-sm text-muted-foreground">Unsupported transceivers enabled for {device.unsupported_transceiver.vendor_name || 'a vendor'}.</p>
            )}
          </CardContent>
        </Card>
      ))}

      <DeviceDialog
        open={adding || !!editing}
        onOpenChange={open => { if (!open) { setAdding(false); setEditing(null) } }}
        siteId={siteId}
        device={editing ?? undefined}
        siteDeviceIds={devices.map(d => d.id)}
        siteActive={siteActive}
        connections={connections}
        onSave={async fields => {
          if (editing) await updateDevice.mutateAsync({ siteId, deviceId: editing.id, device: fields })
          else await addDevice.mutateAsync({ siteId, device: fields })
          toast({ title: editing ? 'Device saved' : 'Device added' })
        }}
      />
    </div>
  )
}
