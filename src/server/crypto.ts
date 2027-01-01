import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { EncryptedCommentPayload } from '../shared/types.ts';

let cachedInstanceKeys: { encryptionKeyHex: string; sessionSecretHex: string } | null = null;

function getOrCreateInstanceKeys(): { encryptionKeyHex: string; sessionSecretHex: string } {
  if (cachedInstanceKeys) return cachedInstanceKeys;
  const dataDir = path.resolve(process.cwd(), '.data');
  const keysPath = path.join(dataDir, 'pulse360-keys.json');
  try {
    if (fs.existsSync(keysPath)) {
      const parsed = JSON.parse(fs.readFileSync(keysPath, 'utf8')) as {
        encryptionKeyHex?: string;
        sessionSecretHex?: string;
      };
      if (parsed.encryptionKeyHex && parsed.sessionSecretHex) {
        cachedInstanceKeys = {
          encryptionKeyHex: parsed.encryptionKeyHex,
          sessionSecretHex: parsed.sessionSecretHex,
        };
        return cachedInstanceKeys;
      }
    }
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const generated = {
      encryptionKeyHex: crypto.randomBytes(32).toString('hex'),
      sessionSecretHex: crypto.randomBytes(32).toString('hex'),
    };
    fs.writeFileSync(keysPath, JSON.stringify(generated, null, 2), { mode: 0o600 });
    cachedInstanceKeys = generated;
    return generated;
  } catch {
    cachedInstanceKeys = {
      encryptionKeyHex: crypto.randomBytes(32).toString('hex'),
      sessionSecretHex: crypto.randomBytes(32).toString('hex'),
    };
    return cachedInstanceKeys;
  }
}

export function resolveSessionSecret(): string {
  const raw = process.env.SESSION_SECRET?.trim();
  if (raw && raw !== 'MY_SESSION_SIGNING_SECRET' && raw.length >= 16) {
    return raw;
  }
  return getOrCreateInstanceKeys().sessionSecretHex;
}

function resolveEncryptionKey(): Buffer {
  const raw = process.env.COMMENTS_ENCRYPTION_KEY?.trim();
  if (raw && raw !== 'MY_64_CHAR_HEX_ENCRYPTION_KEY') {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    const b64 = Buffer.from(raw, 'base64');
    if (b64.length === 32) {
      return b64;
    }
    return crypto.createHash('sha256').update(raw).digest();
  }
  return Buffer.from(getOrCreateInstanceKeys().encryptionKeyHex, 'hex');
}

export function encryptComment(plaintext: string): EncryptedCommentPayload {
  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return {
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function decryptComment(payload: EncryptedCommentPayload): string {
  const key = resolveEncryptionKey();
  const iv = Buffer.from(payload.iv, 'base64');
  const authTag = Buffer.from(payload.authTag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function deriveParticipationHash(
  uid: string,
  cadence: string,
  periodKey: string,
): string {
  const pepper = resolveEncryptionKey();
  return crypto
    .createHmac('sha256', pepper)
    .update(`${uid}::${cadence}::${periodKey}`)
    .digest('hex')
    .slice(0, 32);
}
