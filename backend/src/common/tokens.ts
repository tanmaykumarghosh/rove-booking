import { createHash, createHmac, randomBytes, randomInt } from 'crypto';

function secret(): string {
  const s = process.env.LINK_SECRET;
  if (!s || s.length < 16) throw new Error('LINK_SECRET must be set to a long random string');
  return s;
}

/**
 * Private-link token = HMAC(LINK_SECRET, bookingId.nonce).
 * - Unguessable: needs the server secret AND a random per-booking nonce.
 * - Only sha256(token) is stored, so a database dump alone does not reveal working links.
 * - Deterministic, so an idempotent retry can hand back the same link.
 */
export function newNonce(): string {
  return randomBytes(16).toString('base64url');
}
export function deriveToken(bookingId: string, nonce: string): string {
  return createHmac('sha256', secret()).update(`${bookingId}.${nonce}`).digest('base64url');
}
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

// No 0/O/1/I/L so references can be read out over the phone.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function newReference(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `RV-${s.slice(0, 3)}-${s.slice(3)}`;
}
