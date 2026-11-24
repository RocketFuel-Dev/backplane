import React, { useState } from 'react'
import { Plus, Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { Textarea } from '../ui/textarea'
import { INVENTORY_ITEM_TYPES, CONNECTOR_TYPES, CABLE_TYPES, DEVICE_MODELS, TRANSCEIVER_MANUFACTURERS, CABLE_MANUFACTURERS, INVENTORY_STATUSES, ADAPTER_TYPES } from '../../../../shared/constants'

interface AddInventoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdd: (item: any) => Promise<void>
  isWarehouse?: boolean
}

export const AddInventoryDialog: React.FC<AddInventoryDialogProps> = ({
  open,
  onOpenChange,
  onAdd,
  isWarehouse = true
}) => {
  const [loading, setLoading] = useState(false)
  const [itemType, setItemType] = useState<'transceiver' | 'cable' | 'switch' | 'device' | 'adapter'>('transceiver')
  const [formData, setFormData] = useState<any>({
    model: '',
    manufacturer: '',
    part_number: '',
    serial_number: '',
    notes: '',
    status: 'available',
    // Type-specific fields
    quantity: 1,
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)

    try {
      const inventoryItem: any = {
        type: itemType,
        model: formData.model,
        manufacturer: formData.manufacturer || undefined,
        part_number: formData.part_number || undefined,
        notes: formData.notes || undefined,
        received_date: new Date().toISOString(),
        received_via_shipment_id: 'MANUAL_ADD',
      }

      // Type-specific handling
      if (itemType === 'transceiver') {
        inventoryItem.serial_number = formData.serial_number
        inventoryItem.status = formData.status || 'available'
      } else if (itemType === 'cable') {
        // Cables use bulk quantities
        inventoryItem.total_quantity = parseInt(formData.quantity) || 1
        inventoryItem.available_quantity = parseInt(formData.quantity) || 1
        inventoryItem.in_use_quantity = 0
      } else if (itemType === 'switch' || itemType === 'device') {
        // Switches/devices are individual items
        inventoryItem.serial_number = formData.serial_number
        inventoryItem.status = formData.status || 'available'
        inventoryItem.device_specs = {
          hostname: formData.hostname || undefined,
          os_version: formData.os_version || undefined,
          port_count: formData.port_count ? parseInt(formData.port_count) : undefined,
          rack_unit: formData.rack_unit || undefined,
        }
      } else if (itemType === 'adapter') {
        // Adapters are individual items
        inventoryItem.serial_number = formData.serial_number
        inventoryItem.status = formData.status || 'available'
        inventoryItem.adapter_specs = {
          adapter_type: formData.adapter_type || 'QSA',
          input_form_factor: formData.input_form_factor || 'QSFP-100G-LR4',
          output_form_factor: formData.output_form_factor || 'SFP-10G-LR',
        }
      }

      await onAdd(inventoryItem)

      // Reset form
      setFormData({
        model: '',
        manufacturer: '',
        part_number: '',
        serial_number: '',
        notes: '',
        status: 'available',
        quantity: 1,
        hostname: '',
        os_version: '',
        port_count: '',
        rack_unit: '',
      })
      onOpenChange(false)
    } catch (error) {
      console.error('Error adding inventory:', error)
      alert('Failed to add inventory item. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const updateFormData = (field: string, value: any) => {
    setFormData((prev: any) => ({ ...prev, [field]: value }))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plus className="h-5 w-5" />
            Add Inventory Item
          </DialogTitle>
          <DialogDescription>
            {isWarehouse ? 'Add a new item to warehouse inventory' : 'Add a new item to site inventory'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Item Type */}
          <div className="space-y-2">
            <Label htmlFor="item-type">Item Type *</Label>
            <Select value={itemType} onValueChange={(value: any) => setItemType(value)}>
              <SelectTrigger id="item-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INVENTORY_ITEM_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {type.charAt(0).toUpperCase() + type.slice(1)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Model/Part Number - Dynamic based on type */}
          <div className="space-y-2">
            <Label htmlFor="model">
              {itemType === 'switch' || itemType === 'device' ? 'Device Model' : 'Model'} *
            </Label>
            {itemType === 'transceiver' ? (
              <Select
                value={formData.model}
                onValueChange={(value) => updateFormData('model', value)}
              >
                <SelectTrigger id="model">
                  <SelectValue placeholder="Select transceiver model" />
                </SelectTrigger>
                <SelectContent>
                  {CONNECTOR_TYPES.map((connector) => (
                    <SelectItem key={connector.value} value={connector.value}>
                      {connector.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : itemType === 'cable' ? (
              <Select
                value={formData.model}
                onValueChange={(value) => updateFormData('model', value)}
              >
                <SelectTrigger id="model">
                  <SelectValue placeholder="Select cable type" />
                </SelectTrigger>
                <SelectContent>
                  {CABLE_TYPES.map((cable) => (
                    <SelectItem key={cable.value} value={cable.value}>
                      {cable.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Select
                value={formData.model}
                onValueChange={(value) => updateFormData('model', value)}
              >
                <SelectTrigger id="model">
                  <SelectValue placeholder="Select device model" />
                </SelectTrigger>
                <SelectContent>
                  {DEVICE_MODELS.map((model) => (
                    <SelectItem key={model} value={model}>
                      {model}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Manufacturer */}
          <div className="space-y-2">
            <Label htmlFor="manufacturer">Manufacturer</Label>
            {itemType === 'transceiver' || itemType === 'switch' || itemType === 'device' ? (
              <Select
                value={formData.manufacturer}
                onValueChange={(value) => updateFormData('manufacturer', value)}
              >
                <SelectTrigger id="manufacturer">
                  <SelectValue placeholder="Select manufacturer" />
                </SelectTrigger>
                <SelectContent>
                  {TRANSCEIVER_MANUFACTURERS.map((mfg) => (
                    <SelectItem key={mfg} value={mfg}>
                      {mfg}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Select
                value={formData.manufacturer}
                onValueChange={(value) => updateFormData('manufacturer', value)}
              >
                <SelectTrigger id="manufacturer">
                  <SelectValue placeholder="Select manufacturer" />
                </SelectTrigger>
                <SelectContent>
                  {CABLE_MANUFACTURERS.map((mfg) => (
                    <SelectItem key={mfg} value={mfg}>
                      {mfg}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Cable Quantity (bulk) */}
          {itemType === 'cable' && (
            <div className="space-y-2">
              <Label htmlFor="quantity">Quantity *</Label>
              <Input
                id="quantity"
                type="number"
                min="1"
                value={formData.quantity}
                onChange={(e) => updateFormData('quantity', e.target.value)}
                placeholder="Enter quantity"
                required
              />
            </div>
          )}

          {/* Serial Number (for individual items) */}
          {itemType !== 'cable' && (
            <div className="space-y-2">
              <Label htmlFor="serial-number">
                Serial Number {itemType === 'switch' || itemType === 'device' ? '*' : ''}
              </Label>
              <Input
                id="serial-number"
                value={formData.serial_number}
                onChange={(e) => updateFormData('serial_number', e.target.value)}
                placeholder="Enter serial number"
                required={itemType === 'switch' || itemType === 'device'}
              />
            </div>
          )}

          {/* Device-specific fields */}
          {(itemType === 'switch' || itemType === 'device') && (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="hostname">Hostname</Label>
                  <Input
                    id="hostname"
                    value={formData.hostname}
                    onChange={(e) => updateFormData('hostname', e.target.value)}
                    placeholder="e.g., abc-xy1-sw01"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="os-version">OS Version</Label>
                  <Input
                    id="os-version"
                    value={formData.os_version}
                    onChange={(e) => updateFormData('os_version', e.target.value)}
                    placeholder="e.g., EOS-4.32.1F"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="port-count">Port Count</Label>
                  <Input
                    id="port-count"
                    type="number"
                    min="1"
                    value={formData.port_count}
                    onChange={(e) => updateFormData('port_count', e.target.value)}
                    placeholder="32"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rack-unit">Rack Unit</Label>
                  <Input
                    id="rack-unit"
                    value={formData.rack_unit}
                    onChange={(e) => updateFormData('rack_unit', e.target.value)}
                    placeholder="e.g., U20"
                  />
                </div>
              </div>
            </>
          )}

          {/* Adapter-specific fields */}
          {itemType === 'adapter' && (
            <>
              <div className="space-y-2">
                <Label htmlFor="adapter-type">Adapter Type *</Label>
                <Select
                  value={formData.adapter_type || 'QSA'}
                  onValueChange={(value) => updateFormData('adapter_type', value)}
                >
                  <SelectTrigger id="adapter-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ADAPTER_TYPES.map((type) => (
                      <SelectItem key={type.value} value={type.value}>
                        {type.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="input-form-factor">Input Form Factor *</Label>
                  <Input
                    id="input-form-factor"
                    value={formData.input_form_factor || 'QSFP-100G-LR4'}
                    onChange={(e) => updateFormData('input_form_factor', e.target.value)}
                    placeholder="e.g., QSFP-100G-LR4, QSFP28-100G-LR"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="output-form-factor">Output Form Factor *</Label>
                  <Input
                    id="output-form-factor"
                    value={formData.output_form_factor || 'SFP'}
                    onChange={(e) => updateFormData('output_form_factor', e.target.value)}
                    placeholder="e.g., SFP, SFP28"
                    required
                  />
                </div>
              </div>
            </>
          )}

          {/* Part Number */}
          <div className="space-y-2">
            <Label htmlFor="part-number">Part Number</Label>
            <Input
              id="part-number"
              value={formData.part_number}
              onChange={(e) => updateFormData('part_number', e.target.value)}
              placeholder="Manufacturer part number"
            />
          </div>

          {/* Status (for individual items) */}
          {itemType !== 'cable' && (
            <div className="space-y-2">
              <Label htmlFor="status">Status</Label>
              <Select
                value={formData.status}
                onValueChange={(value) => updateFormData('status', value)}
              >
                <SelectTrigger id="status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INVENTORY_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {status.charAt(0).toUpperCase() + status.slice(1).replace('-', ' ')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Notes */}
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Textarea
              id="notes"
              value={formData.notes}
              onChange={(e) => updateFormData('notes', e.target.value)}
              placeholder="Optional notes about this item"
              rows={3}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading || !formData.model}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Adding...
                </>
              ) : (
                'Add Item'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

