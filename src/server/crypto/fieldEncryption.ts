import crypto from 'node:crypto';

/**
 * Application-layer AES-256-GCM authenticated field encryption for sensitive institutional records
 * (CMP Connect messages, contracts, HR confidential notes, artist portal submissions, private notes).
 *
 * Format: `enc:v1:<iv_base64>:<authTag_base64>:<ciphertext_base64>`
 * - Key is derived from `process.env.ENCRYPTION_KEY` (32-byte key via SHA-256 or raw 64-hex).
 * - Never writes keys to the database or disk.
 * - Backward-compatible: plaintext records created before encryption remain readable transparently.
 */

const PREFIX = 'enc:v1:';
const EPHEMERAL_DEV_KEY = crypto.randomBytes(32);

export interface EncryptionStatus {
  configured: boolean;
  algorithm: 'AES-256-GCM';
  keyFingerprint: string;
  mode: 'env_key' | 'ephemeral_dev_fallback';
}

function resolveKeyBuffer(overrideKey?: string): { key: Buffer; configured: boolean } {
  const raw = (overrideKey ?? process.env.ENCRYPTION_KEY ?? '').trim();
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'ENCRYPTION_KEY ortam değişkeni production ortamında zorunludur. Hassas veriler anahtarsız şifrelenemez.',
      );
    }
    return { key: EPHEMERAL_DEV_KEY, configured: false };
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return { key: Buffer.from(raw, 'hex'), configured: true };
  }
  return { key: crypto.createHash('sha256').update(raw, 'utf8').digest(), configured: true };
}

export function getEncryptionStatus(): EncryptionStatus {
  const raw = (process.env.ENCRYPTION_KEY ?? '').trim();
  const configured = raw.length > 0;
  const key = configured
    ? /^[0-9a-fA-F]{64}$/.test(raw)
      ? Buffer.from(raw, 'hex')
      : crypto.createHash('sha256').update(raw, 'utf8').digest()
    : EPHEMERAL_DEV_KEY;
  const keyFingerprint = crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);
  return {
    configured,
    algorithm: 'AES-256-GCM',
    keyFingerprint,
    mode: configured ? 'env_key' : 'ephemeral_dev_fallback',
  };
}

export function isEncryptedValue(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

export function encryptField(plaintext: string | null | undefined, overrideKey?: string): string {
  if (!plaintext) return '';
  if (isEncryptedValue(plaintext)) return plaintext;
  const { key } = resolveKeyBuffer(overrideKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptField(stored: string | null | undefined, overrideKey?: string): string {
  if (!stored) return '';
  if (!isEncryptedValue(stored)) return stored; // Backward-compatible legacy plaintext
  const payload = stored.slice(PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) return '[Şifreli kayıt okunamadı]';
  try {
    const { key } = resolveKeyBuffer(overrideKey);
    const iv = Buffer.from(parts[0], 'base64');
    const authTag = Buffer.from(parts[1], 'base64');
    const ciphertext = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '[Şifreli içerik — anahtar doğrulaması gerekli]';
  }
}
