import { leaveMark, readMark } from '../../support/database.js';
import { projectContainers } from '../../support/docker.js';
import { allowStarts, expect, test } from '../../support/fixtures.js';
import { NOTHING_LEFT, START_TIMEOUT_MS, STOP_TIMEOUT_MS } from '../../support/system.js';
import { StatusPage } from '../../support/status-page.js';
import { waitFor } from '../../support/waiting.js';

test.describe.configure({ mode: 'default' });

test('Ctrl+C stops everything, the page notices it, and the data is there after the next start', async ({
  launch,
  page,
}) => {
  allowStarts(2);
  const statusPage = new StatusPage(page);
  // The checkout has no installed dependencies and the database is empty: "pnpm dev" is the only command.
  const system = await launch();
  await system.waitUntilReady();
  await statusPage.open(system.statusPageUrl);
  await statusPage.expectState('working');
  leaveMark(system.databaseContainer, 'written before the stop');
  const volumes = system.volumes();
  expect(volumes).not.toEqual([]);

  system.pressCtrlC();
  await system.waitForExit(STOP_TIMEOUT_MS);

  expect(await system.leftovers()).toEqual(NOTHING_LEFT);
  expect(system.volumes()).toEqual(volumes);
  await statusPage.expectState('serverDown');

  const restarted = await launch({ project: system.project, ports: system.ports });
  await restarted.waitUntilReady();
  expect(readMark(restarted.databaseContainer)).toBe('written before the stop');
});

test('SIGTERM to "pnpm dev" alone stops everything and keeps the data', async ({ launch }) => {
  allowStarts(1);
  const system = await launch();
  await system.waitUntilReady();
  const volumes = system.volumes();
  expect(volumes).not.toEqual([]);

  system.terminate();
  await system.waitForExit(STOP_TIMEOUT_MS);

  expect(await system.leftovers()).toEqual(NOTHING_LEFT);
  expect(system.volumes()).toEqual(volumes);
});

test('Ctrl+C in the middle of a start leaves nothing behind', async ({ launch }) => {
  allowStarts(1);
  const system = await launch();
  await waitFor('the database container appears', START_TIMEOUT_MS, () => {
    if (system.hasExited) throw new Error(`"pnpm dev" has ended by itself:\n${system.output}`);
    return projectContainers(system.project).length > 0 ? true : undefined;
  });

  system.pressCtrlC();
  await system.waitForExit(STOP_TIMEOUT_MS);

  expect(await system.leftovers()).toEqual(NOTHING_LEFT);
});
