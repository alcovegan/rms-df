import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { allowStarts, expect, test } from '../../support/fixtures.js';
import { occupyPort } from '../../support/ports.js';
import {
  type DevSystem,
  findFreePorts,
  type LaunchOptions,
  NOTHING_LEFT,
  PORT_VARIABLES,
  type PortVariable,
  type SystemPorts,
} from '../../support/system.js';

const DEFAULT_PORTS: SystemPorts = { server: 14810, web: 14811, database: 14812 };
const VARIABLES = Object.keys(PORT_VARIABLES) as PortVariable[];
/** Includes installing dependencies in a clean copy, but no download of the database image. */
const REFUSAL_TIMEOUT_MS = 120_000;
const SAYS_OCCUPIED = /занят|occupied|in use|EADDRINUSE|already|taken|busy/i;

test.describe.configure({ mode: 'default' });

/** The port and the reason have to stand next to each other: a list of all settings in a log does not count. */
function namesOccupiedPort(output: string, port: number): boolean {
  const outputLines = output.split('\n');
  return outputLines.some((line, index) => {
    const context = outputLines.slice(Math.max(0, index - 1), index + 2).join('\n');
    return new RegExp(`(^|\\D)${port}(\\D|$)`).test(line) && SAYS_OCCUPIED.test(context);
  });
}

async function expectRefusal(
  launch: (options: Pick<LaunchOptions, 'ports' | 'unsetPorts'>) => Promise<DevSystem>,
  options: Pick<LaunchOptions, 'ports' | 'unsetPorts'>,
  occupied: number,
): Promise<void> {
  const occupier = await occupyPort(occupied);
  try {
    const system = await launch(options);
    const { exitCode, output } = await system.waitForExit(REFUSAL_TIMEOUT_MS);

    expect(exitCode, output).not.toBe(0);
    expect(namesOccupiedPort(output, occupied), `the message names port ${occupied}:\n${output}`).toBe(true);
    const otherPorts = Object.values(options.ports).filter((port) => port !== occupied);
    expect(await system.leftovers(otherPorts)).toEqual(NOTHING_LEFT);
  } finally {
    await occupier.release();
  }
}

for (const variable of VARIABLES) {
  test(`"pnpm dev" refuses to start on an occupied ${variable}, names the port and leaves nothing behind`, async ({
    launch,
  }) => {
    allowStarts(1);
    const ports = await findFreePorts();

    await expectRefusal(launch, { ports }, ports[PORT_VARIABLES[variable]]);
  });

  // The default port is kept occupied, so the scenario cannot collide with the system of a developer: the refusal
  // itself shows which port "pnpm dev" wanted.
  test(`without ${variable} the system wants port ${DEFAULT_PORTS[PORT_VARIABLES[variable]]}`, async ({ launch }) => {
    allowStarts(1);
    const part = PORT_VARIABLES[variable];
    const ports = { ...(await findFreePorts()), [part]: DEFAULT_PORTS[part] };

    await expectRefusal(launch, { ports, unsetPorts: [variable] }, DEFAULT_PORTS[part]);
  });
}

test('.env.example lists the defaults', ({ checkout }) => {
  const example = readFileSync(join(checkout.directory, '.env.example'), 'utf8').split('\n');

  for (const variable of VARIABLES) {
    expect(example).toContain(`${variable}=${DEFAULT_PORTS[PORT_VARIABLES[variable]]}`);
  }
  expect(example).toContain('COMPOSE_PROJECT_NAME=rms');
});
