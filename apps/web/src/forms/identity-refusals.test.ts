import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import { askServer } from '../lib/ask-server.ts';
import { onIdentityRefused } from '../lib/identity-refusals.ts';
import { sendToServer } from './send.ts';

const answerWith = (status: number, body: unknown): typeof fetch => async () => Response.json(body, { status });
const anything = z.object({});

test.each([
  ['user_unknown', 401, 1],
  ['user_changed', 401, 1],
  ['invalid_request', 400, 0],
  ['database_unavailable', 503, 0],
])('%s: everybody who wants to know hears of it, whatever was asked', async (error, status, times) => {
  const listener = vi.fn<() => void>();
  const stop = onIdentityRefused(listener);
  await askServer(answerWith(status, { error }), '/api/morning', anything);
  expect(listener).toHaveBeenCalledTimes(times);
  await sendToServer(answerWith(status, { error }), { url: '/api/cities', userId: 'anna', body: {}, answer: anything });
  expect(listener).toHaveBeenCalledTimes(times * 2);
  stop();
  await askServer(answerWith(status, { error }), '/api/morning', anything);
  expect(listener).toHaveBeenCalledTimes(times * 2);
});
