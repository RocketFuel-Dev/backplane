import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSecretKey, openSecret, sealSecret } from '../src/secrets/crypto';

function tempDir(): string { return fs.mkdtempSync(path.join(os.tmpdir(), 'secrets-')); }

test('key file is created owner-only and reloads the same key', () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, 'secret.key');
    const key = loadSecretKey(file, { create: true });
    assert.equal(key.length, 32);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(loadSecretKey(file), key);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('key file that others can read, or that is malformed, is refused', () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, 'secret.key');
    fs.writeFileSync(file, 'a'.repeat(64), { mode: 0o644 });
    fs.chmodSync(file, 0o644);
    assert.throws(() => loadSecretKey(file), /owner only/);
    fs.chmodSync(file, 0o600);
    fs.writeFileSync(file, 'not-hex');
    assert.throws(() => loadSecretKey(file), /64 hex/);
    assert.throws(() => loadSecretKey(path.join(dir, 'missing.key')), /ENOENT/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('sealed secrets round-trip and fail loudly on wrong key, tampering or a renamed row', () => {
  const dir = tempDir();
  try {
    const key = loadSecretKey(path.join(dir, 'a.key'), { create: true });
    const other = loadSecretKey(path.join(dir, 'b.key'), { create: true });
    const sealed = sealSecret(key, 'snmp-user:mon:auth', 'p@ss wörd');
    assert.ok(!JSON.stringify(sealed).includes('p@ss'));
    assert.equal(openSecret(key, sealed), 'p@ss wörd');
    assert.throws(() => openSecret(other, sealed), /different key/);
    const tampered = { ...sealed, ciphertext: Buffer.from('x'.repeat(10)).toString('base64') };
    assert.throws(() => openSecret(key, tampered));
    assert.throws(() => openSecret(key, { ...sealed, name: 'snmp-user:mon:priv' }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('shortened tags, wrong-length IVs, symlinked or hard-linked key files are refused; create never overwrites', () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, 'secret.key');
    const key = loadSecretKey(file, { create: true });
    const sealed = sealSecret(key, 'device:x:unlock-code', 'code');
    const tag = Buffer.from(sealed.tag, 'base64');
    for (const n of [4, 8, 12]) assert.throws(() => openSecret(key, { ...sealed, tag: tag.subarray(0, n).toString('base64') }), /malformed/);
    assert.throws(() => openSecret(key, { ...sealed, iv: Buffer.alloc(16).toString('base64') }), /malformed/);
    fs.symlinkSync(file, path.join(dir, 'link.key'));
    assert.throws(() => loadSecretKey(path.join(dir, 'link.key')), /ELOOP/);
    fs.linkSync(file, path.join(dir, 'hard.key'));
    assert.throws(() => loadSecretKey(file), /single link/);
    fs.unlinkSync(path.join(dir, 'hard.key'));
    assert.deepEqual(loadSecretKey(file, { create: true }), key);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
