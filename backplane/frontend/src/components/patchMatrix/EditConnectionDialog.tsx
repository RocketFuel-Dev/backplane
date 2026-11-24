import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Input } from '../ui/input';
import { CONNECTOR_TYPES, CABLE_TYPES } from '../../../../shared/constants';
import { generateSitePortNames } from '../../../../shared/portUtils';

interface Connection {
  patch_panel_port: string;
  switch_interface: string;
  fiber_ref: string;
  connection_type: string;
  connector_type: string;
  cable_type: string;
  description: string;
  media_type?: string;
  status?: string;
  /** The media converter the connection runs through, if any; the form's choice is via_device_id ('' for none). */
  via?: { device_id: string; device_name: string };
  via_device_id?: string;
  /** Through a converter, each hop's cabling; the first is the panel side's own. */
  segments?: { connector_type?: string; cable_type?: string }[];
  /** The form's panel-side connector and cable (through a converter). */
  panel_connector_type?: string;
  panel_cable_type?: string;
}

interface EditConnectionDialogProps {
  isOpen: boolean;
  onClose: () => void;
  connection: Connection | null;
  siteId: string;
  patchPanel: any; // Add patch panel config to generate custom port names
  usedPatchPorts: string[];
  /** The free interfaces per device (and the connection's own), as select values; grouped when there are several devices. */
  interfaceGroups: { device: { id: string; hostname: string }; options: { value: string; label: string }[] }[];
  /** The site's media converters a connection can run through: those free, and the connection's own. */
  converters: { id: string; hostname: string }[];
  onSave: (updatedConnection: Partial<Connection>) => Promise<void>;
}

export const EditConnectionDialog: React.FC<EditConnectionDialogProps> = ({
  isOpen,
  onClose,
  connection,
  siteId: _siteId, // Unused but required for type compatibility
  patchPanel,
  usedPatchPorts,
  interfaceGroups,
  converters,
  onSave,
}) => {
  const [formData, setFormData] = useState<Partial<Connection>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Initialize form data when connection changes
  useEffect(() => {
    if (connection) {
      setFormData({
        patch_panel_port: connection.patch_panel_port,
        switch_interface: connection.switch_interface,
        connector_type: connection.connector_type,
        cable_type: connection.cable_type,
        description: connection.description,
        media_type: connection.media_type || 'Single-Mode Fiber',
        via_device_id: connection.via?.device_id ?? '',
        panel_connector_type: connection.segments?.[0]?.connector_type ?? '',
        panel_cable_type: connection.segments?.[0]?.cable_type ?? '',
      });
    }
  }, [connection]);

  // Generate available options (excluding currently used ones, but including current connection's values)
  // Use custom port names from site's patch panel config
  const availablePatchPorts = generateSitePortNames(patchPanel).filter(
    port => !usedPatchPorts.includes(port) || port === connection?.patch_panel_port
  );


  const handleSave = async () => {
    if (!formData.patch_panel_port || !formData.switch_interface || !formData.connector_type || !formData.cable_type) {
      alert('Please fill in all required fields');
      return;
    }

    setIsSaving(true);
    try {
      await onSave(formData);
      onClose();
    } catch (error) {
      console.error('Failed to save connection:', error);
      alert(`Failed to save connection: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleFieldChange = (field: keyof Connection, value: string) => {
    setFormData(prev => ({
      ...prev,
      [field]: value,
    }));
  };

  if (!connection) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit Connection</DialogTitle>
          <DialogDescription>
            Update connection details for {connection.fiber_ref}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Description */}
          <div className="space-y-2">
            <Label htmlFor="description">Connection Description</Label>
            <Input
              id="description"
              value={formData.description || ''}
              onChange={(e) => handleFieldChange('description', e.target.value)}
              placeholder="Enter connection description"
            />
          </div>

          {/* Patch Panel Port */}
          <div className="space-y-2">
            <Label htmlFor="patch-port">Patch Panel Port</Label>
            <select
              id="patch-port"
              className="w-full border rounded px-3 py-2"
              value={formData.patch_panel_port || ''}
              onChange={(e) => handleFieldChange('patch_panel_port', e.target.value)}
            >
              <option value="">Select Patch Port...</option>
              {availablePatchPorts.map((port: string) => (
                <option key={port} value={port}>{port}</option>
              ))}
            </select>
          </div>

          {/* Switch Interface */}
          <div className="space-y-2">
            <Label htmlFor="switch-interface">Switch Interface</Label>
            <select
              id="switch-interface"
              className="w-full border rounded px-3 py-2"
              value={formData.switch_interface || ''}
              onChange={(e) => handleFieldChange('switch_interface', e.target.value)}
            >
              <option value="">Select Interface...</option>
              {interfaceGroups.length > 1
                ? interfaceGroups.map(group => (
                  <optgroup key={group.device.id} label={group.device.hostname}>
                    {group.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </optgroup>
                ))
                : interfaceGroups[0]?.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {/* Connector Type */}
            <div className="space-y-2">
              <Label htmlFor="connector-type">Connector Type</Label>
              <select
                id="connector-type"
                className="w-full border rounded px-3 py-2"
                value={formData.connector_type || ''}
                onChange={(e) => handleFieldChange('connector_type', e.target.value)}
              >
                <option value="">Select Connector...</option>
                {CONNECTOR_TYPES.map(connector => (
                  <option key={connector.value} value={connector.value}>
                    {connector.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Cable Type */}
            <div className="space-y-2">
              <Label htmlFor="cable-type">Cable Type</Label>
              <select
                id="cable-type"
                className="w-full border rounded px-3 py-2"
                value={formData.cable_type || ''}
                onChange={(e) => handleFieldChange('cable_type', e.target.value)}
              >
                <option value="">Select Cable...</option>
                {CABLE_TYPES.map(cable => (
                  <option key={cable.value} value={cable.value}>
                    {cable.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Via: a media converter between the panel and the device */}
          {(converters.length > 0 || formData.via_device_id) && (
            <div className="space-y-2">
              <Label htmlFor="via-device">Via</Label>
              <select
                id="via-device"
                className="w-full border rounded px-3 py-2"
                value={formData.via_device_id || ''}
                onChange={(e) => handleFieldChange('via_device_id', e.target.value)}
              >
                <option value="">Direct (no converter)</option>
                {converters.map(c => <option key={c.id} value={c.id}>{c.hostname}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">The fiber goes from the panel into the converter, and the converter to the interface. Connector and cable type above are the converter's side to the interface.</p>
            </div>
          )}

          {/* The panel side of a path through a converter: its own optics and cable (often fiber in, copper out). */}
          {formData.via_device_id && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="panel-connector-type">Panel side connector</Label>
                <select
                  id="panel-connector-type"
                  className="w-full border rounded px-3 py-2"
                  value={formData.panel_connector_type || ''}
                  onChange={(e) => handleFieldChange('panel_connector_type', e.target.value)}
                >
                  <option value="">Not specified</option>
                  {CONNECTOR_TYPES.map(connector => <option key={connector.value} value={connector.value}>{connector.label}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="panel-cable-type">Panel side cable</Label>
                <select
                  id="panel-cable-type"
                  className="w-full border rounded px-3 py-2"
                  value={formData.panel_cable_type || ''}
                  onChange={(e) => handleFieldChange('panel_cable_type', e.target.value)}
                >
                  <option value="">Not specified</option>
                  {CABLE_TYPES.map(cable => <option key={cable.value} value={cable.value}>{cable.label}</option>)}
                </select>
              </div>
              <p className="col-span-2 text-xs text-muted-foreground -mt-2">Between the patch panel and {converters.find(c => c.id === formData.via_device_id)?.hostname ?? 'the converter'}.</p>
            </div>
          )}

          {/* Media Type */}
          <div className="space-y-2">
            <Label htmlFor="media-type">Media Type</Label>
            <Input
              id="media-type"
              value={formData.media_type || ''}
              onChange={(e) => handleFieldChange('media_type', e.target.value)}
              placeholder="Single-Mode Fiber"
            />
          </div>

          {/* Read-only information */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
            <h4 className="text-sm font-medium text-blue-900 mb-2">Connection Information (Read-Only)</h4>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <span className="font-medium text-blue-800">Fiber Reference:</span>
                <p className="text-blue-700">{connection.fiber_ref}</p>
              </div>
              <div>
                <span className="font-medium text-blue-800">Connection Type:</span>
                <p className="text-blue-700">{connection.connection_type.toUpperCase()}</p>
              </div>
              {connection.status && (
                <div>
                  <span className="font-medium text-blue-800">Status:</span>
                  <p className="text-blue-700">{connection.status}</p>
                </div>
              )}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

