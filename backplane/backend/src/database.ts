import fs from 'node:fs';
import path from 'node:path';
import { CanonicalStore } from './canonical/store';
import { keyFingerprint, loadSecretKey } from './secrets/crypto';

/**
 * Opens the database, creating an empty one first if the file doesn't exist. A new database also gets the key for
 * stored secrets, if BACKPLANE_SECRET_KEY_FILE names a file that doesn't exist yet; an existing key is never replaced.
 * Warns when the stored secrets can't be read with the key file (see checkSecretKey).
 */
export function openDatabase(
  dbPath: string,
  keyFile: string | undefined,
  log: (message: string) => void = console.log,
  warn: (message: string) => void = console.warn,
): CanonicalStore {
  if (!fs.existsSync(dbPath)) createDatabase(dbPath, keyFile, log);
  const store = new CanonicalStore(dbPath);
  if (keyFile) checkSecretKey(store, keyFile, warn);
  return store;
}

/**
 * Warns when stored secrets were sealed with a different key than the key file, or the key file can't be read: a
 * database restored without its own key, say. Otherwise each secret fails only when something reads it.
 */
export function checkSecretKey(store: CanonicalStore, keyFile: string, warn: (message: string) => void): void {
  const fingerprints = store.secretKeyFingerprints();
  if (fingerprints.length === 0) return;
  let fingerprint: string;
  try {
    fingerprint = keyFingerprint(loadSecretKey(keyFile));
  } catch (error) {
    warn(`The ${fingerprints.length} stored secrets can't be read: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const other = fingerprints.filter(f => f !== fingerprint).length;
  if (other > 0) {
    warn(`${other} of the ${fingerprints.length} stored secrets were stored with a different key than ${keyFile}, so they can't be read. `
      + 'Restore the key backed up with this database, or set those secrets again.');
  }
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
