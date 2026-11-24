import React, { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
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
import { useSites } from '../../api/hooks'

const WAREHOUSE = 'WAREHOUSE'

interface MoveInventoryDialogProps {
  /** The item to move; the dialog is open while it is set. */
  item: any | null
  onOpenChange: (open: boolean) => void
  /** The site the item is at; absent for the warehouse. */
  fromSiteId?: string
  /** Moves the item to a site ID or WAREHOUSE. Throws on failure; the dialog stays open. */
  onMove: (to: string, quantity?: number) => Promise<void>
}

export const MoveInventoryDialog: React.FC<MoveInventoryDialogProps> = ({ item, onOpenChange, fromSiteId, onMove }) => {
  const { data: sitesData } = useSites({ pageSize: 1000 })
  const [to, setTo] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [loading, setLoading] = useState(false)
  const isCable = item?.type === 'cable'
  const available = Number(item?.available_quantity ?? 0)

  useEffect(() => {
    if (item) { setTo(fromSiteId ? WAREHOUSE : ''); setQuantity('1') }
  }, [item, fromSiteId])

  const destinations = [
    ...(fromSiteId ? [{ value: WAREHOUSE, label: 'Warehouse' }] : []),
    ...(sitesData?.items ?? [])
      .filter((site: any) => site.id !== fromSiteId)
      .map((site: any) => ({ value: site.id, label: `${site.name} (${site.id})` })),
  ]
  const count = Number(quantity)
  const validQuantity = !isCable || (Number.isInteger(count) && count >= 1 && count <= available)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await onMove(to, isCable ? count : undefined)
      onOpenChange(false)
    } catch {
      // The caller reports the error; keep the dialog open to try again.
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={item !== null} onOpenChange={open => { if (!loading) onOpenChange(open) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Move inventory</DialogTitle>
          <DialogDescription>
            {item?.model}{item?.part_number ? ` · P/N ${item.part_number}` : ''}{item?.serial_number ? ` (${item.serial_number})` : ''}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="move-to">Move to</Label>
            <Select value={to || undefined} onValueChange={setTo}>
              <SelectTrigger id="move-to">
                <SelectValue placeholder="Select a destination" />
              </SelectTrigger>
              <SelectContent>
                {destinations.map(d => (
                  <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isCable && (
            <div className="space-y-2">
              <Label htmlFor="move-quantity">Quantity ({available} available)</Label>
              <Input
                id="move-quantity"
                type="number"
                min={1}
                max={available}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={loading} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading || !to || !validQuantity}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Moving...
                </>
              ) : (
                'Move'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
