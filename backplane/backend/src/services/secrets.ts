import type { CanonicalStore } from '../canonical/store';
import { CanonicalError } from '../canonical/store';
import { secretKeyFromEnv } from '../secrets/resolver';
import { storeSettingSecret } from '../secrets/settingSecrets';
import { sealSecret } from '../secrets/crypto';
import { unlockCodeSecret } from '../secrets/names';
import { AppError } from '../middleware/errorHandlers';

/** Stores a password or SNMP secret encrypted (hashed first for passwords). The value is never echoed or logged. */
export function setSecret(store: CanonicalStore, request: Record<string, unknown>) {
  return storeSettingSecret(store, secretKey(), request);
}

/** Stores a switch's transceiver unlock code encrypted. */
export function setUnlockCode(store: CanonicalStore, deviceId: string, code: string) {
  if (!/^[\x21-\x7e]{1,64}$/.test(code)) throw new AppError('An unlock code is up to 64 printable characters without spaces', 400);
  const name = unlockCodeSecret(deviceId);
  store.storeOwnedSecret(sealSecret(secretKey(), name, code), { sql: 'SELECT 1 FROM devices WHERE id = ?', params: [deviceId] },
    new CanonicalError('NOT_FOUND', 'Referenced device does not exist', 404));
}

function secretKey(): Buffer {
  let key: Buffer | null = null;
  try { key = secretKeyFromEnv(); } catch { key = null; }
  if (!key) throw new AppError('Secret storage is not set up on this server (no secret key)', 503);
  return key;
}
