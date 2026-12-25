import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import type { AccessDeclaration } from '@rms/domain';
import type { FastifyInstance } from 'fastify';
import { expect, test } from 'vitest';

import { buildKitchenApp } from './test-support/kitchen-app.ts';

/** What the real server says about each of its addresses. Fastify announces the server before it has any routes. */
async function readDeclarations(): Promise<Map<string, AccessDeclaration | undefined>> {
  const declarations = new Map<string, AccessDeclaration | undefined>();
  const watch = (message: unknown): void => {
    (message as { fastify: FastifyInstance }).fastify.addHook('onRoute', ({ method, url, config }) => {
      for (const one of [method].flat()) declarations.set(`${one} ${url}`, config?.access);
    });
  };
  subscribe('fastify.initialization', watch);
  try {
    const app = await buildKitchenApp();
    await app.close();
  } finally {
    unsubscribe('fastify.initialization', watch);
  }
  return declarations;
}

test('the addresses of the kitchen need exactly these sections and levels', async () => {
  const declarations = await readDeclarations();

  const expected: Record<string, AccessDeclaration> = {
    'GET /api/preparations': { section: 'recipes', level: 'sees' },
    'POST /api/recipes': { section: 'recipes', level: 'decides' },
    'POST /api/cookings': { section: 'stock', level: 'decides' },
    'GET /api/documents/:id': { section: 'stock', level: 'sees' },
    'POST /api/goods-receipts/:id/corrections': { section: 'goods_receipts', level: 'decides' },
    'POST /api/stocktakes/:id/corrections': { section: 'stock', level: 'decides' },
  };
  expect(Object.fromEntries(Object.keys(expected).map((address) => [address, declarations.get(address)]))).toEqual(expected);
});
