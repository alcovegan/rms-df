import { expect, test, vi } from 'vitest';

import { sendDocument, type SentDocument } from './send-document.ts';

const SENT: SentDocument = {
  userId: 'anna',
  body: {
    id: 'receipt-1',
    warehouseId: 'pizza',
    happenedAt: '2026-12-24T09:00:00.000Z',
    lines: [{ stockItemId: 'chicken', quantity: '9.5', price: '360' }],
  },
};
const ROW = { stockItemId: 'chicken', name: 'Куриное филе', unit: 'kg', quantity: '14.5', cost: '5120', averagePrice: '353.10' };

function answerWith(status: number, body: unknown) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return vi.fn<typeof fetch>().mockResolvedValue(new Response(text, { status }));
}

test('the document goes to its address together with the person', async () => {
  const request = answerWith(201, { id: SENT.body.id, items: [ROW] });

  await sendDocument(request, 'stocktake', SENT);

  const [url, options] = request.mock.lastCall ?? [];
  expect(url).toBe('/api/stocktakes');
  expect(options).toMatchObject({ method: 'POST', headers: { 'x-rms-user': 'anna' }, body: JSON.stringify(SENT.body) });
});

test.each([200, 201])('%d: recorded', async (status) => {
  const request = answerWith(status, { id: SENT.body.id, items: [ROW] });

  expect(await sendDocument(request, 'goods_receipt', SENT)).toEqual({ state: 'recorded', items: [ROW] });
});

test.each([
  [400, 'invalid_request'],
  [401, 'user_unknown'],
  [404, 'not_found'],
  [409, 'recorded_differently'],
  [409, 'not_first_stocktake'],
  [409, 'before_first_stocktake'],
])('%d %s: not recorded', async (status, error) => {
  expect(await sendDocument(answerWith(status, { error }), 'goods_receipt', SENT)).toEqual({ state: 'refused', refusal: error });
});

test.each([
  ['a database that is away', 503, { error: 'database_unavailable' }, 'database-down'],
  ['a failure of the server', 500, { error: 'internal_error' }, 'server-down'],
  ['a proxy without a server', 502, '', 'server-down'],
  ['a page of a stranger instead of an answer', 200, '<html>Войдите в сеть кафе</html>', 'server-down'],
  ['a success that says nothing about the stock', 200, {}, 'server-down'],
  ['a refusal by a stranger', 404, '<html>Not found</html>', 'server-down'],
  ['a refusal that our server does not know', 403, { error: 'blocked' }, 'server-down'],
])('%s: nobody knows whether it is recorded', async (_what, status, body, trouble) => {
  expect(await sendDocument(answerWith(status, body), 'goods_receipt', SENT)).toEqual({ state: 'unknown', trouble });
});

test('a broken connection and a server that never answers: nobody knows either', async () => {
  const broken = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
  const silent: typeof fetch = (_url, options) =>
    new Promise((_resolve, reject) => options?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));

  expect(await sendDocument(broken, 'goods_receipt', SENT)).toEqual({ state: 'unknown', trouble: 'server-down' });
  expect(await sendDocument(silent, 'goods_receipt', SENT, { timeoutMs: 20 })).toEqual({ state: 'unknown', trouble: 'server-down' });
});
