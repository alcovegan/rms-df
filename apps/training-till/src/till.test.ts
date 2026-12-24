import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { createTill } from './till.ts';

let till: Server;
let address: string;

beforeEach(async () => {
  till = createTill().listen(0, '127.0.0.1');
  await once(till, 'listening');
  address = `http://127.0.0.1:${(till.address() as AddressInfo).port}`;
});

afterEach(() => {
  till.close();
});

test('says that it works', async () => {
  const response = await fetch(`${address}/health`);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
});

test.each([
  ['GET', '/'],
  ['POST', '/health'],
])('%s %s is not offered', async (method, path) => {
  expect((await fetch(`${address}${path}`, { method })).status).toBe(404);
});
