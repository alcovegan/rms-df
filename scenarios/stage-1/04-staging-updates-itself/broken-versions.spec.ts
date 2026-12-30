import { dumpStructure, query, queryFromOutside, readTables, type Tables } from '../../support/database.js';
import { docker, inspectContainers, projectContainers } from '../../support/docker.js';
import { mappingOf, textOf } from '../../support/json.js';
import { expect, LOGIN, PASSWORD, SHORT_START_SECONDS, type Stand, type StagingCommand, test } from '../../support/staging.js';
import { type StagingVersion, VERSION_LABEL } from '../../support/staging-images.js';
import { expectTimeInEveryLine } from '../../support/staging-log.js';
import { StatusPage } from '../../support/status-page.js';
import { waitFor } from '../../support/waiting.js';

/**
 * Versions that must not stay, and an update that is torn off in the middle. After each of them the earlier version works
 * with exactly the data it had.
 *
 * The scenarios share one stand, but none of them needs another one to have run before it.
 */
const SHORT_START = { STAGING_START_SECONDS: String(SHORT_START_SECONDS) };
/** A role belongs to the whole PostgreSQL: it stays there when the database is put back. */
const PERMISSION = 'scenario_permission';
const SLOW_MARK = 'scenario slow migration';
const SLOW_SECONDS = 20;
/** The script has to stop two programs and to copy the database first. */
const HALFWAY_TIMEOUT_MS = 90_000;
/** Whoever comes second must not wait for the first one. */
const LOCKED_ANSWER_MS = 10_000;
/** What the till sends and what is calculated from it goes on changing while nobody does anything. */
const CHANGES_BY_ITSELF = /till|shift|sale|cost|state|balance/;

const ENDS_AT_ONCE = "console.error('scenario: the server ends at once');\nprocess.exit(1);\n";
const HANGS = "console.log('scenario: the server hangs');\nsetInterval(() => {}, 1_000);\n";
/**
 * A migration that works, so the database has really changed by the time the program fails. `commit` is what makes it bad:
 * without it PostgreSQL itself would take everything back.
 */
const CHANGES_DATA = [
  "update rms.warehouses set name = name || ' (изменено)'",
  'create table rms.scenario_half (id int)',
  'commit',
  'begin',
];

test.describe.configure({ mode: 'default', timeout: 420_000 });

interface Kept {
  readonly structure: string;
  readonly tables: Tables;
  readonly databases: string;
  readonly script: string;
}

/** Everything that a version that has failed may not change. */
function readKept(stand: Stand): Kept {
  const container = stand.databaseContainer;
  return {
    structure: dumpStructure(container),
    tables: Object.fromEntries(Object.entries(readTables(container)).filter(([name]) => !CHANGES_BY_ITSELF.test(name))),
    databases: queryFromOutside(container, 'select datname from pg_database order by 1'),
    script: stand.scriptText(),
  };
}

/** The earlier version works with its own files, and nothing that was recorded has got lost or changed. */
async function expectBack(stand: Stand, kept: Kept, documentId: string): Promise<void> {
  await stand.expectHealthy();
  expect(await stand.recordedDocuments()).toContain(documentId);
  const now = readKept(stand);
  expect(Object.keys(now.tables), 'the migrations have their journal').toContain('drizzle.__drizzle_migrations');
  expect(now).toEqual(kept);
  // And people can go on.
  await stand.receiveGoods();
}

/** Brings the version up in vain. It is not tried again until somebody asks for it. */
async function expectRefused(stand: Stand, version: StagingVersion): Promise<void> {
  const { documentId } = await stand.receiveGoods();
  const kept = readKept(stand);

  const result = await stand.withSettings(SHORT_START, () => stand.run('update'));

  expect(result.exitCode, result.output).toBe(1);
  expectTimeInEveryLine(result);
  await expectBack(stand, kept, documentId);
  await expectRemembered(stand, version);
}

async function expectRemembered(stand: Stand, version: StagingVersion): Promise<void> {
  const status = await stand.run('status');
  expect(status.exitCode, status.output).toBe(0);
  const failed = status.output.split('\n').filter((line) => line.includes(version.number.slice(0, 7)));
  expect(failed, `the failed version and the reason in one line:\n${status.output}`).toHaveLength(1);
  expect(failed[0]?.replace(version.number, '').length, 'there is a reason').toBeGreaterThan(20);

  const before = stand.containers();
  const minuteLater = await stand.run('update');
  expect(minuteLater.exitCode, minuteLater.output).toBe(0);
  expect(stand.containers(), 'the timer does not try it every minute').toEqual(before);
}

/** Waits for the moment while the script is at work. */
async function waitDuring(command: StagingCommand, what: string, isNow: () => boolean): Promise<void> {
  await waitFor(what, HALFWAY_TIMEOUT_MS, () => {
    if (command.hasExited) throw new Error(`The script has ended before: ${what}\n${command.output}`);
    try {
      return isNow() || undefined;
    } catch {
      // A container that is just being replaced can be asked for nothing.
      return undefined;
    }
  });
}

function isMigrationAsleep(stand: Stand): boolean {
  const sql = `select count(*) from pg_stat_activity where state = 'active' and query like '%${SLOW_MARK}%' and pid <> pg_backend_pid()`;
  return queryFromOutside(stand.databaseContainer, sql) === '1';
}

test('a migration breaks after it has changed data; when the reason is gone, "update --again" tries the version once more', async ({ stand }) => {
  const version = await stand.workshop.publish({
    migration: [
      ...CHANGES_DATA,
      `do $$ begin if not exists (select from pg_roles where rolname = '${PERMISSION}') then raise exception 'scenario: not yet'; end if; end $$`,
    ],
  });

  await expectRefused(stand, version);

  queryFromOutside(stand.databaseContainer, `create role ${PERMISSION}`);
  await stand.update(version, '--again');
  expect(query(stand.databaseContainer, "select to_regclass('rms.scenario_half') is not null")).toBe('t');
  query(stand.databaseContainer, 'drop table rms.scenario_half');
});

test('a server that ends at once does not stay, although its migration has worked', async ({ stand }) => {
  await expectRefused(stand, await stand.workshop.publish({ migration: CHANGES_DATA, server: ENDS_AT_ONCE }));
});

test('a version that says it is another one does not stay', async ({ stand }) => {
  const version = await stand.workshop.publish({ migration: CHANGES_DATA, serverVariables: { RMS_VERSION: 'f'.repeat(40) } });

  await expectRefused(stand, version);
});

test('the power fails while a server that hangs is being waited for: the next call goes back first, then tries it once more', async ({ stand }) => {
  const { documentId } = await stand.receiveGoods();
  const kept = readKept(stand);
  const version = await stand.workshop.publish({ migration: CHANGES_DATA, server: HANGS });
  const isNewServer = () => {
    const { Config, State } = stand.inspect('server');
    return textOf(mappingOf(mappingOf(Config)['Labels'])[VERSION_LABEL]) === version.label && mappingOf(State)['Running'] === true;
  };

  const torn = stand.start('update');
  try {
    await waitDuring(torn, 'the new server is started', isNewServer);
  } finally {
    torn.kill();
  }
  const running = inspectContainers(projectContainers(stand.project)).filter(({ State }) => mappingOf(State)['Running'] === true);
  docker('kill', ...running.map(({ Id }) => textOf(Id)));

  const next = await stand.withSettings(SHORT_START, () => stand.run('update'));

  expect(next.exitCode, next.output).toBe(1);
  await expectBack(stand, kept, documentId);
  await expectRemembered(stand, version);
});

test('a "reset" that was killed halfway is finished by the next call of the timer', async ({ stand }) => {
  const { documentId } = await stand.receiveGoods();

  const torn = stand.start('reset');
  try {
    await waitDuring(torn, 'the server is stopped', () => !stand.runningServices().includes('server'));
  } finally {
    torn.kill();
  }
  const next = await stand.run('update');

  expect(next.exitCode, next.output).toBe(0);
  await stand.expectHealthy();
  expect(await stand.recordedDocuments()).not.toContain(documentId);
  // There is a group again, so people can go on.
  await stand.receiveGoods();
});

test.describe('during an update', () => {
  test.use({ httpCredentials: { username: LOGIN, password: PASSWORD } });

  test('the page stays, a second call changes nothing, and a killed update is finished by the next one', async ({ page, stand }) => {
    const { documentId } = await stand.receiveGoods();
    const databases = readKept(stand).databases;
    // Somebody has made the training group their own. That is no reason to refuse a version.
    query(stand.databaseContainer, "update rms.venues set name = 'Наше кафе' where id = (select min(id::text) from rms.venues)::uuid");
    const version = await stand.workshop.publish({
      migration: ['create table rms.scenario_once (id int)', 'commit', 'begin', `select pg_sleep(${SLOW_SECONDS}) /* ${SLOW_MARK} */`],
    });
    const statusPage = new StatusPage(page);
    await statusPage.open(`${stand.url}/system`);
    await statusPage.expectState('working');
    await statusPage.markAsLoadedOnce();

    const torn = stand.start('update');
    try {
      await waitDuring(torn, 'the migration is halfway', () => isMigrationAsleep(stand));
      const before = stand.containers();

      const startedAt = Date.now();
      expect((await stand.run('update')).exitCode, 'the timer comes again').toBe(0);
      for (const command of ['reset', 'stop', 'start']) {
        const { exitCode, output } = await stand.run(command);
        expect(exitCode, `${command}: ${output}`).toBe(1);
      }
      expect(Date.now() - startedAt).toBeLessThan(LOCKED_ANSWER_MS);
      const status = await stand.run('status');
      expect(status.output, 'who asks for the state gets it, also now').toContain(stand.current.number.slice(0, 7));
      expect(stand.containers()).toEqual(before);

      expect((await stand.ask('/')).status, 'the page itself is there').toBe(200);
      await statusPage.expectState('serverDown');
      expect(isMigrationAsleep(stand), 'all of this was during the update').toBe(true);
    } finally {
      torn.kill();
    }

    // Only the script is dead. The migration it has started may still be at work.
    await stand.update(version);

    expect(await stand.recordedDocuments()).toContain(documentId);
    expect(query(stand.databaseContainer, "select count(*) from rms.venues where name = 'Наше кафе'")).toBe('1');
    expect(queryFromOutside(stand.databaseContainer, 'select datname from pg_database order by 1')).toBe(databases);
    await statusPage.expectState('working');
    await expect(page.locator(`[title*="${version.number}"]`)).toBeVisible();
    await statusPage.expectNotReloaded();
  });
});
