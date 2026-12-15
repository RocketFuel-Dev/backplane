import { AllowlistCoverage } from './AllowlistCoverage';
import { ConfigSectionSwitch } from './ConfigSectionSwitch';
import React, { useState } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Plus, Trash2, Edit, Activity, Server } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import {
  useSNMPUsers,
  useCreateSNMPUser,
  useUpdateSNMPUser,
  useDeleteSNMPUser,
  useSNMPConfig,
  useAddSNMPWhitelistIP,
  useDeleteSNMPWhitelistIP,
  useSyslogHosts,
  useSyslogConfig,
  useSaveSNMPNames,
  useSaveSyslogFormat,
  useCreateSyslogHost,
  useUpdateSyslogHost,
  useDeleteSyslogHost,
} from '@/api/hooks';
import { SNMPv3UserType, SyslogHostType } from '../../../../shared/types';
import { EOS_NAME, EOS_NAME_HINT } from '../../../../shared/deviceSettings';

interface NameField { key: string; label: string; placeholder: string }

/**
 * Names the config writes as they are (SNMP view and group, syslog format). An empty one is left out of the
 * config, or marked missing where the config needs it.
 */
function NamesForm({ fields, values, onSave, saving }: {
  fields: NameField[]; values: Record<string, string> | undefined; saving: boolean;
  onSave: (values: Record<string, string>) => Promise<unknown>;
}) {
  const [edited, setEdited] = useState<Record<string, string>>({});
  const { toast } = useToast();
  const value = (key: string) => edited[key] ?? values?.[key] ?? '';
  const invalid = fields.filter(f => value(f.key).trim() !== '' && !EOS_NAME.test(value(f.key).trim()));
  const changed = fields.some(f => edited[f.key] !== undefined && edited[f.key] !== (values?.[f.key] ?? ''));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onSave(Object.fromEntries(fields.map(f => [f.key, value(f.key).trim()])));
      setEdited({});
      toast({ title: 'Saved' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  return (
    <form onSubmit={save} className="flex flex-wrap items-end gap-4">
      {fields.map(f => (
        <div key={f.key} className="space-y-1">
          <Label htmlFor={`names-${f.key}`}>{f.label}</Label>
          <Input id={`names-${f.key}`} value={value(f.key)} placeholder={f.placeholder} className="w-48"
            onChange={e => setEdited(prev => ({ ...prev, [f.key]: e.target.value }))} />
        </div>
      ))}
      <Button type="submit" size="sm" disabled={!changed || invalid.length > 0 || saving}>Save</Button>
      {invalid.length > 0 && <p className="w-full text-sm text-destructive">{EOS_NAME_HINT}</p>}
    </form>
  );
}

export function MonitoringManagement() {
  return (
    <div className="space-y-6">
      <SNMPConfigurationSection />
      <SyslogConfigurationSection />
    </div>
  );
}

// ===== SNMP Configuration Section =====
function SNMPConfigurationSection() {
  const [snmpUserDialogOpen, setSnmpUserDialogOpen] = useState(false);
  const [snmpIpDialogOpen, setSnmpIpDialogOpen] = useState(false);
  const [editingSnmpUser, setEditingSnmpUser] = useState<{ index: number; user: SNMPv3UserType } | null>(null);
  
  const { data: snmpUsers = [], isLoading: isLoadingUsers } = useSNMPUsers();
  const { data: snmpConfig, isLoading: isLoadingConfig } = useSNMPConfig();
  const saveNames = useSaveSNMPNames();
  useCreateSNMPUser();
  useUpdateSNMPUser();
  const deleteUserMutation = useDeleteSNMPUser();
  useAddSNMPWhitelistIP();
  const deleteIpMutation = useDeleteSNMPWhitelistIP();
  const { toast } = useToast();

  const handleEditUser = (index: number, user: SNMPv3UserType) => {
    setEditingSnmpUser({ index, user });
    setSnmpUserDialogOpen(true);
  };

  const handleDeleteUser = async (index: number) => {
    if (!confirm('Are you sure you want to delete this SNMP user?')) return;
    
    try {
      await deleteUserMutation.mutateAsync(index);
      toast({ title: 'Success', description: 'SNMP user deleted successfully' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  const handleDeleteIP = async (index: number) => {
    if (!confirm('Are you sure you want to remove this SNMP whitelist IP?')) return;
    
    try {
      await deleteIpMutation.mutateAsync(index);
      toast({ title: 'Success', description: 'SNMP whitelist IP removed successfully' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              SNMPv3 Configuration
            </CardTitle>
            <CardDescription>
              Manage SNMPv3 users and monitoring access for network devices
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Configuration Info */}
        <NamesForm
          fields={[{ key: 'view_name', label: 'View name', placeholder: 'e.g. MONITOR' }, { key: 'group_name', label: 'Group name', placeholder: 'e.g. NMS' }]}
          values={snmpConfig ? { view_name: snmpConfig.view_name ?? '', group_name: snmpConfig.group_name ?? '' } : undefined}
          saving={saveNames.isPending}
          onSave={v => saveNames.mutateAsync({ view_name: v.view_name ?? '', group_name: v.group_name ?? '' })}
        />
        <ConfigSectionSwitch section="snmp" />

        {/* SNMP Users */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">SNMPv3 Users</h3>
            <Button 
              onClick={() => { setEditingSnmpUser(null); setSnmpUserDialogOpen(true); }}
              size="sm"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add User
            </Button>
          </div>

          {isLoadingUsers ? (
            <div className="text-center py-4">Loading...</div>
          ) : snmpUsers.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No SNMP users configured. Add one to enable SNMPv3 monitoring.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Username</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snmpUsers.map((user, index) => (
                  <TableRow key={index}>
                    <TableCell className="font-medium">{user.username}</TableCell>
                    <TableCell>{user.description || '-'}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEditUser(index, user)}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteUser(index)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        {/* SNMP Whitelist IPs */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">SNMP Whitelist IPs</h3>
            <Button 
              onClick={() => setSnmpIpDialogOpen(true)}
              size="sm"
              variant="outline"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add IP
            </Button>
          </div>

          {isLoadingConfig ? (
            <div className="text-center py-4">Loading...</div>
          ) : !snmpConfig?.whitelisted_ips || snmpConfig.whitelisted_ips.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No SNMP whitelist IPs configured.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>IP Address</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snmpConfig.whitelisted_ips.map((ip, index) => (
                  <TableRow key={index}>
                    <TableCell className="font-mono">{ip.ip}</TableCell>
                    <TableCell>{ip.description}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteIP(index)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>

      {/* Dialogs */}
      <SNMPUserDialog
        open={snmpUserDialogOpen}
        onOpenChange={setSnmpUserDialogOpen}
        editingUser={editingSnmpUser}
        onSuccess={() => {
          setSnmpUserDialogOpen(false);
          setEditingSnmpUser(null);
        }}
      />

      <SNMPWhitelistIPDialog
        open={snmpIpDialogOpen}
        onOpenChange={setSnmpIpDialogOpen}
        onSuccess={() => setSnmpIpDialogOpen(false)}
      />
    </Card>
  );
}

// ===== SNMP User Dialog =====
function SNMPUserDialog({ open, onOpenChange, editingUser, onSuccess }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingUser: { index: number; user: SNMPv3UserType } | null;
  onSuccess: () => void;
}) {
  const [formData, setFormData] = useState<SNMPv3UserType>({
    username: '',
    auth_password: '',
    priv_password: '',
    description: '',
  });

  const createMutation = useCreateSNMPUser();
  const updateMutation = useUpdateSNMPUser();
  const { toast } = useToast();

  React.useEffect(() => {
    if (editingUser) {
      setFormData(editingUser.user);
    } else {
      setFormData({ username: '', auth_password: '', priv_password: '', description: '' });
    }
  }, [editingUser, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      if (editingUser) {
        await updateMutation.mutateAsync({ index: editingUser.index, data: formData });
        toast({ title: 'Success', description: 'SNMP user updated successfully' });
      } else {
        await createMutation.mutateAsync(formData);
        toast({ title: 'Success', description: 'SNMP user created successfully' });
      }
      onSuccess();
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{editingUser ? 'Edit' : 'Add'} SNMP User</DialogTitle>
          <DialogDescription>
            Configure SNMPv3 user with SHA authentication and AES privacy passwords
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="username">Username</Label>
            <Input
              id="username"
              value={formData.username}
              onChange={(e) => setFormData({ ...formData, username: e.target.value })}
              placeholder="nmsv3"
              required
            />
          </div>

          <div>
            <Label htmlFor="auth_password">Auth Password (SHA)</Label>
            <Input
              id="auth_password"
              type="password"
              value={formData.auth_password}
              onChange={(e) => setFormData({ ...formData, auth_password: e.target.value })}
              placeholder="Minimum 8 characters"
              minLength={8}
              required
            />
            <p className="text-sm text-muted-foreground mt-1">
              Used for SHA authentication
            </p>
          </div>

          <div>
            <Label htmlFor="priv_password">Privacy Password (AES)</Label>
            <Input
              id="priv_password"
              type="password"
              value={formData.priv_password}
              onChange={(e) => setFormData({ ...formData, priv_password: e.target.value })}
              placeholder="Minimum 8 characters"
              minLength={8}
              required
            />
            <p className="text-sm text-muted-foreground mt-1">
              Used for AES encryption
            </p>
          </div>

          <div>
            <Label htmlFor="description">Description (Optional)</Label>
            <Input
              id="description"
              value={formData.description || ''}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Monitoring system description"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
              {editingUser ? 'Update' : 'Create'} User
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ===== SNMP Whitelist IP Dialog =====
function SNMPWhitelistIPDialog({ open, onOpenChange, onSuccess }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}) {
  const [formData, setFormData] = useState({ ip: '', description: '' });
  const addMutation = useAddSNMPWhitelistIP();
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      await addMutation.mutateAsync(formData);
      toast({ title: 'Success', description: 'SNMP whitelist IP added successfully' });
      setFormData({ ip: '', description: '' });
      onSuccess();
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add SNMP Whitelist IP</DialogTitle>
          <DialogDescription>
            Add an IP address that can query SNMP on network devices
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="ip">IP Address</Label>
            <Input
              id="ip"
              value={formData.ip}
              onChange={(e) => setFormData({ ...formData, ip: e.target.value })}
              placeholder="192.168.1.100"
              required
            />
            <AllowlistCoverage value={formData.ip} className="mt-1" />
          </div>

          <div>
            <Label htmlFor="description">Description</Label>
            <Input
              id="description"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="NOC monitoring server"
              required
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={addMutation.isPending}>
              Add IP
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ===== Syslog Configuration Section =====
function SyslogConfigurationSection() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingHost, setEditingHost] = useState<{ index: number; host: SyslogHostType } | null>(null);
  
  const { data: syslogHosts = [], isLoading } = useSyslogHosts();
  const { data: syslogConfig } = useSyslogConfig();
  const saveFormat = useSaveSyslogFormat();
  const deleteMutation = useDeleteSyslogHost();
  const { toast } = useToast();

  const handleEdit = (index: number, host: SyslogHostType) => {
    setEditingHost({ index, host });
    setDialogOpen(true);
  };

  const handleDelete = async (index: number) => {
    if (!confirm('Are you sure you want to delete this syslog host?')) return;
    
    try {
      await deleteMutation.mutateAsync(index);
      toast({ title: 'Success', description: 'Syslog host deleted successfully' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Server className="h-5 w-5" />
              Syslog Configuration
            </CardTitle>
            <CardDescription>
              Configure syslog hosts for centralized logging
            </CardDescription>
            <ConfigSectionSwitch section="syslog" className="mt-3" />
          </div>
          <Button 
            onClick={() => { setEditingHost(null); setDialogOpen(true); }}
            size="sm"
          >
            <Plus className="h-4 w-4 mr-2" />
            Add Host
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <NamesForm
          fields={[{ key: 'format', label: 'Message format', placeholder: 'e.g. rfc5424' }]}
          values={syslogConfig ? { format: syslogConfig.format ?? '' } : undefined}
          saving={saveFormat.isPending}
          onSave={v => saveFormat.mutateAsync({ format: v.format ?? '' })}
        />
        {isLoading ? (
          <div className="text-center py-4">Loading...</div>
        ) : syslogHosts.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            No syslog hosts configured. Add one to enable centralized logging.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Hostname</TableHead>
                <TableHead>Port</TableHead>
                <TableHead>Protocol</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {syslogHosts.map((host, index) => (
                <TableRow key={index}>
                  <TableCell className="font-mono text-sm">{host.hostname}</TableCell>
                  <TableCell>{host.port}</TableCell>
                  <TableCell>
                    <Badge variant={host.protocol === 'tcp' ? 'default' : 'secondary'}>
                      {host.protocol.toUpperCase()}
                    </Badge>
                  </TableCell>
                  <TableCell>{host.description || '-'}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleEdit(index, host)}
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(index)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <SyslogHostDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingHost={editingHost}
        onSuccess={() => {
          setDialogOpen(false);
          setEditingHost(null);
        }}
      />
    </Card>
  );
}

// ===== Syslog Host Dialog =====
function SyslogHostDialog({ open, onOpenChange, editingHost, onSuccess }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingHost: { index: number; host: SyslogHostType } | null;
  onSuccess: () => void;
}) {
  const [formData, setFormData] = useState<SyslogHostType>({
    hostname: '',
    port: 514,
    protocol: 'udp',
    description: '',
  });

  const createMutation = useCreateSyslogHost();
  const updateMutation = useUpdateSyslogHost();
  const { toast } = useToast();

  React.useEffect(() => {
    if (editingHost) {
      setFormData(editingHost.host);
    } else {
      setFormData({ hostname: '', port: 514, protocol: 'udp', description: '' });
    }
  }, [editingHost, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      if (editingHost) {
        await updateMutation.mutateAsync({ index: editingHost.index, data: formData });
        toast({ title: 'Success', description: 'Syslog host updated successfully' });
      } else {
        await createMutation.mutateAsync(formData);
        toast({ title: 'Success', description: 'Syslog host created successfully' });
      }
      onSuccess();
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editingHost ? 'Edit' : 'Add'} Syslog Host</DialogTitle>
          <DialogDescription>
            Configure a syslog server for centralized logging
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="hostname">Hostname / IP</Label>
            <Input
              id="hostname"
              value={formData.hostname}
              onChange={(e) => setFormData({ ...formData, hostname: e.target.value })}
              placeholder="syslog.example.com"
              required
            />
          </div>

          <div>
            <Label htmlFor="port">Port</Label>
            <Input
              id="port"
              type="number"
              min={1}
              max={65535}
              value={formData.port}
              onChange={(e) => setFormData({ ...formData, port: parseInt(e.target.value) })}
              required
            />
          </div>

          <div>
            <Label htmlFor="protocol">Protocol</Label>
            <Select
              value={formData.protocol}
              onValueChange={(value: 'tcp' | 'udp') => setFormData({ ...formData, protocol: value })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="udp">UDP</SelectItem>
                <SelectItem value="tcp">TCP</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="description">Description (Optional)</Label>
            <Input
              id="description"
              value={formData.description || ''}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Production syslog server"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
              {editingHost ? 'Update' : 'Create'} Host
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

