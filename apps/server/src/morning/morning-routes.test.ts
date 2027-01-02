import { afterEach, describe, expect, test, vi } from 'vitest';

import type { App, MorningOptions } from '../app.ts';
import { buildMorningApp } from './test-support/morning-app.ts';
import { AS_ANNA } from '../users/test-support/signed-in.ts';

const VENUE = '019b7000-0000-7000-8000-000000000301';
const ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const DAY = '2026-12-25';
const NOTHING = { state: 'calculated', shiftCount: 0, openShiftCount: 0, receiptCount: 0, revenue: null, comparedRevenue: null, cost: null, foodCost: null, revenueWithoutCost: null, overspend: null, deviation: null } as const;
const MORNING = { day: DAY, comparedDay: '2026-12-18', group: { ...NOTHING, target: null }, venues: [], cities: [], brands: [], unassigned: { shiftCount: 0, revenue: '0' }, days: [], lastSuccessAt: '2026-12-26T05:00:00.000Z' };

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(changes: Partial<MorningOptions>): Promise<App> {
  app = await buildMorningApp(changes);
  return app;
}

describe('the morning', () => {
  test('tells how the exchange is doing, and after a restart when the till has answered before it', async () => {
    const server = await start({ readMorning: async () => MORNING });
    const response = await server.inject({ url: '/api/morning', headers: AS_ANNA });
    expect([response.statusCode, response.headers['cache-control']]).toEqual([200, 'no-store']);
    expect(response.json()).toMatchObject({ day: DAY, exchange: { state: 'waiting', lastSuccessAt: MORNING.lastSuccessAt, nextAttemptAt: null } });
    expect(response.json()).not.toHaveProperty('lastSuccessAt');
  });

  test('says that the database is away', async () => {
    const server = await start({ readMorning: () => Promise.reject(new Error('no connection')) });
    const response = await server.inject({ url: '/api/morning', headers: AS_ANNA });
    expect([response.statusCode, response.json()]).toEqual([503, { error: 'database_unavailable' }]);
  });
});

describe('a day of a venue', () => {
  test.each([
    ['not_found', 404, 'not_found'],
    ['future', 400, 'invalid_request'],
  ] as const)('%s: %d', async (answer, status, error) => {
    const server = await start({ readVenueDay: async () => answer, readDishSales: async () => answer });
    for (const url of [`/api/venues/${VENUE}/days/${DAY}`, `/api/venues/${VENUE}/days/${DAY}/sales`]) {
      const response = await server.inject({ url: url, headers: AS_ANNA });
      expect([response.statusCode, response.json()]).toEqual([status, { error }]);
    }
  });

  test.each([`/api/venues/7/days/${DAY}`, `/api/venues/${VENUE}/days/2026-02-30`, `/api/venues/${VENUE}/days/yesterday/sales`, `/api/venues/${VENUE}/days/1999-12-31`, `/api/venues/${VENUE}/days/0001-01-02/sales`])('%s is no question', async (url) => {
    const server = await start({});
    expect((await server.inject({ url: url, headers: AS_ANNA })).statusCode).toBe(400);
  });

  test('a dish is asked for by what the till has told, and what is left out was not told', async () => {
    const readDishSales = vi.fn<MorningOptions['readDishSales']>().mockResolvedValue({ count: 0, sales: [] });
    const server = await start({ readDishSales });
    await server.inject({ url: `/api/venues/${VENUE}/days/${DAY}/sales?${new URLSearchParams({ dishName: '100% & соль + вода' }).toString()}`, headers: AS_ANNA });
    // Whatever else the reader is given: ticket 19 adds whose venues may be read.
    expect(readDishSales.mock.lastCall).toEqual(expect.arrayContaining([VENUE, DAY, { dishCode: null, dishName: '100% & соль + вода' }]));
  });
});

describe('a food cost target', () => {
  const post = (server: App, payload: object) => server.inject({ method: 'POST', url: '/api/food-cost-targets', headers: AS_ANNA, payload });
  const target = { id: ID, venueId: VENUE, percent: '13', validFrom: DAY };

  test.each([
    ['recorded', 201],
    ['repeated', 200],
  ] as const)('%s: %d with since when it holds', async (state, status) => {
    const server = await start({ recordTarget: async () => ({ state, target }) });
    const response = await post(server, { id: ID, venueId: VENUE, percent: '13.0' });
    expect([response.statusCode, response.json()]).toEqual([status, target]);
  });

  test.each(['0', '-1', '100.1', '13.55', '13,5', '', 13])('%j is no target', async (percent) => {
    const recordTarget = vi.fn<MorningOptions['recordTarget']>();
    const server = await start({ recordTarget });
    expect((await post(server, { id: ID, venueId: VENUE, percent })).statusCode).toBe(400);
    expect(recordTarget).not.toHaveBeenCalled();
  });

  test.each(['0.1', '100', '99.9'])('%s is one', async (percent) => {
    const server = await start({ recordTarget: async () => ({ state: 'recorded', target }) });
    expect((await post(server, { id: ID, venueId: VENUE, percent })).statusCode).toBe(201);
  });

  test('another content under the same id is refused', async () => {
    const server = await start({ recordTarget: async () => ({ state: 'refused', reason: 'recorded_differently' }) });
    const response = await post(server, { id: ID, venueId: VENUE, percent: '13' });
    expect([response.statusCode, response.json()]).toEqual([409, { error: 'recorded_differently' }]);
  });
});
