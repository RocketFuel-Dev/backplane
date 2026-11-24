import fs from 'node:fs';
import path from 'node:path';
import { CanonicalStore } from './canonical/store';
import { loadSecretKey } from './secrets/crypto';

/**
 * Opens the database, creating an empty one first if the file doesn't exist. A new database also gets the key for
 * stored secrets, if BACKPLANE_SECRET_KEY_FILE names a file that doesn't exist yet; an existing key is never replaced.
 */
export function openDatabase(dbPath: string, keyFile: string | undefined, log: (message: string) => void = console.log): CanonicalStore {
  if (!fs.existsSync(dbPath)) createDatabase(dbPath, keyFile, log);
  return new CanonicalStore(dbPath);
}

function createDatabase(dbPath: string, keyFile: string | undefined, log: (message: string) => void): void {
  // The key first, so a bad key file leaves nothing behind.
  if (keyFile) {
    fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
    loadSecretKey(keyFile, { create: true });
  }
  fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  const temp = `${dbPath}.creating-${process.pid}`;
  try {
    new CanonicalStore(temp).close();
    fs.chmodSync(temp, 0o600);
    fs.renameSync(temp, dbPath);
    log(`Created an empty database at ${dbPath}`);
  } finally {
    for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(temp + suffix, { force: true });
  }
}
