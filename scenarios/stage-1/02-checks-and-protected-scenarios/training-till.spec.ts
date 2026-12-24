import { allowStarts, expect, test } from '../../support/fixtures.js';
import { acceptsConnections, occupyPort } from '../../support/ports.js';
import { findFreePorts, NOTHING_LEFT, STOP_TIMEOUT_MS } from '../../support/system.js';
import { waitFor } from '../../support/waiting.js';

const DEFAULT_TILL_PORT = 14813;
const TILL_START_TIMEOUT_MS = 10_000;
const REFUSAL_TIMEOUT_MS = 120_000;

test.describe.configure({ mode: 'default' });

test('the training till starts and stops together with the other programs', async ({ launch }) => {
  allowStarts(1);
  const ports = { ...(await findFreePorts()) };
  const system = await launch({ ports });
  await system.waitUntilReady();
  const till = ports.till;
  if (till === undefined) throw new Error('The scenario needs a port for the training till');

  await waitFor(`the training till listens on ${till}`, TILL_START_TIMEOUT_MS, async () =>
    (await acceptsConnections(till, '127.0.0.1')) ? true : undefined,
  );
  expect((await fetch(`http://127.0.0.1:${till}/health`)).status).toBe(200);

  system.terminate();
  await system.waitForExit(STOP_TIMEOUT_MS);

  expect(await system.leftovers()).toEqual(NOTHING_LEFT);
});

// As in ticket 01, the default port is kept occupied, so the scenario cannot collide with a running system.
test(`without TRAINING_TILL_PORT the training till wants port ${DEFAULT_TILL_PORT}`, async ({ launch }) => {
  allowStarts(1);
  const { server, web, database } = await findFreePorts();
  const occupier = await occupyPort(DEFAULT_TILL_PORT);
  try {
    const system = await launch({ ports: { server, web, database } });
    const { exitCode, output } = await system.waitForExit(REFUSAL_TIMEOUT_MS);

    expect(exitCode, output).not.toBe(0);
    expect(output).toContain(String(DEFAULT_TILL_PORT));
    expect(await system.leftovers()).toEqual(NOTHING_LEFT);
  } finally {
    await occupier.release();
  }
});
