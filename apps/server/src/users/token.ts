import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;
/** 32 bytes in base64url, without `=` at the end. */
const TOKEN = /^[\w-]{43}$/;

/** What opens a session or an invitation. Nobody can guess it, and only the browser or the link knows it. */
export function createToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/** Anything else the database need not be asked about. */
export function isToken(text: string): boolean {
  return TOKEN.test(text);
}

/** What the database keeps instead of the token: whoever reads it there can do nothing with it. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'ascii').digest('hex');
}
