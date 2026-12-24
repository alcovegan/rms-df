import { describe, expect, test } from 'vitest';

import { checkSystem } from './check-system.ts';

const DATABASE_TIME = '2026-12-24T09:15:30.123Z';

function answering(response: Response): typeof fetch {
  return async () => response;
}

describe('state of the system by the answer of the server', () => {
  test('a time from the database means that the system works', async () => {
    const status = await checkSystem(answering(Response.json({ databaseTime: DATABASE_TIME })));

    expect(status).toEqual({ state: 'working', databaseTime: DATABASE_TIME });
  });

  test('the server says that the database is unavailable', async () => {
    const status = await checkSystem(answering(Response.json({ error: 'database_unavailable' }, { status: 503 })));

    expect(status).toEqual({ state: 'database-down' });
  });

  test.each([
    ['an empty answer of a proxy', new Response('', { status: 502 })],
    ['a 503 of something else', Response.json({ error: 'maintenance' }, { status: 503 })],
    ['a page instead of data', new Response('<!doctype html>', { status: 200 })],
    ['a success without a time', Response.json({}, { status: 200 })],
    ['a time that is not a time', Response.json({ databaseTime: 'yesterday' }, { status: 200 })],
  ])('%s means that the server does not respond', async (_name, response) => {
    expect(await checkSystem(answering(response))).toEqual({ state: 'server-down' });
  });

  test('a refused connection means that the server does not respond', async () => {
    const refused: typeof fetch = async () => {
      throw new TypeError('Failed to fetch');
    };

    expect(await checkSystem(refused)).toEqual({ state: 'server-down' });
  });

  test('gives up on a server that accepts the request and stays silent', async () => {
    const silent: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Timed out', 'TimeoutError')));
      });

    expect(await checkSystem(silent, { timeoutMs: 20 })).toEqual({ state: 'server-down' });
  });
});
