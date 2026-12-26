import { expect, test } from 'vitest';

import { askDishSales, askVenueDay } from './ask-venue-day.ts';

const answer = (status: number, body: object) => Promise.resolve(new Response(JSON.stringify(body), { status }));

/** The address that the page asks for. */
async function askedFor(dish: Parameters<typeof askDishSales>[3]): Promise<URL> {
  const asked: string[] = [];
  const request: typeof fetch = (url) => {
    asked.push(typeof url === 'string' ? url : '');
    return answer(200, { count: 0, sales: [] });
  };
  await askDishSales(request, 'venue', '2026-12-25', dish);
  return new URL(asked[0] ?? '', 'http://rms');
}

test('a dish is asked for by its code and its name, whatever signs are in them', async () => {
  const { pathname, searchParams } = await askedFor({ dishCode: '1', dishName: '100% & соль + вода' });
  expect([pathname, searchParams.get('dishCode'), searchParams.get('dishName')]).toEqual(['/api/venues/venue/days/2026-12-25/sales', '1', '100% & соль + вода']);
});

test('what the till has not told is not asked for, and that is not an empty name', async () => {
  expect((await askedFor({ dishCode: null, dishName: null })).search).toBe('');
});

test.each([
  [404, 'not_found'],
  [400, 'invalid_request'],
])('%d is a clear answer: there is no such day', async (status, error) => {
  expect(await askVenueDay(() => answer(status, { error }), 'здесь', '2026-02-30')).toEqual({ state: 'answered', data: null });
});
