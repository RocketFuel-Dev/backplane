import { DatabaseSync } from 'node:sqlite';
import type { SealedSecret } from '../secrets/crypto';

export function writeSecrets(db: DatabaseSync, secrets: SealedSecret[]): void {
  const upsert = db.prepare(`
    INSERT INTO secrets (name, ciphertext, iv, tag, key_fingerprint, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET ciphertext = excluded.ciphertext, iv = excluded.iv, tag = excluded.tag,
      key_fingerprint = excluded.key_fingerprint, updated_at = excluded.updated_at
  `);
  const now = new Date().toISOString();
  for (const s of secrets) upsert.run(s.name, s.ciphertext, s.iv, s.tag, s.keyFingerprint, now);
}

export function readSecret(db: DatabaseSync, name: string): SealedSecret | null {
  const r = db.prepare('SELECT * FROM secrets WHERE name = ?').get(name);
  return r ? { name: String(r.name), ciphertext: String(r.ciphertext), iv: String(r.iv), tag: String(r.tag), keyFingerprint: String(r.key_fingerprint) } : null;
}

/** The fingerprint of the key each secret was sealed with (no values), to check the key file against. */
export function secretKeyFingerprints(db: DatabaseSync): string[] {
  return db.prepare('SELECT key_fingerprint FROM secrets').all().map(r => String(r.key_fingerprint));
}

/** Names and timestamps only, for status displays. */
export function listSecrets(db: DatabaseSync): { name: string; updatedAt: string }[] {
  return db.prepare('SELECT name, updated_at FROM secrets ORDER BY name').all().map(r => ({ name: String(r.name), updatedAt: String(r.updated_at) }));
}
