import React, { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Switch } from '../ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { useSiteInventory, useWarehouseInventory } from '../../api/hooks'
import type { SiteDevice } from '../../types'

const KINDS = [
  { value: 'switch', label: 'Switch' },
  { value: 'converter', label: 'Media converter' },
  { value: 'server', label: 'Server' },
  { value: 'other', label: 'Other' },
] as const

interface DeviceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  /** The device to edit; absent to add one. */
  device?: SiteDevice
  /** Devices already at the site, so the inventory list leaves them out. */
  siteDeviceIds: string[]
  siteActive: boolean
  /** The site's connections, to show an in-band device's address (its DIA's). */
  connections?: { device_id?: string; connection_type?: string; status?: string; switch_interface: string; fiber_ref: string; ip_config?: { ip_address?: string; gateway?: string } }[]
  /** Saves the form's fields. Throws on failure; the dialog stays open. */
  onSave: (fields: Record<string, unknown>) => Promise<void>
}

/** Adds a device to a site (new, or an item from the site's or the warehouse's stock), or edits one. */
export const DeviceDialog: React.FC<DeviceDialogProps> = ({ open, onOpenChange, siteId, device, siteDeviceIds, siteActive, connections = [], onSave }) => {
  const editing = !!device
  const { data: siteInventory } = useSiteInventory(siteId)
  const { data: warehouseInventory } = useWarehouseInventory()
  const [source, setSource] = useState<'new' | 'stock'>('new')
  const [itemId, setItemId] = useState('')
  const [kind, setKind] = useState<string>('switch')
  const [form, setForm] = useState<Record<string, string>>({})
  const [unsupported, setUnsupported] = useState(false)
  const [installed, setInstalled] = useState(siteActive)
  // Management: in-band (a single IP, the DIA's) or out-of-band on the management interface.
  const [mgmt, setMgmt] = useState({ type: 'inband_single_ip', oob_interface: 'Management1', oob_ip: '', oob_gateway: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    setSource('new')
    setItemId('')
    setKind(device?.kind ?? 'switch')
    setInstalled(siteActive)
    setUnsupported(!!device?.unsupported_transceiver?.enabled)
    setForm({
      hostname: device?.hostname ?? '',
      model: device?.model ?? '',
      serial: device?.serial ?? '',
      os_version: device?.os_version ?? '',
      eos_image_url: device?.eos_image_url ?? '',
      rack_unit: device?.rack_unit ?? '',
      vendor_name: device?.unsupported_transceiver?.vendor_name ?? '',
      unlock_code: '',
      ports: '',
    })
    setMgmt({
      type: device?.management?.type ?? 'inband_single_ip',
      oob_interface: device?.management?.oob_interface || 'Management1',
      oob_ip: device?.management?.oob_ip ?? '',
      oob_gateway: device?.management?.oob_gateway ?? '',
    })
  }, [open, device, siteActive])

  // Switches and converters in stock here or in the warehouse that aren't at this site yet.
  const stock = useMemo(() => {
    const items = [...(siteInventory ?? []), ...(warehouseInventory ?? [])] as any[]
    // As the backend classes items: a converter by its model, not its rack-mount chassis; other devices (a server
    // taken off a site) too.
    const converter = (model: string) => /converter/i.test(model) && !/rack|mount|chassis/i.test(model)
    return items.filter(item => (item.type === 'switch' || converter(item.model ?? '') || (item.type === 'device' && !/rack|mount|chassis/i.test(item.model ?? '')))
      && item.status === 'available' && !siteDeviceIds.includes(item.id))
  }, [siteInventory, warehouseInventory, siteDeviceIds])

  const set = (field: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(prev => ({ ...prev, [field]: e.target.value }))
  const isSwitch = (editing ? device!.kind : kind) === 'switch'
  const listsPorts = !editing && source === 'new' && kind !== 'switch'
  // Every device but a converter is managed.
  const chosenItem = stock.find(i => i.id === itemId)
  const managed = editing ? device!.kind !== 'converter'
    : source === 'new' ? kind !== 'converter'
    : !!chosenItem && !(/converter/i.test(chosenItem.model ?? '') && chosenItem.type !== 'switch')
  const wasOob = device?.management?.type === 'oob_dedicated'
  const setM = (field: keyof typeof mgmt) => (e: React.ChangeEvent<HTMLInputElement>) => setMgmt(prev => ({ ...prev, [field]: e.target.value }))
  // An in-band device is reached on its DIA's address, which is set with the DIA.
  const inbandAddresses = editing ? connections.filter(c => c.device_id === device!.id && c.connection_type === 'dia' && c.status !== 'decommissioned' && c.ip_config?.ip_address) : []
  const managementFields = () => mgmt.type === 'oob_dedicated' ? mgmt : { type: mgmt.type }
  const managementChanged = () => {
    const before = device?.management
    if (!before) return mgmt.type === 'oob_dedicated'
    return mgmt.type !== before.type || (mgmt.type === 'oob_dedicated'
      && (mgmt.oob_interface !== (before.oob_interface || 'Management1') || mgmt.oob_ip !== (before.oob_ip ?? '') || mgmt.oob_gateway !== (before.oob_gateway ?? '')))
  }

  const save = async () => {
    setError(null)
    if (!form.hostname?.trim()) { setError('A device needs a name'); return }
    if (!editing && source === 'stock' && !itemId) { setError('Choose an item from the inventory'); return }
    const fields: Record<string, unknown> = { hostname: form.hostname, rack_unit: form.rack_unit }
    if (editing || source === 'new') Object.assign(fields, { model: form.model, serial: form.serial })
    if (!editing) {
      Object.assign(fields, source === 'stock' ? { inventory_item_id: itemId } : { kind })
      fields.status = installed ? 'installed' : 'planned'
      if (listsPorts) fields.ports = form.ports.split(',').map(p => p.trim()).filter(Boolean)
    }
    if (isSwitch) {
      Object.assign(fields, { os_version: form.os_version, eos_image_url: form.eos_image_url })
      if (editing) fields.unsupported_transceiver = { enabled: unsupported, vendor_name: form.vendor_name, unlock_code: form.unlock_code || undefined }
    }
    // Sent only when changed, so saving other details never touches the device's network settings.
    if (managed && managementChanged()) fields.management = managementFields()
    setSaving(true)
    try {
      await onSave(fields)
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The device could not be saved')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${device!.hostname}` : 'Add device'}</DialogTitle>
          <DialogDescription>
            {editing ? 'The device\'s details and how it is reached for management.' : 'A switch, media converter, server or other equipment at this site.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!editing && (
            <div className="space-y-2">
              <Label>Device</Label>
              <Select value={source} onValueChange={value => setSource(value as 'new' | 'stock')}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="new">A new device</SelectItem>
                  <SelectItem value="stock" disabled={stock.length === 0}>From the inventory{stock.length === 0 ? ' (none available)' : ''}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {!editing && source === 'stock' && (
            <div className="space-y-2">
              <Label>Item</Label>
              <Select value={itemId} onValueChange={id => {
                setItemId(id)
                const item = stock.find(i => i.id === id)
                if (item && !form.hostname) setForm(prev => ({ ...prev, hostname: item.device_specs?.hostname ?? '' }))
              }}>
                <SelectTrigger><SelectValue placeholder="Choose a switch or converter" /></SelectTrigger>
                <SelectContent>
                  {stock.map(item => (
                    <SelectItem key={item.id} value={item.id}>
                      {[item.manufacturer, item.model].filter(Boolean).join(' ')}{item.serial_number ? ` · S/N ${item.serial_number}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {!editing && source === 'new' && (
            <div className="space-y-2">
              <Label>Kind</Label>
              <Select value={kind} onValueChange={value => { setKind(value); setForm(prev => ({ ...prev, ports: value === 'converter' ? 'Fiber, Copper' : '' })) }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {KINDS.map(k => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="device-name">{isSwitch ? 'Hostname' : 'Name'}</Label>
            <Input id="device-name" value={form.hostname ?? ''} onChange={set('hostname')} placeholder={isSwitch ? 'ORG-DZD-SITE' : 'MC-1'} />
          </div>

          {(editing || source === 'new') && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="device-model">Model</Label>
                <Input id="device-model" value={form.model ?? ''} onChange={set('model')} placeholder={isSwitch ? 'Arista 7280CR3A-32S' : ''} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="device-serial">Serial number</Label>
                <Input id="device-serial" value={form.serial ?? ''} onChange={set('serial')} />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="device-ru">Rack unit</Label>
            <Input id="device-ru" value={form.rack_unit ?? ''} onChange={set('rack_unit')} placeholder="Blank if it isn't rack-mounted" />
          </div>

          {listsPorts && (
            <div className="space-y-2">
              <Label htmlFor="device-ports">Ports</Label>
              <Input id="device-ports" value={form.ports ?? ''} onChange={set('ports')} placeholder="Port names, separated by commas" />
              <p className="text-xs text-muted-foreground">
                {kind === 'converter' ? 'A converter has two: the side facing the panel first, then the side facing the switch.' : 'Connections can be patched to these ports.'}
              </p>
            </div>
          )}

          {isSwitch && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="device-os">OS version</Label>
                <Input id="device-os" value={form.os_version ?? ''} onChange={set('os_version')} placeholder="4.32.3M" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="device-image">EOS image URL</Label>
                <Input id="device-image" value={form.eos_image_url ?? ''} onChange={set('eos_image_url')} />
              </div>
            </div>
          )}

          {editing && isSwitch && (
            <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between">
                <Label htmlFor="device-unsupported">Unsupported transceivers</Label>
                <Switch id="device-unsupported" checked={unsupported} onCheckedChange={setUnsupported} />
              </div>
              {unsupported && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="device-vendor">Vendor name</Label>
                    <Input id="device-vendor" value={form.vendor_name ?? ''} onChange={set('vendor_name')} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="device-unlock">Unlock code</Label>
                    <Input id="device-unlock" type="password" value={form.unlock_code ?? ''} onChange={set('unlock_code')} placeholder="Unchanged if blank" />
                  </div>
                </div>
              )}
            </div>
          )}

          {managed && (
            <div className="space-y-3 border-t pt-4">
              <div className="space-y-2">
                <Label>Management</Label>
                <Select value={mgmt.type} onValueChange={type => setMgmt(prev => ({ ...prev, type }))}>
                  <SelectTrigger aria-label="Management"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inband_single_ip" disabled={wasOob}>In-band (single IP){wasOob ? ' (can\'t change back yet)' : ''}</SelectItem>
                    <SelectItem value="oob_dedicated">Out-of-band (dedicated management line)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {mgmt.type === 'oob_dedicated' ? (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="mgmt-interface">Management interface</Label>
                    <Input id="mgmt-interface" value={mgmt.oob_interface} onChange={setM('oob_interface')} placeholder="Management1" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="mgmt-ip">Management address</Label>
                      <Input id="mgmt-ip" value={mgmt.oob_ip} onChange={setM('oob_ip')} placeholder="192.0.2.10/30" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="mgmt-gateway">Management gateway</Label>
                      <Input id="mgmt-gateway" value={mgmt.oob_gateway} onChange={setM('oob_gateway')} placeholder="192.0.2.9" />
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-sm text-muted-foreground space-y-1">
                  {inbandAddresses.length > 0 ? inbandAddresses.map(c => (
                    <p key={c.fiber_ref + c.switch_interface}>
                      <span className="font-mono">{c.ip_config!.ip_address}</span> on {c.switch_interface}
                      {c.ip_config!.gateway ? <> via <span className="font-mono">{c.ip_config!.gateway}</span></> : null} ({c.fiber_ref})
                    </p>
                  )) : <p>No DIA address yet.</p>}
                  <p className="text-xs">Reached on its DIA's address, which is set on the DIA's fiber page.</p>
                </div>
              )}
            </div>
          )}

          {!editing && (
            <div className="flex items-center justify-between border-t pt-4">
              <div>
                <Label htmlFor="device-installed">Installed</Label>
                <p className="text-xs text-muted-foreground">Otherwise planned, to be installed later.</p>
              </div>
              <Switch id="device-installed" checked={installed} onCheckedChange={setInstalled} />
            </div>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {editing ? 'Save' : 'Add device'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
