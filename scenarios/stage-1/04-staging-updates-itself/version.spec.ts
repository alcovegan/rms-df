import { expect, shareSystem, test } from '../../support/fixtures.js';
import { mappingOf } from '../../support/json.js';
import { findFreePort } from '../../support/ports.js';
import { Program } from '../../support/program.js';
import { parseUtcTime, requestStatus, waitForStatus } from '../../support/status-api.js';
import { APP_PASSWORD, serverEnvironment, VERSION, VERSION_PATH, VERSION_TIME, withoutDatabase } from '../../support/version-api.js';

/** The address that tells which version works. Without images: the server gets the variables that the image would give it. */
const RECOVERY_TIMEOUT_MS = 30_000;
/** It does not wait for the database, not even for the time limit of a question to it. */
const QUICK_ANSWER_MS = 1_000;

test.describe.configure({ mode: 'default', timeout: 90_000 });

const runningSystem = shareSystem({
  environment: { RMS_VERSION: VERSION, RMS_VERSION_TIME: VERSION_TIME, DATABASE_APP_PASSWORD: APP_PASSWORD },
});

function versionUrl(port = runningSystem().ports.server): string {
  return `http://127.0.0.1:${port}${VERSION_PATH}`;
}

test('the server tells the number of its version and its time, and nobody may keep the answer', async () => {
  const response = await fetch(versionUrl());
  const body = mappingOf(await response.json());

  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(Object.keys(body).toSorted()).toEqual(['version', 'versionTime']);
  expect(body['version']).toBe(VERSION);
  expect(parseUtcTime(body['versionTime'])).toBe(Date.parse(VERSION_TIME));
});

test('the status says nothing about the version', async () => {
  const { status, body } = await requestStatus(runningSystem().statusUrl);

  expect(status).toBe(200);
  expect(body).toEqual({ databaseTime: expect.any(String) });
});

test('the version is known while the database is away', async () => {
  const system = runningSystem();
  await withoutDatabase(system, async () => {
    await waitForStatus(system.statusUrl, 503, RECOVERY_TIMEOUT_MS);

    const { status, body, durationMs } = await requestStatus(versionUrl());

    expect({ status, body }).toMatchObject({ status: 200, body: { version: VERSION } });
    expect(durationMs).toBeLessThan(QUICK_ANSWER_MS);
  });
  await waitForStatus(system.statusUrl, 200, RECOVERY_TIMEOUT_MS);
});

test.describe('a server started without "pnpm dev"', () => {
  async function withServer(
    directory: string,
    changes: Readonly<Record<string, string>>,
    action: (server: Program, port: number) => Promise<void>,
  ): Promise<void> {
    const port = await findFreePort();
    const server = new Program('server', { directory, environment: { ...serverEnvironment(runningSystem(), directory, port), ...changes } });
    try {
      await action(server, port);
    } finally {
      server.kill();
    }
  }

  test('without a version, as in development, it works and says that it has none', async ({ checkout }) => {
    await withServer(checkout.directory, {}, async (server, port) => {
      await server.waitUntilListening(port, '127.0.0.1');

      expect(await requestStatus(versionUrl(port))).toMatchObject({ status: 200, body: { version: null, versionTime: null } });
    });
  });

  const wrong: Record<string, { readonly values: Readonly<Record<string, string>>; readonly name: string }> = {
    'a short number': { values: { RMS_VERSION: '776b49a', RMS_VERSION_TIME: VERSION_TIME }, name: 'RMS_VERSION' },
    'a number of 41 digits': { values: { RMS_VERSION: `${VERSION}0`, RMS_VERSION_TIME: VERSION_TIME }, name: 'RMS_VERSION' },
    'something that is no number': { values: { RMS_VERSION: VERSION.replace('7', 'x'), RMS_VERSION_TIME: VERSION_TIME }, name: 'RMS_VERSION' },
    'a time that is no time': { values: { RMS_VERSION: VERSION, RMS_VERSION_TIME: 'yesterday' }, name: 'RMS_VERSION_TIME' },
    'a day that does not exist': { values: { RMS_VERSION: VERSION, RMS_VERSION_TIME: '2026-02-31T10:00:00Z' }, name: 'RMS_VERSION_TIME' },
    'a time that is not in UTC': { values: { RMS_VERSION: VERSION, RMS_VERSION_TIME: '2026-12-31T00:05:00+03:00' }, name: 'RMS_VERSION_TIME' },
    'a number without a time': { values: { RMS_VERSION: VERSION }, name: 'RMS_VERSION' },
    'a time without a number': { values: { RMS_VERSION_TIME: VERSION_TIME }, name: 'RMS_VERSION' },
  };
  for (const [what, { values, name }] of Object.entries(wrong)) {
    test(`it refuses ${what} and names only the variable`, async ({ checkout }) => {
      await withServer(checkout.directory, values, async (server) => {
        expect(await server.waitUntilRefused()).not.toBe(0);

        expect(server.output).toContain(name);
        for (const value of Object.values(values)) expect(server.output).not.toContain(value);
        expect(server.output, 'the address of the database has a password in it').not.toContain(APP_PASSWORD);
      });
    });
  }
});
