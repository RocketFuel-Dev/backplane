import { useState } from 'react';
import { useUsers, useDeleteUser } from '@/api/hooks';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { UserForm } from './UserForm';
import { PasswordResetDialog } from './PasswordResetDialog';
import { UserAccountType } from '../../../../shared/types';
import { KeyRound } from 'lucide-react';

export const UserManagement = () => {
  const { data: users, isLoading, isError } = useUsers();
  const deleteMutation = useDeleteUser();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<{ user: UserAccountType; index: number } | null>(null);
  const [isConfirmDeleteDialogOpen, setIsConfirmDeleteDialogOpen] = useState(false);
  const [userToDelete, setUserToDelete] = useState<number | null>(null);
  const [isPasswordResetOpen, setIsPasswordResetOpen] = useState(false);
  const [passwordResetUser, setPasswordResetUser] = useState<{ username: string; index: number } | null>(null);


  const handleEdit = (user: UserAccountType, index: number) => {
    setSelectedUser({ user, index });
    setIsFormOpen(true);
  };

  const handleDeleteClick = (index: number) => {
    setUserToDelete(index);
    setIsConfirmDeleteDialogOpen(true);
  };
  
  const handleDeleteConfirm = () => {
    if (userToDelete !== null) {
      deleteMutation.mutate(userToDelete, {
        onSuccess: () => {
          setIsConfirmDeleteDialogOpen(false);
          setUserToDelete(null);
        },
      });
    }
  };

  const handleFormClose = () => {
    setIsFormOpen(false);
    setSelectedUser(null);
  };

  const handlePasswordResetClick = (username: string, index: number) => {
    setPasswordResetUser({ username, index });
    setIsPasswordResetOpen(true);
  };

  const handlePasswordResetClose = () => {
    setIsPasswordResetOpen(false);
    setPasswordResetUser(null);
  };
  
  if (isLoading) return <div>Loading users...</div>;
  if (isError) return <div>Error loading users.</div>;

  return (
    <div>
      <div className="flex justify-end mb-4">
        <Button onClick={() => {
          setSelectedUser(null);
          setIsFormOpen(true);
        }}>
          Add User
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Username</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users?.map((user, index) => (
            <TableRow key={user.username}>
              <TableCell>{user.username}</TableCell>
              <TableCell>{user.role}</TableCell>
              <TableCell>{user.description}</TableCell>
              <TableCell>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => handleEdit(user, index)}>Edit</Button>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={() => handlePasswordResetClick(user.username, index)}
                    title="Reset Password"
                  >
                    <KeyRound className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="sm" className="text-red-600" onClick={() => handleDeleteClick(index)}>Delete</Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <UserForm
        isOpen={isFormOpen}
        onClose={handleFormClose}
        userData={selectedUser}
      />

      <AlertDialog open={isConfirmDeleteDialogOpen} onOpenChange={setIsConfirmDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete the user account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteConfirm}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {passwordResetUser && (
        <PasswordResetDialog
          isOpen={isPasswordResetOpen}
          onClose={handlePasswordResetClose}
          username={passwordResetUser.username}
          userIndex={passwordResetUser.index}
        />
      )}
    </div>
  );
};
