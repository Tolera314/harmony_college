/**
 * Check-in token: prefix + base64url(32 random bytes).
 * Stored as sha256 (for lookups) and AES-256-GCM ciphertext (so an admin can
 * display the active code again). The plain token is never logged.
 */
import crypto from 'crypto';
import { MAX_TOKEN_LENGTH, qrPrefix } from './config';

export const generateToken = (): string => qrPrefix() + crypto.randomBytes(32).toString('base64url');

export const hashToken = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');

function key(): Buffer {
  const secret = process.env.ATTENDANCE_QR_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('ATTENDANCE_QR_SECRET (or JWT_SECRET) must be set to store QR codes.');
  return crypto.createHash('sha256').update(`attendance-qr:${secret}`).digest();
}

export function encryptToken(token: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64url')}`;
}

export function decryptToken(stored: string): string | null {
  try {
    const raw = Buffer.from(stored.replace(/^v1:/, ''), 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null; // key changed or row tampered with
  }
}

/**
 * Accepts the raw token or the link the QR image encodes
 * ({origin}/attend?code=TOKEN). Returns the token, or null if it is not one of
 * ours by shape (wrong prefix, too long, junk).
 */
export function extractToken(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  let text = input.trim();
  if (!text || text.length > 2048) return null;
  if (!text.startsWith(qrPrefix()) && text.includes('code=')) {
    try {
      text = new URL(text, 'https://local.invalid').searchParams.get('code')?.trim() ?? '';
    } catch {
      return null;
    }
  }
  if (!text.startsWith(qrPrefix()) || text.length > MAX_TOKEN_LENGTH) return null;
  if (!/^[A-Za-z0-9_\-.]+$/.test(text)) return null;
  return text;
}
