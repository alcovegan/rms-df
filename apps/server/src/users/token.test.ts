import { expect, test } from 'vitest';

import { createToken, hashToken, isToken } from './token.ts';

test('every token is another one and fits into an address as it is', () => {
  const tokens = Array.from({ length: 100 }, createToken);
  expect(new Set(tokens).size).toBe(100);
  expect(tokens.filter((token) => !isToken(token) || encodeURIComponent(token) !== token)).toEqual([]);
  expect(Buffer.from(tokens[0] ?? '', 'base64url')).toHaveLength(32);
});

test.each(['', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}=`, `${'a'.repeat(42)}ы`, `${'a'.repeat(43)}\n`])('%j is no token', (text) => {
  expect(isToken(text)).toBe(false);
});

test('the hash is the one of the characters, in lower-case hex digits', () => {
  // printf %s AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA | shasum -a 256
  expect(hashToken('A'.repeat(43))).toBe('0f007385b6f9d4b7eeb2748605afe1a984a0a3bfa3f014d09e2a784ce9e5cd1a');
});
