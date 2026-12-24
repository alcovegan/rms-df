import { createServer, type Server } from 'node:net';

import { afterEach, describe, expect, test } from 'vitest';

import { findTakenPorts } from './ports.ts';

const servers: Server[] = [];

async function listenOn(host: string): Promise<number> {
  const server = createServer();
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host, port: 0 }, resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected a network address');
  return address.port;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

describe('looking for taken ports', () => {
  test.each(['127.0.0.1', '0.0.0.0'])('finds a port taken on %s', async (host) => {
    const port = await listenOn(host);

    expect(await findTakenPorts([port])).toEqual([port]);
  });

  test('leaves free ports free', async () => {
    const port = await listenOn('127.0.0.1');
    await new Promise((resolve) => servers.pop()?.close(resolve));

    expect(await findTakenPorts([port])).toEqual([]);
    expect(await findTakenPorts([port])).toEqual([]);
  });
});
