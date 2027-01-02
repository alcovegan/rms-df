import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import type { AccessDeclaration } from '@rms/domain';
import type { FastifyInstance } from 'fastify';
import { expect, test } from 'vitest';

import { buildToDealWithApp } from './test-support/to-deal-with-app.ts';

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
    const app = await buildToDealWithApp();
    await app.close();
  } finally {
    unsubscribe('fastify.initialization', watch);
  }
  return declarations;
}

test('the addresses of what is to be dealt with need exactly these sections and levels', async () => {
  const declarations = await readDeclarations();

  const expected: Record<string, { readonly section: string; readonly level: string }> = {
    'GET /api/to-deal-with': { section: 'cost', level: 'sees' },
    'POST /api/price-rise-reviews': { section: 'suppliers', level: 'decides' },
  };
  expect(Object.fromEntries(Object.keys(expected).map((address) => [address, declarations.get(address)]))).toMatchObject(expected);
});
