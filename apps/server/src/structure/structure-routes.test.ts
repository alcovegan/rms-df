import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import type { FastifyInstance } from 'fastify';
import { afterEach, expect, test, vi } from 'vitest';

import type { App } from '../app.ts';
import type { AddToStructure, CorrectStructure, StructureOutcome } from './structure-store.ts';
import { buildStructureApp } from './test-support/structure-app.ts';
import { ANNA, ANNAS_SESSION, cookieOf, NOBODYS_SESSION } from '../users/test-support/signed-in.ts';

const ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const OTHER = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a11';
const VENUE = { id: ID, name: 'Кофейня на Мира', cityId: OTHER, address: 'ул. Мира, 1', brandIds: [OTHER], warehouse: { id: OTHER, name: 'Склад', legalEntityId: OTHER } };

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function send(method: 'POST' | 'PUT', url: string, payload: object, outcome: StructureOutcome = { state: 'recorded' }, session = ANNAS_SESSION) {
  await app?.close();
  const addToStructure = vi.fn<AddToStructure>().mockResolvedValue(outcome);
  const correctStructure = vi.fn<CorrectStructure>().mockResolvedValue(outcome);
  app = await buildStructureApp({ addToStructure, correctStructure });
  const response = await app.inject({ method, url, payload, headers: cookieOf(session) });
  return { status: response.statusCode, body: response.json<unknown>(), addToStructure, correctStructure };
}

test('something new is created once and repeated without a second one, with the spaces put in order', async () => {
  const first = await send('POST', '/api/cities', { id: ID, name: '  Верхний   Яр ' });
  expect([first.status, first.body]).toEqual([201, { id: ID }]);
  expect(first.addToStructure).toHaveBeenCalledExactlyOnceWith({ kind: 'city', id: ID, name: 'Верхний Яр' }, ANNA.id);
  expect((await send('POST', '/api/cities', { id: ID, name: 'Верхний Яр' }, { state: 'repeated' })).status).toBe(200);
});

test('every address knows what it adds', async () => {
  const sent: [string, object][] = [
    ['/api/brands', { id: ID, name: 'Имя', umbrellaBrandId: null }],
    ['/api/legal-entities', { id: ID, name: 'Имя' }],
    ['/api/venues', VENUE],
    ['/api/warehouses', { id: ID, name: 'Имя', venueId: null, legalEntityId: OTHER }],
  ];
  const kinds: unknown[] = [];
  for (const [url, body] of sent) kinds.push((await send('POST', url, body)).addToStructure.mock.lastCall?.[0].kind);
  expect(kinds).toEqual(['brand', 'legal_entity', 'venue', 'warehouse']);
});

test('a correction is no new thing, and what was seen goes on as it was sent', async () => {
  const { status, body, correctStructure } = await send('PUT', `/api/venues/${ID}`, { name: ' Кофейня ', address: 'ул. Мира, 2', cityId: OTHER, seen: { name: 'Старая  кофейня', address: 'ул. Мира, 1', cityId: OTHER } });
  expect([status, body]).toEqual([200, { id: ID }]);
  expect(correctStructure.mock.lastCall?.[0]).toEqual({
    kind: 'venue',
    id: ID,
    wanted: { name: 'Кофейня', address: 'ул. Мира, 2', cityId: OTHER },
    seen: { name: 'Старая  кофейня', address: 'ул. Мира, 1', cityId: OTHER },
  });
});

test.each<[StructureOutcome, number, object]>([
  [{ state: 'refused', reason: 'name_taken', field: 'warehouse.name' }, 409, { error: 'name_taken', field: 'warehouse.name' }],
  [{ state: 'refused', reason: 'umbrella_has_umbrella' }, 409, { error: 'umbrella_has_umbrella' }],
  [{ state: 'refused', reason: 'recorded_differently' }, 409, { error: 'recorded_differently' }],
  [{ state: 'refused', reason: 'changed_meanwhile' }, 409, { error: 'changed_meanwhile' }],
  [{ state: 'refused', reason: 'not_found' }, 404, { error: 'not_found' }],
])('%j is answered with %d', async (outcome, status, body) => {
  expect(await send('POST', '/api/venues', VENUE, outcome)).toMatchObject({ status, body });
});

test.each([
  ['an empty name', { ...VENUE, name: '  ' }],
  ['a name of 101 characters', { ...VENUE, name: 'а'.repeat(101) }],
  ['a line break in the name', { ...VENUE, name: 'Кофе\nна Мира' }],
  ['an address of 201 characters', { ...VENUE, address: 'а'.repeat(201) }],
  ['no brand', { ...VENUE, brandIds: [] }],
  ['one brand twice', { ...VENUE, brandIds: [OTHER, OTHER.toUpperCase()] }],
  ['eleven brands', { ...VENUE, brandIds: Array.from({ length: 11 }, (_, index) => `4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a${index + 20}`) }],
  ['no warehouse', { ...VENUE, warehouse: undefined }],
])('%s is wrong', async (_what, payload) => {
  const { status, body, addToStructure } = await send('POST', '/api/venues', payload);
  expect([status, body]).toEqual([400, { error: 'invalid_request' }]);
  expect(addToStructure).not.toHaveBeenCalled();
});

test('nobody unknown changes the structure', async () => {
  const { status, addToStructure } = await send('POST', '/api/cities', { id: ID, name: 'Город' }, { state: 'recorded' }, NOBODYS_SESSION);
  expect(status).toBe(401);
  expect(addToStructure).not.toHaveBeenCalled();
});

test('the addresses need the structure of the group: to see it, and to decide about it', async () => {
  const declarations = new Map<string, unknown>();
  const watch = (message: unknown): void => {
    (message as { fastify: FastifyInstance }).fastify.addHook('onRoute', ({ method, url, config }) => void declarations.set(`${[method].flat().join()} ${url}`, config?.access));
  };
  subscribe('fastify.initialization', watch);
  try {
    app = await buildStructureApp();
  } finally {
    unsubscribe('fastify.initialization', watch);
  }
  const decides = { section: 'group_structure', level: 'decides' };
  expect(declarations.get('GET /api/structure')).toMatchObject({ section: 'group_structure', level: 'sees' });
  const parts = ['cities', 'brands', 'legal-entities', 'venues', 'warehouses'];
  expect(parts.flatMap((part) => [declarations.get(`POST /api/${part}`), declarations.get(`PUT /api/${part}/:id`)])).toMatchObject(parts.flatMap(() => [decides, decides]));
});
