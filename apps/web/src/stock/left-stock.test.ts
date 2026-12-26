import { expect, test, vi } from 'vitest';

import { keepAsking } from '../lib/keep-asking.ts';
import { requestUntil } from '../lib/request-until.ts';
import { askStock } from './ask-stock.ts';

/** The page of the stock asks for the warehouses first and then for the figures of one of them. */
test('a page that is left between two questions does not ask the second one', async () => {
  const asked: unknown[] = [];
  let answerFirst = (): void => {};
  const request: typeof fetch = async (input, init) => {
    init?.signal?.throwIfAborted();
    asked.push(input);
    await new Promise<void>((resolve) => (answerFirst = resolve));
    return Response.json({ warehouses: [{ id: 'pizza', name: 'Склад пиццы', venueName: null }] });
  };
  const onAnswer = vi.fn<(answer: unknown) => void>();
  const stop = keepAsking({ ask: (signal) => askStock(requestUntil(signal, request), 'pizza'), onAnswer, pauseAfter: () => 1 });

  stop();
  answerFirst();
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(asked).toEqual(['/api/warehouses']);
  expect(onAnswer).not.toHaveBeenCalled();
});

test('the time limit of a question still counts', async () => {
  const seen: (AbortSignal | null | undefined)[] = [];
  const request: typeof fetch = async (_input, init) => {
    seen.push(init?.signal);
    return Response.json({});
  };

  await requestUntil(new AbortController().signal, request)('/api/warehouses', { signal: AbortSignal.abort() });

  expect(seen[0]?.aborted).toBe(true);
});
