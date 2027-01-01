import { decimal } from '@rms/domain';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { App, KitchenOptions } from './app.ts';
import type { RecordRecipe } from './recipes/recipe-store.ts';
import type { RecordCooking } from './stock/cooking-store.ts';
import type { CorrectPrices } from './stock/correction-store.ts';
import type { ShownDocument } from './stock/document-reader.ts';
import { buildKitchenApp } from './test-support/kitchen-app.ts';
import { ANNA, ANNAS_SESSION, AS_ANNA, cookieOf, NOBODYS_SESSION } from './users/test-support/signed-in.ts';

const OIL = '019b7000-0000-7000-8000-000000000604';
const SAUCE = '019b7000-0000-7000-8000-000000000651';
const ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const DOCUMENT_ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a11';
const RECIPE = { id: ID, preparationId: SAUCE, validFrom: '2026-01-01', output: '2', ingredients: [{ stockItemId: OIL, quantity: '1.2' }] };
const COOKING = {
  id: ID,
  warehouseId: '019b7000-0000-7000-8000-000000000401',
  happenedAt: '2026-12-25T09:00:00.000Z',
  preparationId: SAUCE,
  quantity: '2',
  recipeId: DOCUMENT_ID,
};
const CORRECTION = { id: ID, version: 1, prices: [{ lineNumber: 1, price: '270.50' }] };
const ROW = { stockItemId: SAUCE, name: 'Соус «Цезарь»', unit: 'kg', kind: 'preparation', quantity: '2', cost: '600', averagePrice: '300.00' } as const;

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function send(changes: Partial<KitchenOptions>, url: string, payload: object, session = ANNAS_SESSION) {
  await app?.close();
  app = await buildKitchenApp(changes);
  return app.inject({ method: 'POST', url, payload, headers: cookieOf(session) });
}

describe('a cooking', () => {
  const record = (outcome: Awaited<ReturnType<RecordCooking>>) => vi.fn<RecordCooking>().mockResolvedValue(outcome);

  test.each([['recorded', 201], ['repeated', 200]] as const)('%s: %d with its money and all of its items', async (state, status) => {
    const recordCooking = record({ state, cost: decimal('600.10'), items: [ROW] });
    const response = await send({ recordCooking }, '/api/cookings', COOKING);

    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ id: ID, cost: '600.1', items: [ROW] });
    expect(recordCooking.mock.lastCall?.[0]).toMatchObject({ id: ID, authorId: ANNA.id, preparationId: SAUCE, recipeId: DOCUMENT_ID });
  });

  test('says what is lacking', async () => {
    const shortages = [{ stockItemId: OIL, name: 'Масло оливковое', unit: 'l', needed: '1.2', available: '0.5' }] as const;
    const response = await send({ recordCooking: record({ state: 'refused', reason: 'not_enough', shortages }) }, '/api/cookings', COOKING);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: 'not_enough', shortages });
  });

  test.each([
    ['recipe_changed', 409, 'recipe_changed'],
    ['no_recipe', 409, 'no_recipe'],
    ['wrong_kind_of_item', 400, 'invalid_request'],
    ['not_found', 404, 'not_found'],
  ] as const)('refused with %s: %d and nothing but the error', async (reason, status, error) => {
    const response = await send({ recordCooking: record({ state: 'refused', reason }) }, '/api/cookings', COOKING);

    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error });
  });
});

describe('a recipe', () => {
  const recordRecipe = () => vi.fn<RecordRecipe>().mockResolvedValue({ state: 'recorded' });

  test.each<[string, object]>([
    ['a day that no calendar has', { validFrom: '2026-02-30' }],
    ['a leap day of an ordinary year', { validFrom: '2026-02-29' }],
    ['the year 0', { validFrom: '0000-01-01' }],
    ['a moment', { validFrom: '2026-01-01T00:00:00Z' }],
    ['another spelling of a day', { validFrom: '01.02.2026' }],
    ['an ingredient twice in two spellings', { ingredients: [...RECIPE.ingredients, { stockItemId: OIL.toUpperCase(), quantity: '1' }] }],
    ['no ingredients', { ingredients: [] }],
    ['an output of nothing', { output: '0.000' }],
  ])('%s is refused', async (_what, change) => {
    const recorder = recordRecipe();
    const response = await send({ recordRecipe: recorder }, '/api/recipes', { ...RECIPE, ...change });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid_request' });
    expect(recorder).not.toHaveBeenCalled();
  });

  test.each(['2024-02-29', '0001-01-01', '9999-12-31'])('%s is a day', async (validFrom) => {
    expect((await send({ recordRecipe: recordRecipe() }, '/api/recipes', { ...RECIPE, validFrom })).statusCode).toBe(201);
  });

  test('in a circle is a conflict, and somebody unknown records nothing', async () => {
    const recorder = vi.fn<RecordRecipe>().mockResolvedValue({ state: 'refused', reason: 'recipe_in_circle' });

    expect((await send({ recordRecipe: recorder }, '/api/recipes', RECIPE)).json()).toEqual({ error: 'recipe_in_circle' });
    expect((await send({ recordRecipe: recorder }, '/api/recipes', RECIPE, NOBODYS_SESSION)).statusCode).toBe(401);
    expect(recorder).toHaveBeenCalledTimes(1);
  });
});

describe('a correction', () => {
  test.each([['/api/goods-receipts', 'goods_receipt'], ['/api/stocktakes', 'stocktake']])('at %s is about a %s', async (address, kind) => {
    const corrected = { ...ROW, averagePriceBefore: '290.00' };
    const correctPrices = vi.fn<CorrectPrices>().mockResolvedValue({ state: 'recorded', items: [corrected] });
    const response = await send({ correctPrices }, `${address}/${DOCUMENT_ID}/corrections`, CORRECTION);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ id: ID, items: [corrected] });
    expect(correctPrices.mock.lastCall?.[0]).toMatchObject({ id: ID, documentId: DOCUMENT_ID, kind, version: 1, authorId: ANNA.id });
    expect(correctPrices.mock.lastCall?.[0].prices.get(1)?.toString()).toBe('270.5');
  });

  test.each([
    ['nothing_to_correct', 400, 'invalid_request'],
    ['changed_meanwhile', 409, 'changed_meanwhile'],
  ] as const)('refused with %s: %d', async (reason, status, error) => {
    const correctPrices = vi.fn<CorrectPrices>().mockResolvedValue({ state: 'refused', reason });
    const response = await send({ correctPrices }, `/api/stocktakes/${DOCUMENT_ID}/corrections`, CORRECTION);

    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error });
  });
});

test('a document comes as it is in force, or it is not found', async () => {
  const document: ShownDocument = {
    id: DOCUMENT_ID,
    kind: 'cooking',
    version: 1,
    warehouseName: 'Склад пиццы на Речной',
    happenedAt: '2026-12-25T09:00:00.000Z',
    userName: ANNA.name,
    preparation: { name: ROW.name, unit: 'kg', quantity: '2' },
    lines: [{ lineNumber: 1, name: 'Масло оливковое', unit: 'l', quantity: '1.2' }],
  };
  app = await buildKitchenApp({ readDocument: async (id) => (id === DOCUMENT_ID ? document : undefined) });

  expect((await app.inject({ url: `/api/documents/${DOCUMENT_ID}`, headers: AS_ANNA })).json()).toEqual(document);
  const missing = await app.inject({ url: `/api/documents/${ID}`, headers: AS_ANNA });
  expect([missing.statusCode, missing.json()]).toEqual([404, { error: 'not_found' }]);
  expect((await app.inject({ url: '/api/documents/1', headers: AS_ANNA })).statusCode).toBe(400);
});
