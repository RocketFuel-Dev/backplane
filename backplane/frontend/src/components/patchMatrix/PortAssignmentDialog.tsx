/**
 * PortAssignmentDialog.tsx
 * Confirmation dialog for patch panel to switch port assignment
 */

import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CONNECTOR_TYPES, CABLE_TYPES } from '../../../../shared/constants';

interface PortAssignmentDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (details: AssignmentDetails) => void;
  fiberInfo: {
    id: string;
    name: string;
    type: string;
    bandwidth: string;
  };
  patchPort: string;
  switchInterface: string;
}

export interface AssignmentDetails {
  connectorType: string;
  cableType: string;
  description?: string;
}

const PortAssignmentDialog: React.FC<PortAssignmentDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  fiberInfo,
  patchPort,
  switchInterface
}) => {
  const [connectorType, setConnectorType] = React.useState<string>(CONNECTOR_TYPES[0].value);
  const [cableType, setCableType] = React.useState<string>(CABLE_TYPES[0].value);
  const [description, setDescription] = React.useState<string>('');

  // Use connector types from constants (all available options)
  const connectorOptions = CONNECTOR_TYPES;
  
  // Use cable types from constants
  const cableTypeOptions = CABLE_TYPES;

  const handleConfirm = () => {
    onConfirm({
      connectorType,
      cableType,
      description: description || `${fiberInfo.type.toUpperCase()} - ${fiberInfo.name}`,
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Confirm Port Assignment</DialogTitle>
        </DialogHeader>
        
        <div className="space-y-4 py-4">
          {/* Fiber Information */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 space-y-1">
            <h4 className="font-semibold text-sm text-blue-900">Fiber Details</h4>
            <div className="grid grid-cols-2 gap-2 text-sm text-blue-700">
              <div><span className="font-medium">Name:</span> {fiberInfo.name}</div>
              <div><span className="font-medium">Type:</span> {fiberInfo.type.toUpperCase()}</div>
              <div><span className="font-medium">Bandwidth:</span> {fiberInfo.bandwidth}</div>
              <div><span className="font-medium">ID:</span> {fiberInfo.id}</div>
            </div>
          </div>

          {/* Assignment Details */}
          <div className="bg-green-50 border border-green-200 rounded-lg p-3 space-y-1">
            <h4 className="font-semibold text-sm text-green-900">Proposed Assignment</h4>
            <div className="grid grid-cols-2 gap-2 text-sm text-green-700">
              <div><span className="font-medium">Patch Panel Port:</span> {patchPort}</div>
              <div><span className="font-medium">Switch Interface:</span> {switchInterface}</div>
            </div>
          </div>

          {/* Connector Type */}
          <div className="space-y-2">
            <Label htmlFor="connector">Transceiver / Connector Type</Label>
            <Select value={connectorType} onValueChange={setConnectorType}>
              <SelectTrigger id="connector">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {connectorOptions.map(opt => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Cable Type */}
          <div className="space-y-2">
            <Label htmlFor="cable">Cable Type</Label>
            <Select value={cableType} onValueChange={setCableType}>
              <SelectTrigger id="cable">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {cableTypeOptions.map(opt => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Description (optional) */}
          <div className="space-y-2">
            <Label htmlFor="description">Description (optional)</Label>
            <input
              id="description"
              type="text"
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder={`${fiberInfo.type.toUpperCase()} - ${fiberInfo.name}`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleConfirm}>
            Confirm Assignment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default PortAssignmentDialog;

