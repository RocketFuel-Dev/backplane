import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import { asyncHandler } from '../middleware/errorHandlers';
import { createUser, deleteUser, deviceAccounts, listIndex, setUserPassword, updateUser } from '../services/settings';

/**
 * Device login accounts (Settings: User Management). Passwords are stored only as sha512-crypt hashes,
 * encrypted at rest, and never returned; aes128 is no longer offered.
 */

type Raw = Record<string, any>;

const toUser = (a: ReturnType<typeof deviceAccounts>[number]): Raw => ({
  id: a.id,
  username: a.username,
  role: a.role ?? 'read-only',
  privilege_level: a.privilegeLevel ?? 1,
  description: a.description ?? '',
  password_encryption_type: a.passwordSet ? 'sha512' : undefined,
  password_set: a.passwordSet,
});

export function createUserRoutes(store: CanonicalStore): express.Router {
  const router = express.Router();
  const list = () => deviceAccounts(store).map(toUser);

  router.get('/users', asyncHandler(async (_req: any, res: any) => { res.json({ success: true, data: list() }); }));

  router.get('/users/:index', asyncHandler(async (req: any, res: any) => {
    const all = list();
    res.json({ success: true, data: all[listIndex(req.params.index, all.length)] });
  }));

  router.post('/users', asyncHandler(async (req: any, res: any) => {
    createUser(store, req.body ?? {});
    res.status(201).json({ success: true, data: list(), message: 'User created successfully.' });
  }));

  router.put('/users/:index', asyncHandler(async (req: any, res: any) => {
    updateUser(store, req.params.index, req.body ?? {});
    res.json({ success: true, data: list(), message: 'User updated successfully.' });
  }));

  router.delete('/users/:index', asyncHandler(async (req: any, res: any) => {
    deleteUser(store, req.params.index);
    res.json({ success: true, data: list(), message: 'User deleted successfully.' });
  }));

  router.put('/users/:index/password', asyncHandler(async (req: any, res: any) => {
    setUserPassword(store, req.params.index, req.body ?? {});
    res.json({ success: true, message: 'Password updated successfully.' });
  }));

  return router;
}
