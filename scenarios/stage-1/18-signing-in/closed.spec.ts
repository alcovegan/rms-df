import { randomUUID } from 'node:crypto';

import { Access, newPhone } from '../../support/access.js';
import { countRows } from '../../support/database.js';
import { mappingOf } from '../../support/json.js';
import { newToken, tokenHash } from '../../support/sessions.js';
import { documentLine, documentOf } from '../../support/stock-api.js';
import { expect, test } from '../../support/access-system.js';

/** Without a session the server gives nothing and records nothing, whatever a program sends it. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const OPEN = /^\/api\/(system\/status|system\/version|openapi\.json|session|invitations\/.*)$/;
const UNKNOWN = { status: 401, body: { error: 'user_unknown' } };
/** They change by themselves while the till is asked. */
const BY_ITSELF = /till|shift|cost|sale/;

const countsOf = (container: string) => [...countRows(container)].filter(([table]) => !BY_ITSELF.test(table));

async function routes(access: Access): Promise<{ method: string; path: string }[]> {
  const description = await access.call('GET', '/api/openapi.json');
  expect(description.status).toBe(200);
  return Object.entries(mappingOf(mappingOf(description.body)['paths'])).flatMap(([path, methods]) =>
    Object.keys(mappingOf(methods))
      .filter((method) => ['get', 'post', 'put', 'patch', 'delete'].includes(method))
      .map((method) => ({ method: method.toUpperCase(), path })),
  );
}

test('every route that the server describes answers 401 without a session, also with somebody in the old header, and records nothing', async ({ stock }) => {
  const access = new Access(stock.system);
  const all = await routes(access);
  const closed = all.filter(({ path }) => !OPEN.test(path));
  expect(closed.map(({ method, path }) => `${method} ${path}`)).toEqual(
    expect.arrayContaining(['GET /api/users', 'POST /api/users', 'GET /api/audit-log', 'POST /api/goods-receipts', 'GET /api/warehouses']),
  );
  expect(closed.length, 'the whole product is described').toBeGreaterThan(30);
  const olga = await stock.user('Ольга Соколова');
  const before = countsOf(access.container);

  for (const { method, path } of closed) {
    const address = path.replaceAll(/\{[^}]+\}|:[A-Za-z]+/g, randomUUID());
    // The body is not looked at: neither this one nor a broken one gets further than the session.
    const bodies = method === 'GET' || method === 'DELETE' ? [undefined] : [{ id: randomUUID(), name: 'Чужой', phone: newPhone() }, '{"broken'];
    for (const body of bodies) {
      for (const headers of [{}, { 'x-rms-user': olga.id }]) {
        const reply = await access.call(method, address, { body, headers });
        expect.soft({ status: reply.status, body: reply.body }, `${method} ${path} ${JSON.stringify(headers)}`).toEqual(UNKNOWN);
      }
    }
  }
  expect(countsOf(access.container)).toEqual(before);
});

test('what is open is open without a session, and an address that does not exist stays 404', async ({ stock }) => {
  const access = new Access(stock.system);
  for (const path of ['/api/system/status', '/api/system/version', '/api/openapi.json']) {
    expect((await access.call('GET', path)).status, path).toBe(200);
  }
  expect((await access.call('DELETE', '/api/session')).status).toBe(204);
  expect((await access.session(newToken())).status).toBe(401);
  expect((await access.look(newToken())).status).toBe(410);
  expect((await access.call('GET', '/api/nothing-of-the-kind')).status).toBe(404);
});

test('a cookie that no session has is nobody: made up, cut short, or the hash that the database keeps', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.hireOwner();
  for (const token of [newToken(), person.token.slice(0, -1), tokenHash(person.token), '']) {
    const reply = await access.call('GET', '/api/users', { token });
    expect.soft({ status: reply.status, body: reply.body }, token).toEqual(UNKNOWN);
  }
  expect((await access.call('GET', '/api/users', { token: person.token })).status).toBe(200);
});

test('the header naming somebody else than the session is `user_changed`, and nothing is recorded', async ({ stock }) => {
  const access = new Access(stock.system);
  const [anna, boris] = [await access.hireOwner(), await access.hire()];
  const warehouse = stock.newWarehouse();
  const body = documentOf(warehouse, [documentLine(await stock.item(), '1', '100')]);
  const before = countsOf(access.container);

  for (const headers of [{ 'x-rms-user': boris.id }, { 'x-rms-user': randomUUID() }]) {
    const reply = await access.call('POST', '/api/goods-receipts', { token: anna.token, headers, body });
    expect({ status: reply.status, body: reply.body }).toEqual({ status: 401, body: { error: 'user_changed' } });
    const city = await access.call('POST', '/api/cities', { token: anna.token, headers, body: { id: randomUUID(), name: `Город ${anna.id}` } });
    expect(city.body).toEqual({ error: 'user_changed' });
  }
  expect(countsOf(access.container)).toEqual(before);

  const own = await access.call('POST', '/api/goods-receipts', { token: anna.token, headers: { 'x-rms-user': anna.id }, body });
  expect(own.status, own.text).toBe(201);
});

test('the author is the person of the session: no body can name another one', async ({ stock }) => {
  const access = new Access(stock.system);
  const [anna, boris] = [await access.hireOwner(), await access.hire()];
  const document = documentOf(stock.newWarehouse(), [documentLine(await stock.item(), '1', '100')]);
  const body = { ...document, userId: boris.id, authorId: boris.id, userName: boris.name };
  const reply = await access.call('POST', '/api/goods-receipts', { token: anna.token, body });
  expect([201, 400]).toContain(reply.status);
  if (reply.status === 400) {
    expect((await access.call('POST', '/api/goods-receipts', { token: anna.token, body: document })).status).toBe(201);
  }
  const entry = (await access.journal()).find(({ documentId }) => documentId === document.id);
  expect(entry?.['userName']).toBe(anna.name);
});
