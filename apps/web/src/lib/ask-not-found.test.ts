import { expect, test } from 'vitest';
import { z } from 'zod';

import { askServer } from './ask-server.ts';

const answerWith = (status: number, body: unknown): typeof fetch => async () => Response.json(body, { status });
const ask = (status: number, body: unknown) => askServer(answerWith(status, body), '/api/documents/1', z.object({ id: z.string() }).nullable(), { whenNotFound: null });

test.each([
  [404, { error: 'not_found' }, { state: 'answered', data: null }],
  [400, { error: 'invalid_request' }, { state: 'answered', data: null }],
  [404, '<html>', { state: 'server-down' }],
  [503, { error: 'database_unavailable' }, { state: 'database-down' }],
])('%d %j', async (status, body, expected) => {
  expect(await ask(status, body)).toEqual(expected);
});
