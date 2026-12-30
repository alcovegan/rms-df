import { chmodSync } from 'node:fs';

import { lines } from '../../support/commands.js';
import { leaveMark, query, readRows } from '../../support/database.js';
import { docker, inspectContainers, projectContainers } from '../../support/docker.js';
import { type Mapping, mappingOf, textOf } from '../../support/json.js';
import { isPortFree } from '../../support/ports.js';
import { type AskOptions, expect, LOGIN, PASSWORD, SERVICES, type SharedStand, type Stand, test } from '../../support/staging.js';
import { DECOY } from '../../support/staging-images.js';
import { expectTimeInEveryLine } from '../../support/staging-log.js';
import { StatusPage } from '../../support/status-page.js';
import { waitFor } from '../../support/waiting.js';

/**
 * The real image, the real `staging.sh` and a registry on this machine. Everything that goes right is here, everything
 * that goes wrong is in `broken-versions.spec.ts`.
 *
 * Scenarios that only look share one stand. A scenario that changes a version or the data gets a new one, so none of them
 * depends on what another one has left.
 */
const MIGRATIONS = 'drizzle.__drizzle_migrations';
const GIB = 1024 ** 3;
const MOST_MEMORY = 2 * GIB;
const A_YEAR_IN_SECONDS = 31_536_000;
const NEVER_ENOUGH_GB = '1000000';
const RESTART_TIMEOUT_MS = 60_000;
/** The first question to the till comes soon after the start. */
const FIRST_SHIFT_TIMEOUT_MS = 60_000;
/** The timer calls the script every minute, so a silent registry may not hold it for longer. */
const SILENT_REGISTRY_TIMEOUT_MS = 60_000;
/** Everything PostgreSQL needs to take over its folder and to become an ordinary user. */
const RIGHTS_OF_DATABASE = ['CHOWN', 'DAC_OVERRIDE', 'DAC_READ_SEARCH', 'FOWNER', 'SETGID', 'SETUID'];

test.describe.configure({ mode: 'default', timeout: 300_000 });

function migrationCount(stand: Stand): number {
  return Number(query(stand.databaseContainer, `select count(*) from ${MIGRATIONS}`));
}

function databases(stand: Stand): string {
  return query(stand.databaseContainer, 'select datname from pg_database order by 1');
}

test('the first call in an empty folder brings up everything: the database, the training group and the till', async ({ sharedStand: stand }) => {
  const { exitCode, output } = stand.installation;
  expect(exitCode, output).toBe(0);
  expectTimeInEveryLine(stand.installation);

  await stand.expectHealthy();
  expect((await stand.api.users()).length).toBeGreaterThan(0);
  expect((await stand.api.warehouses()).length).toBeGreaterThan(0);
  await waitFor('RMS shows the shift that the training till starts with', FIRST_SHIFT_TIMEOUT_MS, async () => {
    const { text } = await stand.ask('/api/shifts');
    return /"number":/.test(text) || undefined;
  });
});

test.describe('the common password', () => {
  const closed: Record<string, AskOptions> = {
    'no password': { isAnonymous: true },
    'a wrong password': { password: 'wrong' },
    'a wrong login': { login: 'admin' },
  };
  const paths = ['/', '/stock', '/index.html', '/api/system/status', '/api/system/version', '/api/nothing', '/nothing', '/robots.txt', '/.env'];

  for (const [what, options] of Object.entries(closed)) {
    test(`${what}: nothing opens`, async ({ sharedStand: stand }) => {
      // Every wrong password costs the machine a while, so two addresses have to do for those.
      for (const path of options.isAnonymous ? [...paths, await assetPath(stand)] : ['/', '/api/system/status']) {
        const { status, headers, text } = await stand.ask(path, options);
        expect(status, path).toBe(401);
        expect(headers.get('www-authenticate'), path).toMatch(/^Basic\b/);
        expect(headers.get('x-robots-tag'), path).toContain('noindex');
        expect(text, path).not.toMatch(/databaseTime|"version"|<div id="root">/);
      }
    });
  }

  test('nothing can be written without it', async ({ sharedStand: stand }) => {
    expect((await stand.ask('/api/goods-receipts', { method: 'POST', isAnonymous: true })).status).toBe(401);
  });

  test('with it everything opens, and no search engine may remember it', async ({ sharedStand: stand }) => {
    for (const path of ['/', '/stock', '/api/system/status', await assetPath(stand)]) {
      const { status, headers } = await stand.ask(path);
      expect(status, path).toBe(200);
      expect(headers.get('x-robots-tag'), path).toContain('noindex');
    }
  });

  test.describe('in a browser', () => {
    test.use({ httpCredentials: { username: LOGIN, password: PASSWORD }, timezoneId: 'Europe/Moscow' });

    test('a person sees the page, and on it the number of the version', async ({ page, sharedStand: stand }) => {
      const statusPage = new StatusPage(page);
      await statusPage.open(`${stand.url}/system`);

      await statusPage.expectState('working');
      await expect(page.locator(`[title*="${stand.current.number}"]`)).toContainText(`Версия ${stand.current.number.slice(0, 7)}`);
      await test.info().attach('page', { body: await page.screenshot(), contentType: 'image/png' });
    });
  });
});

/** One of the files whose name has a hash in it. */
async function assetPath(stand: Pick<SharedStand, 'ask'>): Promise<string> {
  const [, path] = /(?:src|href)="(\/assets\/[^"]+)"/.exec((await stand.ask('/')).text) ?? [];
  if (!path) throw new Error('The page names no file in /assets/');
  return path;
}

test.describe('addresses', () => {
  test('a page opens at its own address, and the browser asks for it anew every time', async ({ sharedStand: stand }) => {
    for (const path of ['/', '/stock', '/purchases/new']) {
      const { status, headers, text } = await stand.ask(path);
      expect(status, path).toBe(200);
      expect(headers.get('content-type'), path).toContain('text/html');
      expect(text, path).toContain('<div id="root">');
      expect(headers.get('cache-control'), path).toMatch(/no-cache|no-store|max-age=0/);
    }
  });

  test('files with a hash in the name are kept for a year', async ({ sharedStand: stand }) => {
    const { headers } = await stand.ask(await assetPath(stand));

    const [, seconds] = /max-age=(\d+)/.exec(headers.get('cache-control') ?? '') ?? [];
    expect(Number(seconds)).toBeGreaterThanOrEqual(A_YEAR_IN_SECONDS);
  });

  test('a file of an older version is not replaced by a page that would then be kept for a year', async ({ sharedStand: stand }) => {
    const { status, headers } = await stand.ask('/assets/index-0ld0ld0l.js');

    const isKept = /max-age=[1-9]/.test(headers.get('cache-control') ?? '');
    expect({ status, isKept }).not.toEqual({ status: 200, isKept: true });
  });

  test('an unknown address of the API stays an answer of the API', async ({ sharedStand: stand }) => {
    const { status, headers, text } = await stand.ask('/api/nothing/here');

    expect(status).toBe(404);
    expect(headers.get('content-type')).toContain('application/json');
    expect(JSON.parse(text)).toEqual({ error: 'not_found' });
  });
});

test.describe('containers', () => {
  function configOf(container: Mapping): { readonly name: string; readonly config: Mapping; readonly host: Mapping } {
    return { name: textOf(container['Name']), config: mappingOf(container['Config']), host: mappingOf(container['HostConfig']) };
  }
  const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
  const environmentOf = (config: Mapping): string[] => list(config['Env']);

  test('only the web part can be reached, and only from this machine', async ({ sharedStand: stand }) => {
    const published = projectContainers(stand.project).flatMap((container) => lines(docker('port', container)));

    expect(published.map((line) => line.replace(/^.* -> /, ''))).toEqual([`127.0.0.1:${stand.port}`]);
    expect(docker('port', textOf(stand.inspect('web')['Id']))).not.toBe('');
  });

  test('every container has its limits', async ({ sharedStand: stand }) => {
    const containers = inspectContainers(projectContainers(stand.project)).map(configOf);
    expect(containers.length).toBeGreaterThanOrEqual(SERVICES.length);

    for (const { name, host } of containers) {
      expect.soft(Number(host['Memory']), `${name}: memory`).toBeGreaterThan(0);
      expect.soft(Number(host['PidsLimit']), `${name}: processes`).toBeGreaterThan(0);
      expect.soft(host['ReadonlyRootfs'], `${name}: read-only files`).toBe(true);
      expect.soft(host['Privileged'], `${name}: privileged`).toBe(false);
      expect.soft(list(host['CapDrop']), `${name}: rights that are taken away`).toEqual(['ALL']);
      expect.soft(list(host['SecurityOpt']).join(' '), name).toMatch(/no-new-privileges(?!:false)/);
      expect.soft(host['NetworkMode'], `${name}: network`).not.toBe('host');
      expect.soft(JSON.stringify([host['Binds'], host['Mounts']]), `${name}: folders of the machine`).not.toContain('docker.sock');
      expect.soft(mappingOf(host['LogConfig']), `${name}: journal`).toMatchObject({ Config: { 'max-size': '10m', 'max-file': '3' } });
    }
    const memory = SERVICES.map((service) => Number(configOf(stand.inspect(service)).host['Memory']));
    expect(memory.reduce((sum, one) => sum + one, 0)).toBeLessThanOrEqual(MOST_MEMORY);
    for (const service of SERVICES) {
      const { host } = configOf(stand.inspect(service));
      const allowed = service === 'database' ? RIGHTS_OF_DATABASE : [];
      const added = list(host['CapAdd']).map((right) => right.replace(/^CAP_/, ''));
      expect.soft(added.filter((right) => !allowed.includes(right)), `${service}: rights that are given back`).toEqual([]);
      expect.soft(mappingOf(host['RestartPolicy'])['Name'], `${service}: after a restart of the machine`).toBe('unless-stopped');
    }
  });

  test('no program works as root', async ({ sharedStand: stand }) => {
    for (const service of SERVICES) {
      const processes = lines(docker('top', textOf(stand.inspect(service)['Id']), '-eo', 'pid,uid,comm')).slice(1);
      // The health check of the database begins a process of its own from time to time.
      const own = service === 'database' ? processes.filter((line) => line.includes('postgres')) : processes;
      expect(own, service).not.toEqual([]);
      expect(own.filter((line) => /^\d+\s+0\s/.test(line)), service).toEqual([]);
    }
  });

  test('each program knows only what it needs', async ({ sharedStand: stand }) => {
    const { owner, app, hash } = stand.secrets;
    const environments = Object.fromEntries(SERVICES.map((service) => [service, environmentOf(configOf(stand.inspect(service)).config)]));
    const knows = (secret: string) =>
      SERVICES.filter((service) => environments[service]?.some((line) => line.includes(secret) || line.includes(encodeURIComponent(secret))));

    expect(knows(owner), 'the password of the owner of the database').toEqual(['database']);
    expect(knows(app), 'the password of the server').toEqual(['server']);
    expect(knows(hash).filter((service) => service !== 'web'), 'the hash of the common password').toEqual([]);
    expect(environments['till']?.filter((line) => /^(DATABASE|POSTGRES|PG)/.test(line))).toEqual([]);
    expect(environments['web']?.filter((line) => /^(DATABASE|POSTGRES|PG|TILL|TRAINING_TILL)/.test(line))).toEqual([]);
  });

  test('the image holds no secrets and no tools of a developer', async ({ sharedStand: stand }) => {
    const { imageFiles, image } = stand.workshop;

    expect(imageFiles.filter((file) => file.includes(DECOY) || /(^|\/)\.env(\.local)?$/.test(file))).toEqual([]);
    expect(imageFiles.filter((file) => /(^|\/)\.git\/config$/.test(file))).toEqual([]);
    expect(imageFiles.filter((file) => /node_modules\/(@playwright\/test|vitest|typescript|oxlint|vite)\/package\.json$/.test(file))).toEqual([]);
    expect(docker('image', 'inspect', '--format', '{{.Config.User}}', image)).not.toMatch(/^(|0|root)(:.*)?$/);
  });

  test('a program that ends comes back by itself', async ({ sharedStand: stand }) => {
    const server = textOf(stand.inspect('server')['Id']);
    const startedAt = () => docker('inspect', '--format', '{{.State.StartedAt}}', server);
    const before = startedAt();

    docker('exec', server, 'node', '-e', "process.kill(1, 'SIGTERM')");

    await waitFor('the server has started again and answers', RESTART_TIMEOUT_MS, async () => {
      return (startedAt() !== before && (await stand.ask('/api/system/status')).status === 200) || undefined;
    });
    await stand.expectHealthy();
  });
});

test.describe('settings and usage', () => {
  test('nothing new: one line at most, and no container is touched', async ({ sharedStand: stand }) => {
    const before = stand.containers();

    const { exitCode, output } = await stand.run('update');

    expect(exitCode, output).toBe(0);
    expect(lines(output).length).toBeLessThanOrEqual(1);
    expect(stand.containers()).toEqual(before);
  });

  test('settings that others can read are refused', async ({ sharedStand: stand }) => {
    const before = stand.containers();
    try {
      chmodSync(stand.settingsFile, 0o604);
      const { exitCode, output } = await stand.run('update');

      expect(exitCode, output).not.toBe(0);
      expect(output).toContain('staging.env');
    } finally {
      stand.writeSettings();
    }
    expect(stand.containers()).toEqual(before);
  });

  for (const name of ['STAGING_PASSWORD_HASH', 'DATABASE_OWNER_PASSWORD', 'DATABASE_APP_PASSWORD']) {
    test(`without ${name} it does nothing and names the setting`, async ({ sharedStand: stand }) => {
      const before = stand.containers();

      const { exitCode, output } = await stand.withSettings({ [name]: undefined }, () => stand.run('update'));

      expect(exitCode, output).not.toBe(0);
      expect(output).toContain(name);
      expect(stand.containers()).toEqual(before);
    });
  }

  test('an unknown command gets the usage in Russian and exit code 2', async ({ sharedStand: stand }) => {
    const before = stand.containers();

    for (const args of [[], ['deploy'], ['update', '--force']]) {
      const { exitCode, output } = await stand.run(...args);
      expect(exitCode, `${args.join(' ')}: ${output}`).toBe(2);
      for (const command of ['update', 'reset', 'status', 'stop', 'start']) expect(output).toContain(command);
      expect(output).toMatch(/[а-яё]{4}/i);
    }
    expect(stand.containers()).toEqual(before);
  });
});

test('a new version comes with its migrations and its files, and what people have recorded stays', async ({ stand }) => {
  const earlier = stand.current;
  const receipt = await stand.receiveGoods();
  const migrations = migrationCount(stand);
  const databasesBefore = databases(stand);
  // As if the group had been made by a version that did not know this price yet.
  const prices = readRows(stand.databaseContainer, 'rms.agreed_prices').length;
  query(stand.databaseContainer, 'delete from rms.agreed_prices where id = (select max(id::text) from rms.agreed_prices)::uuid');
  const version = await stand.publish({ migration: ['create table rms.scenario_new (id int)', 'insert into rms.scenario_new values (1)'] });

  const result = await stand.run('update');

  expect(result.exitCode, result.output).toBe(0);
  expectTimeInEveryLine(result);
  stand.current = version;
  await stand.expectHealthy();
  expect(await stand.recordedDocuments()).toContain(receipt.documentId);
  expect(migrationCount(stand)).toBe(migrations + 1);
  expect(readRows(stand.databaseContainer, 'rms.scenario_new')).toHaveLength(1);
  expect(readRows(stand.databaseContainer, 'rms.agreed_prices')).toHaveLength(prices);
  expect(databases(stand), 'the copy of the database is gone').toBe(databasesBefore);

  expect(stand.release(version)).toMatchObject(version.files);
  expect(stand.scriptText(), 'the next call is made by the script of the new version').toBe(version.files['staging.sh']);
  expect(stand.isScriptExecutable()).toBe(true);

  const status = await stand.run('status');
  expect(status.exitCode, status.output).toBe(0);
  expect(status.output).toContain(version.number.slice(0, 7));
  expect(status.output, 'the previous version').toContain(earlier.number.slice(0, 7));
});

test('with a full disk or a silent registry the old version works on, and later the new one comes all the same', async ({ stand }) => {
  const foreign = await stand.workshop.leaveForeignImages(stand.repository);
  // Two versions more than the first one, so that there is an image to throw away.
  await stand.update(await stand.publish());
  const previous = stand.current;
  const version = await stand.publish();
  const before = stand.containers();

  const withFullDisk = await stand.withSettings({ STAGING_MIN_FREE_GB: NEVER_ENOUGH_GB }, () => stand.run('update'));
  expect(withFullDisk.exitCode, withFullDisk.output).toBe(1);
  expect(stand.imageDigests(), 'nothing is downloaded').not.toContain(version.digest);
  expect(stand.containers()).toEqual(before);

  const startedAt = Date.now();
  const withoutRegistry = await stand.workshop.whileRegistryIsSilent(() => stand.run('update'));
  expect(withoutRegistry.exitCode, withoutRegistry.output).toBe(1);
  expect(Date.now() - startedAt).toBeLessThan(SILENT_REGISTRY_TIMEOUT_MS);
  expect(stand.containers()).toEqual(before);
  await stand.expectHealthy();

  await stand.update(version);

  expect(stand.imageDigests(), 'the images of the current and of the previous version').toEqual([previous.digest, version.digest].toSorted());
  for (const name of foreign) expect(docker('image', 'ls', '--quiet', name), `${name} is none of its business`).not.toBe('');
});

test('after "stop" nothing works until "start", and nothing is lost', async ({ stand }) => {
  const receipt = await stand.receiveGoods();

  const stopped = await stand.run('stop');
  expect(stopped.exitCode, stopped.output).toBe(0);
  expectTimeInEveryLine(stopped);
  expect(stand.runningServices()).toEqual([]);
  expect(await isPortFree(stand.port)).toBe(true);
  expect((await stand.run('status')).exitCode, 'not everything is healthy').not.toBe(0);

  const minuteLater = await stand.run('update');
  expect(minuteLater.exitCode, minuteLater.output).toBe(0);
  expect(stand.runningServices(), 'the timer does not start what a person has stopped').toEqual([]);

  const started = await stand.run('start');
  expect(started.exitCode, started.output).toBe(0);
  await stand.expectHealthy();
  expect(await stand.recordedDocuments()).toContain(receipt.documentId);
});

test('"reset" makes the training data anew and keeps the version', async ({ stand }) => {
  const receipt = await stand.receiveGoods();
  const tillBefore = mappingOf(stand.inspect('till')['State'])['StartedAt'];
  leaveMark(stand.databaseContainer, 'from before the reset');

  const result = await stand.run('reset');

  expect(result.exitCode, result.output).toBe(0);
  expectTimeInEveryLine(result);
  await stand.expectHealthy();
  expect(await stand.recordedDocuments()).not.toContain(receipt.documentId);
  expect(query(stand.databaseContainer, "select count(*) from pg_namespace where nspname = 'scenario_probe'"), 'the database is a new one').toBe('0');
  expect(migrationCount(stand), 'all migrations of this version').toBe(stand.current.migrations);
  expect((await stand.api.users()).length).toBeGreaterThan(0);
  expect(mappingOf(stand.inspect('till')['State'])['StartedAt'], 'the till has forgotten its sales too').not.toBe(tillBefore);
});
