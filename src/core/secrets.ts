import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { SecretEntrySchema } from './types.js';
import type { MigrationItem, SecretEntry } from './types.js';

export class BundleAuthError extends Error {
  constructor(message = 'Secret Bundle could not be opened: wrong passphrase or corrupted bundle.') {
    super(message);
    this.name = 'BundleAuthError';
  }
}

const MAGIC = Buffer.from('LMTSB1');
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 } as const;
export const REDACTED = '[REDACTED]';

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase.normalize('NFKC'), salt, KEY_LEN, SCRYPT);
}

/** Encrypt entries with a scrypt-derived key and AES-256-GCM. Layout: magic | salt | iv | ciphertext | tag. */
export function sealBundle(entries: SecretEntry[], passphrase: string): Uint8Array {
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const header = Buffer.concat([MAGIC, salt, iv]);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
  cipher.setAAD(header);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(entries), 'utf8'), cipher.final()]);
  return new Uint8Array(Buffer.concat([header, ciphertext, cipher.getAuthTag()]));
}

/** Decrypt a bundle. Throws BundleAuthError on a wrong passphrase, tampering, or a malformed bundle. */
export function openBundle(bytes: Uint8Array, passphrase: string): SecretEntry[] {
  const buf = Buffer.from(bytes);
  if (buf.length < HEADER_LEN + TAG_LEN || !buf.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new BundleAuthError();
  }
  const header = buf.subarray(0, HEADER_LEN);
  const salt = buf.subarray(MAGIC.length, MAGIC.length + SALT_LEN);
  const iv = buf.subarray(MAGIC.length + SALT_LEN, HEADER_LEN);
  const tag = buf.subarray(buf.length - TAG_LEN);
  const ciphertext = buf.subarray(HEADER_LEN, buf.length - TAG_LEN);
  let plain: string;
  try {
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
    decipher.setAAD(header);
    decipher.setAuthTag(tag);
    plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new BundleAuthError();
  }
  const parsed = SecretEntrySchema.array().safeParse(JSON.parse(plain));
  if (!parsed.success) throw new BundleAuthError();
  return parsed.data;
}

/** Replace every occurrence of each secret in text. Longest secrets first so overlaps are fully masked. */
export function redact(text: string, secrets: string[]): string {
  const sorted = [...new Set(secrets.filter((s) => s.length > 0))].sort((a, b) => b.length - a.length);
  let out = text;
  for (const s of sorted) out = out.split(s).join(REDACTED);
  return out;
}

function redactDeep(value: unknown, secrets: string[]): unknown {
  if (typeof value === 'string') return redact(value, secrets);
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, secrets));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[redact(k, secrets)] = redactDeep(v, secrets);
    return out;
  }
  return value;
}

/**
 * Remove Secret values from items before they reach the Manifest or logs.
 * Keeps secretRef (name, type, sourcePath) and masks any value found in any string or key.
 */
export function stripSecretValues(items: MigrationItem[], secrets: string[]): MigrationItem[] {
  return items.map((item) => redactDeep(item, secrets) as MigrationItem);
}

/** Write a bundle only to the caller-supplied absolute path. Never picks a default location. */
export function writeBundle(destinationPath: string, bundle: Uint8Array): void {
  if (!destinationPath || !isAbsolute(destinationPath)) {
    throw new Error('A user-chosen absolute destination path is required to write a Secret Bundle.');
  }
  mkdirSync(dirname(destinationPath), { recursive: true });
  writeFileSync(destinationPath, bundle, { mode: 0o600 });
}
