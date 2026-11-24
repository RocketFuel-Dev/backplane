import React, { useState } from 'react'
import { Package, Plus } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Button } from '../components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs'
import { InventoryTable } from '../components/inventory/InventoryTable'
import { AddInventoryDialog } from '../components/inventory/AddInventoryDialog'
import { MoveInventoryDialog } from '../components/inventory/MoveInventoryDialog'
import { useWarehouseInventory, useUpdateInventoryStatus, useMoveInventory } from '../api/hooks'
import { useQueryClient } from '@tanstack/react-query'
import { useToast } from '../components/ui/use-toast'

export const WarehousePage: React.FC = () => {
  const [addInventoryOpen, setAddInventoryOpen] = useState(false)
  const [moving, setMoving] = useState<any | null>(null)
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { data: inventory, isLoading: inventoryLoading, error: inventoryError } = useWarehouseInventory()
  
  // Mutation for inventory status updates
  const updateInventoryStatusMutation = useUpdateInventoryStatus()
  const moveInventoryMutation = useMoveInventory()

  // Calculate warehouse metrics
  const metrics = React.useMemo(() => {
    if (!inventory) return { totalItems: 0 }

    const totalItems = inventory.length

    return { totalItems }
  }, [inventory])

  const handleAddInventory = async (item: any) => {
    try {
      const response = await fetch('/api/warehouse/inventory', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(item),
      })

      if (!response.ok) {
        throw new Error('Failed to add inventory item')
      }

      // Refresh inventory list
      queryClient.invalidateQueries({ queryKey: ['warehouse', 'inventory'] })
      
      return Promise.resolve()
    } catch (error) {
      console.error('Error adding inventory:', error)
      throw error
    }
  }

  const handleMoveInventory = async (to: string, quantity?: number) => {
    const item = moving
    try {
      await moveInventoryMutation.mutateAsync({ itemId: item.id, to, quantity });
      toast({ title: 'Moved', description: `${item.model} moved to ${to}` });
    } catch (error) {
      toast({ title: 'Error', description: error instanceof Error ? error.message : 'Failed to move', variant: 'destructive' });
      throw error
    }
  }

  const handleInventoryStatusChange = async (item: any, newStatus: 'damaged' | 'retired') => {
    try {
      await updateInventoryStatusMutation.mutateAsync({
        itemId: item.id,
        status: newStatus,
        // No siteId = warehouse inventory
      })
      
      toast({
        title: 'Status updated',
        description: `Item ${item.model} marked as ${newStatus}`,
      })
    } catch (error) {
      console.error('Error updating inventory status:', error)
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to update status',
        variant: 'destructive',
      })
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Warehouse</h1>
          <p className="text-muted-foreground">
            Manage central inventory
          </p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setAddInventoryOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Add Inventory
          </Button>
        </div>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-1 md:grid-cols-1 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Items</CardTitle>
            <Package className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.totalItems}</div>
            <p className="text-xs text-muted-foreground">
              In warehouse inventory
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Content Tabs */}
      <Tabs defaultValue="inventory" className="space-y-4">
        <TabsList>
          <TabsTrigger value="inventory">Inventory</TabsTrigger>
        </TabsList>

        <TabsContent value="inventory" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Warehouse Inventory</CardTitle>
            </CardHeader>
            <CardContent>
              <InventoryTable
                items={inventory || []}
                siteId={undefined} // No siteId = warehouse, no assign/unassign buttons
                loading={inventoryLoading}
                onStatusChange={handleInventoryStatusChange}
                onMove={setMoving}
              />
              {inventoryError && (
                <div className="mt-4 text-sm text-destructive">
                  Error loading inventory: {inventoryError.message}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>


      </Tabs>

      <MoveInventoryDialog item={moving} onOpenChange={open => { if (!open) setMoving(null) }} onMove={handleMoveInventory} />

      {/* Add Inventory Dialog */}
      <AddInventoryDialog
        open={addInventoryOpen}
        onOpenChange={setAddInventoryOpen}
        onAdd={handleAddInventory}
        isWarehouse={true}
      />
    </div>
  )
}
