import fs from 'node:fs';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Secrets (device password hashes, SNMP secrets, unlock codes) are stored encrypted with AES-256-GCM.
 * The 32-byte key lives in an owner-only file outside the database (BACKPLANE_SECRET_KEY_FILE).
 * The secret's name is bound as additional authenticated data, so a row copied under another name fails.
 */
export interface SealedSecret { name: string; ciphertext: string; iv: string; tag: string; keyFingerprint: string }

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function keyFingerprint(key: Buffer): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 16);
}

/**
 * Reads the key file, creating it (mode 0600) when `create` is set and it doesn't exist yet.
 * The file must be a regular, single-link file owned by this user and unreadable by others;
 * it is checked and read through one descriptor opened without following symlinks.
 */
export function loadSecretKey(file: string, options: { create?: boolean } = {}): Buffer {
  if (options.create && !fs.existsSync(file)) {
    const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
    try { fs.writeFileSync(fd, randomBytes(KEY_BYTES).toString('hex') + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error(`Secret key file ${file} must be a regular file with a single link`);
    if (process.getuid && stat.uid !== process.getuid()) throw new Error(`Secret key file ${file} must be owned by the current user`);
    if ((stat.mode & 0o077) !== 0) throw new Error(`Secret key file ${file} must be readable by its owner only (chmod 600)`);
    const hex = fs.readFileSync(fd, 'utf8').trim();
    if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error(`Secret key file ${file} must contain 64 hex characters`);
    return Buffer.from(hex, 'hex');
  } finally { fs.closeSync(fd); }
}

export function sealSecret(key: Buffer, name: string, value: string): SealedSecret {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(name, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { name, ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), keyFingerprint: keyFingerprint(key) };
}

export function openSecret(key: Buffer, sealed: SealedSecret): string {
  if (sealed.keyFingerprint !== keyFingerprint(key)) {
    throw new Error(`Secret "${sealed.name}" was stored with a different key; restore the original key file or set the secret again`);
  }
  const iv = Buffer.from(sealed.iv, 'base64');
  const tag = Buffer.from(sealed.tag, 'base64');
  // Reject shortened tags: GCM would otherwise accept them and weaken forgery resistance.
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error(`Secret "${sealed.name}" is malformed`);
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(sealed.name, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
