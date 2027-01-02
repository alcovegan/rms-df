import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import Fastify, { type FastifyInstance } from 'fastify';
import { expect, test } from 'vitest';

import { requireAccessDeclarations } from './access-declaration.ts';
import { buildApp } from './app.ts';

function createServer() {
  const app = Fastify();
  requireAccessDeclarations(app);
  return app;
}

test('a route with a section, a level and a place is accepted', async () => {
  const app = createServer();
  const config = { access: { section: 'menu', level: 'sees', place: 'group' } } as const;
  app.get('/api/menu', { config }, () => 'menu');

  expect((await app.inject('/api/menu')).statusCode).toBe(200);
});

test('a route without a declaration is refused, the error names its method and its full address', async () => {
  const app = createServer();

  const start = app.register(async (routes) => void routes.post('/menu', () => 'menu'), { prefix: '/api' });

  await expect(start).rejects.toThrow(/^POST \/api\/menu: no access is declared/);
});

test('a level that the section does not have is refused', () => {
  const app = createServer();
  const config = { access: { section: 'stock', level: 'decides_within', place: 'group' } } as unknown as { access: never };

  expect(() => app.get('/api/stock', { config }, () => 'stock')).toThrow(/^GET \/api\/stock: section "stock"/);
});

/** Addresses of the section `system` in the real server. Fastify announces the server before it has any routes. */
async function findSystemAddresses(): Promise<string[]> {
  const addresses = new Set<string>();
  const watch = (message: unknown): void => {
    (message as { fastify: FastifyInstance }).fastify.addHook('onRoute', ({ url, config }) => {
      if (config?.access.section === 'system') addresses.add(url);
    });
  };
  subscribe('fastify.initialization', watch);
  try {
    const app = await buildApp({ readDatabaseTime: () => Promise.reject(new Error('there is no database here')) });
    await app.close();
  } finally {
    unsubscribe('fastify.initialization', watch);
  }
  return [...addresses].toSorted();
}

// Everybody will be able to see this section, so data of the group must not hide in it. Add an address only if it tells
// about the system itself.
test('only these addresses belong to the technical section "system"', async () => {
  const allowed = ['/api/clock', '/api/openapi.json', '/api/system/status', '/api/system/version'];

  expect((await findSystemAddresses()).filter((address) => !allowed.includes(address))).toEqual([]);
});
