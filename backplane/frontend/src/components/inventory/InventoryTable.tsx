import { InventoryItemType } from '../../../../shared/types';
import { INVENTORY_STATUS_CONFIG } from '../../../../shared/constants';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  Package,
  Cable,
  Zap,
  AlertTriangle,
  CheckCircle,
  Clock,
  Archive,
  Edit,
  Trash2,
  ChevronDown,
  ArrowRightLeft
} from 'lucide-react';
import { cn } from '../../utils/cn';

interface InventoryTableProps {
  items: InventoryItemType[];
  siteId?: string;
  onEdit?: (item: InventoryItemType) => void;
  onDelete?: (item: InventoryItemType) => void;
  onAssign?: (item: InventoryItemType) => void;
  onUnassign?: (item: InventoryItemType) => void;
  onStatusChange?: (item: InventoryItemType, newStatus: 'damaged' | 'retired') => void;
  /** Move to the warehouse or another site. */
  onMove?: (item: InventoryItemType) => void;
  loading?: boolean;
}

export function InventoryTable({
  items,
  siteId,
  onEdit,
  onDelete,
  onAssign,
  onUnassign,
  onStatusChange,
  onMove,
  loading = false
}: InventoryTableProps) {
  const getItemIcon = (type: 'transceiver' | 'cable' | 'switch' | 'device' | 'adapter') => {
    switch (type) {
      case 'transceiver':
        return <Zap className="h-4 w-4" />;
      case 'cable':
        return <Cable className="h-4 w-4" />;
      case 'switch':
      case 'device':
        return <Package className="h-4 w-4" />;
      case 'adapter':
        return <Zap className="h-4 w-4 opacity-70" />;
      default:
        return <Package className="h-4 w-4" />;
    }
  };

  const getStatusBadge = (status: string) => {
    const config = INVENTORY_STATUS_CONFIG[status as keyof typeof INVENTORY_STATUS_CONFIG];
    if (!config) return <Badge variant="outline">{status}</Badge>;

    return (
      <Badge
        variant="outline"
        className={cn(
          "flex items-center gap-1",
          status === 'available' && "bg-green-50 text-green-700 border-green-200",
          status === 'in-use' && "bg-blue-50 text-blue-700 border-blue-200",
          status === 'reserved' && "bg-orange-50 text-orange-700 border-orange-200",
          status === 'damaged' && "bg-red-50 text-red-700 border-red-200",
          status === 'retired' && "bg-gray-50 text-gray-700 border-gray-200"
        )}
      >
        {config.icon === 'check-circle' && <CheckCircle className="h-3 w-3" />}
        {config.icon === 'tool' && <Package className="h-3 w-3" />}
        {config.icon === 'clock' && <Clock className="h-3 w-3" />}
        {config.icon === 'alert-triangle' && <AlertTriangle className="h-3 w-3" />}
        {config.icon === 'archive' && <Archive className="h-3 w-3" />}
        {config.label}
      </Badge>
    );
  };

  const formatSpecs = (item: InventoryItemType) => {
    if (item.type === 'transceiver' && item.transceiver_specs) {
      return `${item.transceiver_specs.form_factor} ${item.transceiver_specs.speed} ${item.transceiver_specs.reach}`;
    }
    if (item.type === 'cable' && item.cable_specs) {
      return `${item.cable_specs.connector_type} ${item.cable_specs.cable_type}${item.cable_specs.length ? ` ${item.cable_specs.length}` : ''}`;
    }
    if (item.type === 'adapter' && item.adapter_specs) {
      return `${item.adapter_specs.adapter_type} (${item.adapter_specs.input_form_factor} → ${item.adapter_specs.output_form_factor})`;
    }
    return item.model;
  };

  // Ensure items is always an array
  const safeItems = Array.isArray(items) ? items : [];

  if (loading) {
    return (
      <Card>
        <CardContent className="pt-6">
          <div className="text-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-2"></div>
            <span className="text-muted-foreground">Loading inventory...</span>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (safeItems.length === 0) {
    return (
      <Card>
        <CardContent className="pt-6">
          <div className="text-center py-8 text-muted-foreground">
            <Package className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>No inventory items found.</p>
            <p className="text-sm mt-2">
              {siteId ? 'Inventory items will appear here when they are added or moved to this site.' : 'No items in warehouse inventory.'}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Package className="h-5 w-5" />
          Inventory Items ({safeItems.length})
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>Model/Specs</TableHead>
              <TableHead>Manufacturer</TableHead>
              <TableHead>Part Number</TableHead>
              <TableHead>Serial Number</TableHead>
              <TableHead>Status</TableHead>
              {siteId && <TableHead>Assigned To</TableHead>}
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {safeItems.map((item) => (
              <TableRow key={item.id}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    {getItemIcon(item.type)}
                    <span className="capitalize">{item.type}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div>
                    <div className="font-medium">{item.model}</div>
                    <div className="text-sm text-muted-foreground">
                      {formatSpecs(item)}
                    </div>
                  </div>
                </TableCell>
                <TableCell>{item.manufacturer || '-'}</TableCell>
                <TableCell className="font-mono text-sm">{item.part_number || '-'}</TableCell>
                <TableCell className="font-mono text-sm">
                  {item.serial_number || '-'}
                </TableCell>
                <TableCell>
                  {item.type === 'cable' && typeof item.available_quantity === 'number' ? (
                    <Badge variant="outline" className="flex items-center gap-1 bg-blue-50 text-blue-700 border-blue-200">
                      {item.available_quantity} / {item.total_quantity} available
                    </Badge>
                  ) : onStatusChange && item.status !== 'in-use' && item.status !== 'reserved' ? (
                    // Show dropdown for items that can be marked damaged/retired
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-auto py-1 px-2"
                        >
                          {getStatusBadge(item.status || 'available')}
                          <ChevronDown className="h-3 w-3 ml-1 opacity-50" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => onStatusChange(item, 'damaged')}
                          disabled={item.status === 'damaged'}
                        >
                          <AlertTriangle className="h-4 w-4 mr-2 text-red-600" />
                          <span>Mark as Damaged</span>
                          {item.status === 'damaged' && ' (current)'}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => onStatusChange(item, 'retired')}
                          disabled={item.status === 'retired'}
                        >
                          <Archive className="h-4 w-4 mr-2 text-gray-600" />
                          <span>Mark as Retired</span>
                          {item.status === 'retired' && ' (current)'}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    // Show static badge for in-use, reserved items, or when no onChange handler
                    getStatusBadge(item.status || 'available')
                  )}
                </TableCell>
                {siteId && (
                  <TableCell>
                    {item.assigned_to ? (
                      <div className="text-sm">
                        <div className="font-mono">{item.assigned_to.connection_interface}</div>
                        <div className="text-muted-foreground">
                          {new Date(item.assigned_to.assigned_date).toLocaleDateString()}
                        </div>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                )}
                <TableCell>
                  <div className="flex items-center gap-1">
                    {onEdit && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onEdit(item)}
                        className="h-8 w-8 p-0"
                      >
                        <Edit className="h-3 w-3" />
                      </Button>
                    )}
                    {onAssign && siteId && (
                      (item.type === 'cable' ? (item.available_quantity || 0) > 0 : item.status === 'available') && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onAssign(item)}
                          className="h-8 w-8 p-0"
                          title="Assign to connection"
                        >
                          <CheckCircle className="h-3 w-3" />
                        </Button>
                      )
                    )}
                    {onMove && (item.type === 'cable' ? (item.available_quantity || 0) > 0 : item.status === 'available' || item.status === 'damaged' || item.status === 'retired') && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onMove(item)}
                        className="h-8 w-8 p-0"
                        title={siteId ? 'Move to the warehouse or another site' : 'Move to a site'}
                      >
                        <ArrowRightLeft className="h-3 w-3" />
                      </Button>
                    )}
                    {/* Unassign is disabled - use Patch Matrix status change instead */}
                    {item.assigned_to && false && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onUnassign?.(item)}
                        className="h-8 w-8 p-0"
                        title="Unassign from connection"
                      >
                        <Cable className="h-3 w-3" />
                      </Button>
                    )}
                    {onDelete && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onDelete(item)}
                        className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
