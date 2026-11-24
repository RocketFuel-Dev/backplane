import React, { useState, useMemo } from 'react'
import { Package, Zap, Cable, AlertTriangle } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Card, CardContent } from '../ui/card'
import { RadioGroup, RadioGroupItem } from '../ui/radio-group'
import { Label } from '../ui/label'

interface InventoryItem {
  id: string
  type: 'transceiver' | 'cable' | 'adapter'
  model: string
  manufacturer?: string
  part_number?: string
  serial_number?: string
  status?: string
  available_quantity?: number
  in_use_quantity?: number
}

interface InventoryAssignmentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  interfaceName: string
  connectorType?: string
  cableType?: string
  inventory: InventoryItem[]
  onAssign: (selection: { adapterItemId?: string; transceiverItemId?: string; cableItemId?: string }) => Promise<void>
  /** Through a converter: the segment this is for ("Port 3 → MC-1 Fiber"), a way past it, and the assign button's words. */
  segmentLabel?: string
  onSkip?: () => void
  assignLabel?: string
  /** List every available transceiver and cable (the panel side of a converter, whose cabling isn't recorded). */
  anyCompatible?: boolean
}

/** What tells apart items of the same model: manufacturer, part number and serial number, where recorded. */
const itemDetails = (item: InventoryItem) =>
  [item.manufacturer, item.part_number && `P/N ${item.part_number}`, item.serial_number && `S/N ${item.serial_number}`].filter(Boolean).join(' · ')

export const InventoryAssignmentDialog: React.FC<InventoryAssignmentDialogProps> = ({
  open,
  onOpenChange,
  interfaceName,
  connectorType,
  cableType,
  inventory,
  onAssign,
  segmentLabel,
  onSkip,
  assignLabel,
  anyCompatible,
}) => {
  const [selectedTransceiver, setSelectedTransceiver] = useState<string>('')
  const [selectedAdapter, setSelectedAdapter] = useState<string>('')
  const [selectedCable, setSelectedCable] = useState<string>('')
  const [isAssigning, setIsAssigning] = useState(false)

  // Parse composite connector types (e.g., "QSA+SFP-10G-LR" -> {adapter: "QSA", transceiver: "SFP-10G-LR"})
  const parsedConnector = useMemo(() => {
    if (!connectorType) return null
    
    // Check if it's a composite (contains "+")
    if (connectorType.includes('+')) {
      const [adapterPart, transceiverPart] = connectorType.split('+')
      return {
        isComposite: true,
        adapter: adapterPart?.trim(),
        transceiver: transceiverPart?.trim(),
        original: connectorType
      }
    }
    
    return {
      isComposite: false,
      transceiver: connectorType,
      original: connectorType
    }
  }, [connectorType])

  // Filter compatible adapters (for composite connectors)
  const compatibleAdapters = useMemo(() => {
    if (!parsedConnector?.isComposite || !parsedConnector.adapter) return []
    
    // Find adapters that match the adapter part (e.g., "MAM1Q00A-QSA" matches "QSA")
    return inventory.filter(item =>
      item.type === 'adapter' &&
      item.model.includes(parsedConnector.adapter!) &&
      item.status === 'available'
    )
  }, [inventory, parsedConnector])

  // Filter compatible transceivers
  const compatibleTransceivers = useMemo(() => {
    if (!parsedConnector) return []
    
    const transceiverModel = parsedConnector.transceiver
    if (!transceiverModel) return []
    
    return inventory.filter(item =>
      item.type === 'transceiver' &&
      (anyCompatible || item.model === transceiverModel) &&
      item.status === 'available'
    )
  }, [inventory, parsedConnector, anyCompatible])

  const compatibleCables = useMemo(() => {
    if (!cableType) return []
    
    // Normalize cable types for compatibility checking
    const normalizeCableType = (cable: string) => {
      // LC/LC and LC/UPC are the same (LC/LC is alias for LC/UPC)
      if (cable.startsWith('LC/LC')) return 'LC/LC'
      if (cable.startsWith('LC/UPC')) return 'LC/LC'
      // Extract base type (e.g., "LC/LC 2m" -> "LC/LC")
      return cable.split(' ')[0]
    }
    
    const normalizedRequired = normalizeCableType(cableType)
    
    return inventory.filter(item => {
      if (item.type !== 'cable') return false
      if ((item.available_quantity || 0) <= 0) return false
      
      const normalizedModel = normalizeCableType(item.model)
      return anyCompatible || normalizedModel === normalizedRequired
    })
  }, [inventory, cableType, anyCompatible])

  const handleAssign = async () => {
    // Validate required selections based on connector type
    if (parsedConnector?.isComposite) {
      // For composite connectors, need both adapter and transceiver
      if (!selectedAdapter || !selectedTransceiver) {
        alert('Please select both adapter and transceiver for this composite connector')
        return
      }
    } else {
      // For simple connectors, need at least transceiver or cable
      if (!selectedTransceiver && !selectedCable) {
        alert('Please select at least one inventory item to assign')
        return
      }
    }

    setIsAssigning(true)
    try {
      await onAssign({
        adapterItemId: selectedAdapter || undefined,
        transceiverItemId: selectedTransceiver || undefined,
        cableItemId: selectedCable || undefined,
      })
      onOpenChange(false)
    } catch (error) {
      console.error('Failed to assign inventory:', error)
      alert(`Failed to assign inventory: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setIsAssigning(false)
    }
  }

  const resetSelection = () => {
    setSelectedTransceiver('')
    setSelectedAdapter('')
    setSelectedCable('')
  }

  return (
    <Dialog open={open} onOpenChange={(open) => {
      if (!open) resetSelection()
      onOpenChange(open)
    }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Package className="h-5 w-5" />
            Assign Inventory
          </DialogTitle>
          <DialogDescription>
            {segmentLabel
              ? <>Assign compatible inventory to the segment <strong>{segmentLabel}</strong></>
              : <>Assign compatible inventory to <strong>{interfaceName}</strong> before marking as installed</>}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {/* Connection Info */}
          <Card>
            <CardContent className="pt-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <Label className="text-muted-foreground">Interface</Label>
                  <div className="font-medium">{interfaceName}</div>
                </div>
                <div>
                  <Label className="text-muted-foreground">Requirements</Label>
                  <div className="space-y-1">
                    {parsedConnector?.isComposite ? (
                      <>
                        <div className="flex items-center gap-1">
                          <Package className="h-3 w-3" />
                          <span className="font-medium">Composite:</span>
                        </div>
                        <div className="flex items-center gap-1 ml-4">
                          <Zap className="h-3 w-3" />
                          <span>Adapter: {parsedConnector.adapter}</span>
                        </div>
                        <div className="flex items-center gap-1 ml-4">
                          <Zap className="h-3 w-3" />
                          <span>Transceiver: {parsedConnector.transceiver}</span>
                        </div>
                      </>
                    ) : connectorType ? (
                      <div className="flex items-center gap-1">
                        <Zap className="h-3 w-3" />
                        <span>{connectorType}</span>
                      </div>
                    ) : null}
                    {cableType && (
                      <div className="flex items-center gap-1">
                        <Cable className="h-3 w-3" />
                        <span>{cableType}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Adapter Selection (for composite connectors) */}
          {parsedConnector?.isComposite && (
            <div className="space-y-3">
              <Label className="text-base font-medium flex items-center gap-2">
                <Package className="h-4 w-4" />
                Select Adapter (Required)
              </Label>

              {compatibleAdapters.length === 0 ? (
                <Card className="border-destructive">
                  <CardContent className="pt-4">
                    <div className="flex items-center gap-2 text-destructive">
                      <AlertTriangle className="h-4 w-4" />
                      <span>No compatible adapters available for {parsedConnector.adapter}</span>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <RadioGroup value={selectedAdapter} onValueChange={setSelectedAdapter}>
                  <div className="space-y-2">
                    {compatibleAdapters.map((item) => (
                      <div key={item.id} className="flex items-center space-x-2">
                        <RadioGroupItem value={item.id} id={`adapter-${item.id}`} />
                        <Label
                          htmlFor={`adapter-${item.id}`}
                          className="flex-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Badge variant="default">
                                <Package className="h-3 w-3 mr-1" />
                                {item.model}
                              </Badge>
                              <span className="text-sm text-muted-foreground">
                                {itemDetails(item) || `ID: ${item.id}`}
                              </span>
                            </div>
                            <Badge variant="secondary">Available</Badge>
                          </div>
                        </Label>
                      </div>
                    ))}
                  </div>
                </RadioGroup>
              )}
            </div>
          )}

          {/* Transceiver Selection */}
          {parsedConnector && (
            <div className="space-y-3">
              <Label className="text-base font-medium flex items-center gap-2">
                <Zap className="h-4 w-4" />
                Select Transceiver{parsedConnector.isComposite && ' (Required)'}
              </Label>

              {compatibleTransceivers.length === 0 ? (
                <Card className="border-destructive">
                  <CardContent className="pt-4">
                    <div className="flex items-center gap-2 text-destructive">
                      <AlertTriangle className="h-4 w-4" />
                      <span>No compatible transceivers available for {parsedConnector.transceiver}</span>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <RadioGroup value={selectedTransceiver} onValueChange={setSelectedTransceiver}>
                  <div className="space-y-2">
                    {compatibleTransceivers.map((item) => (
                      <div key={item.id} className="flex items-center space-x-2">
                        <RadioGroupItem value={item.id} id={`transceiver-${item.id}`} />
                        <Label
                          htmlFor={`transceiver-${item.id}`}
                          className="flex-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Badge variant="default">
                                <Zap className="h-3 w-3 mr-1" />
                                {item.model}
                              </Badge>
                              <span className="text-sm text-muted-foreground">
                                {itemDetails(item) || `ID: ${item.id}`}
                              </span>
                            </div>
                            <Badge variant="secondary">Available</Badge>
                          </div>
                        </Label>
                      </div>
                    ))}
                  </div>
                </RadioGroup>
              )}
            </div>
          )}

          {/* Cable Selection */}
          {cableType && (
            <div className="space-y-3">
              <Label className="text-base font-medium flex items-center gap-2">
                <Cable className="h-4 w-4" />
                Select Cable Type
              </Label>

              {compatibleCables.length === 0 ? (
                <Card className="border-destructive">
                  <CardContent className="pt-4">
                    <div className="flex items-center gap-2 text-destructive">
                      <AlertTriangle className="h-4 w-4" />
                      <span>No compatible cables available for {cableType}</span>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <RadioGroup value={selectedCable} onValueChange={setSelectedCable}>
                  <div className="space-y-2">
                    {compatibleCables.map((item) => (
                      <div key={item.id} className="flex items-center space-x-2">
                        <RadioGroupItem value={item.id} id={`cable-${item.id}`} />
                        <Label
                          htmlFor={`cable-${item.id}`}
                          className="flex-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Badge variant="secondary">
                                <Cable className="h-3 w-3 mr-1" />
                                {item.model}
                              </Badge>
                              <span className="text-sm text-muted-foreground">
                                {[itemDetails(item), `Available: ${item.available_quantity}`].filter(Boolean).join(' · ')}
                              </span>
                            </div>
                            <Badge variant="secondary">Bulk</Badge>
                          </div>
                        </Label>
                      </div>
                    ))}
                  </div>
                </RadioGroup>
              )}
            </div>
          )}

          {/* Summary */}
          {(selectedAdapter || selectedTransceiver || selectedCable) && (
            <>
              <div className="border-t my-4" />
              <Card>
                <CardContent className="pt-4">
                  <h4 className="font-medium mb-2">Assignment Summary</h4>
                  <div className="space-y-1 text-sm">
                    {selectedAdapter && (
                      <div>✓ Adapter: {compatibleAdapters.find(a => a.id === selectedAdapter)?.model}</div>
                    )}
                    {selectedTransceiver && (
                      <div>✓ Transceiver: {compatibleTransceivers.find(t => t.id === selectedTransceiver)?.model}</div>
                    )}
                    {selectedCable && (
                      <div>✓ Cable: {(cable => cable && [cable.model, itemDetails(cable)].filter(Boolean).join(' · '))(compatibleCables.find(c => c.id === selectedCable))}</div>
                    )}
                  </div>
                  <div className="mt-3 text-sm text-muted-foreground">
                    This will mark the connection as installed after assignment.
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {onSkip && (
            <Button variant="ghost" onClick={onSkip} disabled={isAssigning}>
              Nothing for this segment
            </Button>
          )}
          <Button
            onClick={handleAssign}
            disabled={
              isAssigning || 
              (parsedConnector?.isComposite 
                ? (!selectedAdapter || !selectedTransceiver) 
                : (!selectedTransceiver && !selectedCable)
              )
            }
          >
            {isAssigning ? 'Assigning...' : assignLabel ?? 'Assign & Mark Installed'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
