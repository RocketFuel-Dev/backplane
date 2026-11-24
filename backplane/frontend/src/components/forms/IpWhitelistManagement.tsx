import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNetworkManagement, useAddWhitelistedIp, useDeleteWhitelistedIp } from '@/api/hooks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AllowlistCoverage } from './AllowlistCoverage';
import { ConfigSectionSwitch } from './ConfigSectionSwitch';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const ipWhitelistSchema = z.object({
  ip: z.string().min(1, 'IP address is required'),
  description: z.string().min(1, 'Description is required'),
});

type IpWhitelistFormData = z.infer<typeof ipWhitelistSchema>;

export const IpWhitelistManagement = () => {
  const { data: networkManagement, isLoading, isError } = useNetworkManagement();
  const addIpMutation = useAddWhitelistedIp();
  const deleteIpMutation = useDeleteWhitelistedIp();

  const form = useForm<IpWhitelistFormData>({
    resolver: zodResolver(ipWhitelistSchema),
    defaultValues: { ip: '', description: '' },
  });

  const onSubmit = (data: IpWhitelistFormData) => {
    addIpMutation.mutate(data, {
      onSuccess: () => form.reset(),
    });
  };

  if (isLoading) return <div>Loading IP whitelist...</div>;
  if (isError) return <div>Error loading IP whitelist.</div>;

  return (
    <div>
      <ConfigSectionSwitch section="allowlist" className="mb-4" />
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="flex items-end gap-4 mb-4">
          <FormField
            control={form.control}
            name="ip"
            render={({ field }) => (
              <FormItem>
                <FormLabel>IP Address / CIDR</FormLabel>
                <FormControl>
                  <Input placeholder="192.168.1.1" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Description</FormLabel>
                <FormControl>
                  <Input placeholder="Office IP" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" disabled={addIpMutation.isPending}>
            Add IP
          </Button>
        </form>
      </Form>
      <AllowlistCoverage value={form.watch('ip') ?? ''} className="-mt-2 mb-4" />
      {addIpMutation.isError && <p role="alert" className="-mt-2 mb-4 text-sm text-destructive">{addIpMutation.error.message}</p>}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>IP Address / CIDR</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {networkManagement?.whitelisted_ips.map((item, index) => (
            <TableRow key={index}>
              <TableCell>{item.ip}</TableCell>
              <TableCell>{item.description}</TableCell>
              <TableCell>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  className="text-red-600"
                  onClick={() => deleteIpMutation.mutate(index)}
                  disabled={deleteIpMutation.isPending}
                >
                  Delete
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};
