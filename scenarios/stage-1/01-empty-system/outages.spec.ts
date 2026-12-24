import { docker } from '../../support/docker.js';
import { expect, shareSystem, test } from '../../support/fixtures.js';
import { listenersOf } from '../../support/ports.js';
import { sendSignal } from '../../support/processes.js';
import { databaseTimeOf, requestStatus, waitForStatus } from '../../support/status-api.js';
import { StatusPage } from '../../support/status-page.js';

/** Real outages of a real system. Every scenario repairs what it has broken, also when it fails. */
const MAX_OUTAGE_ANSWER_MS = 5_000;
const RECOVERY_TIMEOUT_MS = 30_000;
/** More than a usual connection pool holds, so that waiting for a free connection is limited in time as well. */
const PARALLEL_REQUESTS = 15;
/** The page has to give up on a silent server first, and only then it can say so. */
const SILENT_SERVER_TIMEOUT_MS = 20_000;
const DATABASE_DOWN = { status: 503, body: { error: 'database_unavailable' } };

test.describe.configure({ mode: 'default', timeout: 150_000 });

const runningSystem = shareSystem();

test('the page reports a stopped database and recovers after its start, with the same server and no reload', async ({
  page,
}) => {
  const system = runningSystem();
  const statusPage = new StatusPage(page);
  const serverBefore = await listenersOf(system.ports.server);
  const timeBefore = databaseTimeOf(await requestStatus(system.statusUrl));
  await statusPage.open(system.statusPageUrl);
  await statusPage.expectState('working');
  await statusPage.markAsLoadedOnce();
  await test.info().attach('before', { body: await page.screenshot(), contentType: 'image/png' });

  try {
    docker('stop', system.databaseContainer);
    await waitForStatus(system.statusUrl, 503, MAX_OUTAGE_ANSWER_MS);
    await statusPage.expectState('databaseDown');
    await statusPage.expectAdvice();
    await test.info().attach('database stopped', { body: await page.screenshot(), contentType: 'image/png' });
  } finally {
    docker('start', system.databaseContainer);
  }

  const recovered = await waitForStatus(system.statusUrl, 200, RECOVERY_TIMEOUT_MS);
  await statusPage.expectState('working');
  await statusPage.expectNotReloaded();
  expect(databaseTimeOf(recovered)).toBeGreaterThan(timeBefore);
  expect(await statusPage.shownTime()).toBeGreaterThan(timeBefore);
  expect(await listenersOf(system.ports.server), 'the same server process').toEqual(serverBefore);
  expect(system.hasExited, '"pnpm dev" keeps running').toBe(false);
});

test('a page opened while the database is stopped reports it at once', async ({ page }) => {
  const system = runningSystem();
  const statusPage = new StatusPage(page);

  try {
    docker('stop', system.databaseContainer);
    await waitForStatus(system.statusUrl, 503, MAX_OUTAGE_ANSWER_MS);
    await statusPage.open(system.statusPageUrl);
    await statusPage.expectState('databaseDown');
  } finally {
    docker('start', system.databaseContainer);
  }

  await waitForStatus(system.statusUrl, 200, RECOVERY_TIMEOUT_MS);
  await statusPage.expectState('working');
});

test('the API answers 503 within 5 seconds while the database is stopped', async () => {
  const system = runningSystem();

  try {
    docker('stop', system.databaseContainer);
    const answer = await requestStatus(system.statusUrl);

    expect(answer).toMatchObject(DATABASE_DOWN);
    expect(answer.durationMs).toBeLessThan(MAX_OUTAGE_ANSWER_MS);
  } finally {
    docker('start', system.databaseContainer);
  }

  await waitForStatus(system.statusUrl, 200, RECOVERY_TIMEOUT_MS);
});

test('the API answers 503 within 5 seconds even if the database accepts connections but hangs', async () => {
  const system = runningSystem();

  try {
    docker('pause', system.databaseContainer);
    const first = await requestStatus(system.statusUrl);
    const parallel = await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, () => requestStatus(system.statusUrl)));

    for (const answer of [first, ...parallel]) {
      expect(answer).toMatchObject(DATABASE_DOWN);
      expect(answer.durationMs).toBeLessThan(MAX_OUTAGE_ANSWER_MS);
    }
  } finally {
    docker('unpause', system.databaseContainer);
  }

  await waitForStatus(system.statusUrl, 200, RECOVERY_TIMEOUT_MS);
});

test('the page reports a server that has stopped responding and recovers together with it', async ({ page }) => {
  const system = runningSystem();
  const statusPage = new StatusPage(page);
  const servers = await listenersOf(system.ports.server);
  const ownPids = system.processes().map(({ pid }) => pid);
  expect(ownPids, 'only processes of this system may be frozen').toEqual(expect.arrayContaining(servers));
  await statusPage.open(system.statusPageUrl);
  await statusPage.expectState('working');
  await statusPage.markAsLoadedOnce();

  try {
    for (const pid of servers) sendSignal(pid, 'SIGSTOP');
    await statusPage.expectState('serverDown', SILENT_SERVER_TIMEOUT_MS);
    await statusPage.expectAdvice();
  } finally {
    for (const pid of servers) sendSignal(pid, 'SIGCONT');
  }

  await waitForStatus(system.statusUrl, 200, RECOVERY_TIMEOUT_MS);
  await statusPage.expectState('working');
  await statusPage.expectNotReloaded();
});
