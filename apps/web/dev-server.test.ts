import { type ChildProcess, fork } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

import { afterEach, expect, test } from 'vitest';

let child: ChildProcess | undefined;

async function findFreePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  server.close();
  if (address === null || typeof address === 'string') throw new Error('Expected a network address');
  return address.port;
}

afterEach(() => {
  child?.kill('SIGKILL');
});

/** The moments are spread over the whole start: loading of modules, creating the server, the first listening. */
test.each([0, 80, 200, 400, 1_500])('ends when its parent is gone %i ms after the start', { timeout: 15_000 }, async (ms) => {
  const port = String(await findFreePort());
  child = fork('dev-server.ts', {
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    env: { ...process.env, PORT: '9', WEB_PORT: port },
    execArgv: [],
    stdio: 'ignore',
  });
  await new Promise((done) => setTimeout(done, ms));

  child.disconnect();

  const exit = await once(child, 'exit', { signal: AbortSignal.timeout(8_000) });
  const [code, signal] = exit as [number | null, NodeJS.Signals | null];
  expect(signal).toBeNull();
  expect(code).not.toBeNull();
});
