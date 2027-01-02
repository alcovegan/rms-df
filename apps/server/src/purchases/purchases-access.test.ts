import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import type { AccessDeclaration } from '@rms/domain';
import type { FastifyInstance } from 'fastify';
import { expect, test } from 'vitest';

import { buildPurchasesApp } from './test-support/purchases-app.ts';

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
    const app = await buildPurchasesApp();
    await app.close();
  } finally {
    unsubscribe('fastify.initialization', watch);
  }
  return declarations;
}

test('the addresses of the purchases need these sections and levels', async () => {
  const declarations = await readDeclarations();

  const expected: Record<string, { readonly section: string; readonly level: string }> = {
    'GET /api/suppliers': { section: 'suppliers', level: 'sees' },
    'POST /api/agreed-prices': { section: 'suppliers', level: 'decides' },
    'GET /api/purchase-orders': { section: 'purchase_orders', level: 'sees' },
    'GET /api/purchase-orders/:id': { section: 'purchase_orders', level: 'sees' },
    'POST /api/purchase-orders': { section: 'purchase_orders', level: 'decides_within' },
    'GET /api/off-agreement-receipts': { section: 'goods_receipts', level: 'sees' },
    'POST /api/goods-receipts': { section: 'goods_receipts', level: 'decides' },
  };
  expect(Object.fromEntries(Object.keys(expected).map((address) => [address, declarations.get(address)]))).toMatchObject(expected);
});
