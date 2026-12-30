import { expect, test } from 'vitest';

import { checkVersion } from './check-version.ts';

const NUMBER = '776b49af0c1d2e3f4a5b6c7d8e9f001122334455';
const TIME = '2026-12-30T21:05:00.000Z';

function answering(response: Response): typeof fetch {
  return async () => response;
}

test('the server tells the number and the time of its version', async () => {
  expect(await checkVersion(answering(Response.json({ version: NUMBER, versionTime: TIME })))).toEqual({ number: NUMBER, time: TIME });
});

test.each([
  ['in development the server has none', Response.json({ version: null, versionTime: null })],
  ['half of a version', Response.json({ version: NUMBER, versionTime: null })],
  ['an older server does not know the address', Response.json({ error: 'not_found' }, { status: 404 })],
  ['the server has failed', Response.json({ error: 'internal_error' }, { status: 500 })],
  ['an empty answer of a proxy', new Response('', { status: 502 })],
  ['a page instead of data', new Response('<!doctype html>')],
  ['something else', Response.json({ version: 7, versionTime: 'yesterday' })],
])('%s: there is no version, and that is no error', async (_what, response) => {
  expect(await checkVersion(answering(response))).toBeUndefined();
});

test('gives up on a server that stays silent', async () => {
  const silent: typeof fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Timed out', 'TimeoutError')));
    });

  expect(await checkVersion(silent, { timeoutMs: 20 })).toBeUndefined();
});
