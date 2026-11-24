import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { sha512 } from 'sha512-crypt-ts';
import { CanonicalError, type CanonicalStore } from '../canonical/store';
import { sealSecret } from './crypto';
import { accountPasswordSecret, exceptionPasswordSecret, snmpSecret } from './names';

/**
 * Setting a device account password or an SNMP secret from the app. Kept out of commands, so the value never
 * reaches the command log, the snapshot or corrections. A password is hashed here (sha512-crypt, random salt) and
 * the plaintext dropped; an existing sha512-crypt hash can be given instead. Values are never echoed.
 */
const id = z.string().min(1).max(200);
const password = z.object({ password: z.string().min(8).max(128).refine(v => v.trim().length >= 8).optional(), hash: z.string().max(200).optional() }).strict();
export const secretRequest = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('accountPassword'), accountId: id }).merge(password).strict(),
  z.object({ kind: z.literal('exceptionPassword'), exceptionId: id }).merge(password).strict(),
  z.object({ kind: z.literal('snmpSecret'), snmpUserId: id, which: z.enum(['auth', 'priv']), value: z.string() }).strict(),
]);
export type SecretRequest = z.infer<typeof secretRequest>;

/** sha512-crypt as the device stores it: $6$, optional rounds, a salt of up to 16 characters, an 86-character hash. */
export const SHA512_CRYPT = /^\$6\$(rounds=\d{4,9}\$)?[./0-9A-Za-z]{1,16}\$[./0-9A-Za-z]{86}$/;
const SALT_CHARS = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function hashPassword(plain: string): string {
  const salt = [...randomBytes(16)].map(b => SALT_CHARS[b % 64]).join('');
  return sha512.crypt(plain, `$6$${salt}`);
}

const invalid = (message: string) => new CanonicalError('INVALID_SECRET', message, 400);

type Owner = { sql: string; params: string[] };
const notFound = (what: string) => new CanonicalError('NOT_FOUND', `Referenced ${what} does not exist`, 404);

/** The secret's name and the value to store, after checking the target exists and the value is usable. */
export function secretToStore(store: CanonicalStore, input: unknown): { name: string; value: string; owner: Owner; missing: CanonicalError } {
  const parsed = secretRequest.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === 'password') throw invalid('A password needs 8 to 128 characters, not only spaces');
    throw invalid('Invalid secret request');
  }
  const r = parsed.data;
  if (r.kind === 'snmpSecret') {
    const owner = { sql: 'SELECT 1 FROM snmp_users WHERE id = ?', params: [r.snmpUserId] };
    if (!store.settingsRow(owner.sql, ...owner.params)) throw notFound('SNMP user');
    // Written into the config as a word: printable, no spaces.
    if (!/^[\x21-\x7e]{8,64}$/.test(r.value)) throw invalid('An SNMP secret needs 8 to 64 printable characters without spaces');
    return { name: snmpSecret(r.snmpUserId, r.which), value: r.value, owner, missing: notFound('SNMP user') };
  }
  if ((r.password === undefined) === (r.hash === undefined)) throw invalid('Give either a password or a sha512-crypt hash');
  if (r.hash !== undefined && !SHA512_CRYPT.test(r.hash)) throw invalid('Not a sha512-crypt hash (it starts with $6$)');
  const value = r.hash ?? hashPassword(r.password!);
  if (r.kind === 'accountPassword') {
    const owner = { sql: 'SELECT 1 FROM device_accounts WHERE id = ?', params: [r.accountId] };
    if (!store.settingsRow(owner.sql, ...owner.params)) throw notFound('account');
    return { name: accountPasswordSecret(r.accountId), value, owner, missing: notFound('account') };
  }
  const exception = store.settingsRow('SELECT kind FROM device_account_exceptions WHERE id = ?', r.exceptionId);
  if (!exception) throw notFound('device account');
  if (exception.kind === 'exclude') throw invalid('An excluded account has no password on this device');
  const owner = { sql: "SELECT 1 FROM device_account_exceptions WHERE id = ? AND kind != 'exclude'", params: [r.exceptionId] };
  return { name: exceptionPasswordSecret(r.exceptionId), value, owner, missing: notFound('device account') };
}

/** Stores the secret encrypted; returns when it was stored. */
export function storeSettingSecret(store: CanonicalStore, key: Buffer, input: unknown): { updatedAt: string } {
  const { name, value, owner, missing } = secretToStore(store, input);
  store.storeOwnedSecret(sealSecret(key, name, value), owner, missing);
  return { updatedAt: store.secretNames().find(n => n.name === name)?.updatedAt ?? new Date().toISOString() };
}
