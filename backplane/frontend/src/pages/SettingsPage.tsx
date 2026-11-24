import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CompanyInfoForm } from '@/components/forms/CompanyInfoForm';
import { UserManagement } from '@/components/forms/UserManagement';
import { IpWhitelistManagement } from '@/components/forms/IpWhitelistManagement';
import { MonitoringManagement } from '@/components/forms/MonitoringManagement';

const SettingsPage = () => {
  return (
    <div className="container mx-auto py-10">
      <h1 className="text-3xl font-bold mb-6">Settings</h1>
      <Tabs defaultValue="organization">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="organization">Organization</TabsTrigger>
          <TabsTrigger value="user-management">User Management</TabsTrigger>
          <TabsTrigger value="security">Security</TabsTrigger>
          <TabsTrigger value="monitoring">Monitoring</TabsTrigger>
        </TabsList>
        <TabsContent value="organization">
          <Card>
            <CardHeader>
              <CardTitle>Organization Information</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground mb-4">Manage your company's legal name, address, and contact details.</p>
              <CompanyInfoForm />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="user-management">
          <Card>
            <CardHeader>
              <CardTitle>User Management</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground mb-4">Create, edit, and delete user accounts to manage access.</p>
              <UserManagement />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="security">
          <Card>
            <CardHeader>
              <CardTitle>Security Settings</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground mb-4">Define a list of whitelisted IP addresses for enhanced security.</p>
              <IpWhitelistManagement />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="monitoring">
          <MonitoringManagement />
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default SettingsPage;
