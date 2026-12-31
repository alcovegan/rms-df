import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import { sendToServer } from './send.ts';

const answer = z.object({ id: z.string() });

function create(status: number, body: object) {
  return vi.fn<typeof fetch>(async () => Response.json(body, { status }));
}

test('something new is posted, and a correction is put', async () => {
  const request = create(200, { id: 'one' });
  await sendToServer(request, { url: '/api/cities', userId: 'olga', body: {}, answer });
  await sendToServer(request, { method: 'PUT', url: '/api/cities/one', userId: 'olga', body: {}, answer });
  expect(request.mock.calls.map(([url, init]) => [init?.method, url])).toEqual([
    ['POST', '/api/cities'],
    ['PUT', '/api/cities/one'],
  ]);
});

test('a taken name is a clear refusal, together with its field', async () => {
  const outcome = await sendToServer(create(409, { error: 'name_taken', field: 'warehouse.name' }), { url: '/api/venues', userId: 'olga', body: {}, answer });
  expect(outcome).toEqual({ state: 'refused', refusal: 'name_taken', field: 'warehouse.name' });
});
