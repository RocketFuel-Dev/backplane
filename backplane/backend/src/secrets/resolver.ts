import type { SecretRef } from '../../../shared/outputView';
import type { CanonicalStore } from '../canonical/store';
import { loadSecretKey, openSecret } from './crypto';

/**
 * Secret names (SecretRef.key; built by ./names, keyed by stable IDs so a rename keeps the secret):
 * - `device-account:<account id>:password-hash`  sha512-crypt hash of a global device login
 * - `device-account-exception:<exception id>:password-hash`  hash of a device's override or device-only account
 * - `snmp-user:<SNMP user id>:auth` / `snmp-user:<SNMP user id>:priv`  SNMPv3 passwords
 * - `device:<canonical device id>:unlock-code`  unsupported-transceiver unlock code
 * The view builder gets the right references from deviceSettingsView() (canonical/output-settings).
 *
 * Returns null when a secret isn't stored; throws when it can't be decrypted (wrong key or tampered row).
 *
 * Resolved values are live credentials. Never log them, and never store a document with them filled in:
 * keep stored outputs with placeholders and resolve only when producing the download (or encrypt the
 * stored file with the same key).
 */
export type SecretResolver = (ref: SecretRef) => string | null;

export function createSecretResolver(store: CanonicalStore, key: Buffer): SecretResolver {
  return ref => {
    const sealed = store.sealedSecret(ref.key);
    return sealed ? openSecret(key, sealed) : null;
  };
}

/** Key file from BACKPLANE_SECRET_KEY_FILE (scripts/dev.sh sets it); null when not configured. */
export function secretKeyFromEnv(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  return env.BACKPLANE_SECRET_KEY_FILE ? loadSecretKey(env.BACKPLANE_SECRET_KEY_FILE) : null;
}
