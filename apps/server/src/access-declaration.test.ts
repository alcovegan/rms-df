import Fastify from 'fastify';
import { expect, test } from 'vitest';

import { requireAccessDeclarations } from './access-declaration.ts';

function createServer() {
  const app = Fastify();
  requireAccessDeclarations(app);
  return app;
}

test('a route with a section and a level is accepted', async () => {
  const app = createServer();
  app.get('/api/menu', { config: { access: { section: 'menu', level: 'sees' } } }, () => 'menu');

  expect((await app.inject('/api/menu')).statusCode).toBe(200);
});

test('a route without a declaration is refused, the error names its method and its full address', async () => {
  const app = createServer();

  const start = app.register(async (routes) => void routes.post('/menu', () => 'menu'), { prefix: '/api' });

  await expect(start).rejects.toThrow(/^POST \/api\/menu: no access is declared/);
});

test('a level that the section does not have is refused', () => {
  const app = createServer();
  const config = { access: { section: 'stock', level: 'decides_within' } } as unknown as { access: never };

  expect(() => app.get('/api/stock', { config }, () => 'stock')).toThrow(/^GET \/api\/stock: section "stock"/);
});
