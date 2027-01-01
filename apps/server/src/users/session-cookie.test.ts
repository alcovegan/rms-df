import { expect, test } from 'vitest';

import { endedSessionCookie, readSessionCookie, sessionCookie } from './session-cookie.ts';

test.each([
  ['rms_session=abc', 'abc'],
  ['theme=dark; rms_session=abc; other=1', 'abc'],
  ['rms_session=a=b', 'a=b'],
  ['not_rms_session=abc', undefined],
  ['rms_session_old=abc', undefined],
  ['rms_session=', undefined],
  ['rms_session', undefined],
  ['', undefined],
  [undefined, undefined],
])('%j has the session %j', (header, token) => {
  expect(readSessionCookie(header)).toBe(token);
});

test('the cookie lasts 30 days, and neither scripts nor other sites can use it', () => {
  expect(sessionCookie('abc', { isSecure: false })).toBe('rms_session=abc; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax');
  expect(sessionCookie('abc', { isSecure: true })).toBe('rms_session=abc; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax; Secure');
});

test('a session that has ended takes its cookie along', () => {
  expect(endedSessionCookie({ isSecure: true })).toBe('rms_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure');
});
