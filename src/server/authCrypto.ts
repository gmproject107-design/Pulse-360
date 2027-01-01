import crypto from 'node:crypto';
import type { AccessLevel, EncryptedCommentPayload } from '../shared/types.ts';
import { minPasswordLengthForRole } from './accessControl.ts';
import { decryptComment, encryptComment } from './crypto.ts';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function normalizeEmployeeCode(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function isValidEmployeeCode(code: string): boolean {
  return /^[A-Z0-9_-]{2,32}$/.test(code);
}

export function employeeCodeToInternalEmail(employeeCode: string): string {
  return `${normalizeEmployeeCode(employeeCode).toLowerCase()}@users.pulse360.internal`;
}

export function internalEmailToEmployeeCode(email: string): string | null {
  const m = /^([a-z0-9_-]{2,32})@users\.pulse360\.internal$/i.exec(String(email ?? '').trim());
  return m ? m[1].toUpperCase() : null;
}

export function validatePasswordPolicy(
  password: string,
  accessLevel: AccessLevel,
): { ok: boolean; minLength: number; error?: string } {
  const minLength = minPasswordLengthForRole(accessLevel);
  if (typeof password !== 'string' || password.length < minLength) {
    return {
      ok: false,
      minLength,
      error: `Password must be at least ${minLength} characters for ${accessLevel === 'employee_worker' ? 'Employee / Worker' : 'privileged/leadership'} accounts.`,
    };
  }
  if (password.length > 128) {
    return {
      ok: false,
      minLength,
      error: 'Password must not exceed 128 characters.',
    };
  }
  if (/^\s+$/.test(password)) {
    return {
      ok: false,
      minLength,
      error: 'Password cannot consist solely of whitespace.',
    };
  }
  return { ok: true, minLength };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

export function buildOtpAuthUri(
  employeeCode: string,
  secretBase32: string,
  issuer = 'Pulse360 EPC',
): string {
  const label = `${issuer}:${normalizeEmployeeCode(employeeCode)}`;
  return `otpauth://totp/${encodeURIComponent(label)}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  stepSeconds = 30,
): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  timestampMs = Date.now(),
): boolean {
  const clean = String(submittedCode ?? '').trim();
  if (!/^\d{6}$/.test(clean)) return false;
  const candidateBuf = Buffer.from(clean, 'utf8');
  for (const offset of [-1, 0, 1]) {
    const expected = computeTotpCode(secretBase32, timestampMs + offset * 30_000);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(expectedBuf, candidateBuf)
    ) {
      return true;
    }
  }
  return false;
}

export function encryptTotpSecret(secretBase32: string): EncryptedCommentPayload {
  return encryptComment(secretBase32);
}

export function decryptTotpSecret(payload: EncryptedCommentPayload): string {
  return decryptComment(payload);
}

export interface SignedSessionPayload {
  uid: string;
  employeeCode: string;
  tokenVersion: number;
  totpVerified: boolean;
  sharedDeviceMode: boolean;
  iat: number;
  exp: number;
}

export interface SignedChallengePayload {
  uid: string;
  employeeCode: string;
  stage: 'change_password' | 'totp_setup' | 'totp_verify';
  tokenVersion: number;
  sharedDeviceMode: boolean;
  iat: number;
  exp: number;
}

export function signHmacToken<T extends object>(
  prefix: 'p360' | 'chg',
  payload: T,
  secret: string,
): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${prefix}.${encoded}`).digest('base64url');
  return `${prefix}.${encoded}.${sig}`;
}

export function verifyHmacToken<T extends { exp: number }>(
  prefix: 'p360' | 'chg',
  token: string,
  secret: string,
): T | null {
  if (!token.startsWith(`${prefix}.`)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${prefix}.${encoded}`)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
