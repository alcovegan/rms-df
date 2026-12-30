import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'yaml';

import { run } from '../../support/commands.js';
import { expect, test } from '../../support/fixtures.js';
import { type Mapping, mappingOf, textOf } from '../../support/json.js';

/** What can be seen in the files without starting anything. */
const STAGING = 'deploy/staging';
const DOCUMENT = 'docs/staging.md';
const DIGEST = /@sha256:[0-9a-f]{64}$/;
/** Addresses that mean "this machine" and "every address of this machine". */
const HARMLESS_ADDRESSES = new Set(['127.0.0.1', '0.0.0.0', '127.0.0.0']);
const MINUTE = /^(\*-\*-\* \*:\*(:00)?|\*:\*(:00)?|\*:0\/1(:00)?|minutely)$/;

test.describe.configure({ mode: 'default' });

function read(directory: string, path: string): string {
  return readFileSync(join(directory, path), 'utf8');
}

function readCompose(directory: string, path: string): Mapping {
  return mappingOf(parse(read(directory, path), { merge: true }));
}

function database(compose: Mapping): Mapping {
  return mappingOf(mappingOf(compose['services'])['database']);
}

/** Everything that this ticket makes public. */
function publicFiles(directory: string): string[] {
  const folder = readdirSync(join(directory, STAGING), { recursive: true, encoding: 'utf8' }).map((file) => join(STAGING, file));
  return ['Dockerfile', '.dockerignore', DOCUMENT, '.github/workflows/staging.yml', ...folder.filter((file) => statSync(join(directory, file)).isFile())];
}

test('every image comes by its digest, so the same commit always gives the same image', async ({ checkout }) => {
  const dockerfile = read(checkout.directory, 'Dockerfile');
  const stages = [...dockerfile.matchAll(/^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/gim)];
  const names = new Set(stages.map(([, , name]) => name));
  const copied = [...dockerfile.matchAll(/--from=(\S+)/g)].map(([, source = '']) => source);
  const images = [...stages.map(([, image = '']) => image), ...copied].filter((image) => !names.has(image) && !/^\d+$/.test(image));
  const services = Object.values(mappingOf(readCompose(checkout.directory, `${STAGING}/compose.yaml`)['services'])).map(mappingOf);
  // The image of RMS itself is named by the script.
  const others = services.map(({ image }) => textOf(image)).filter((image) => !image.includes('$'));

  expect(images).not.toEqual([]);
  expect([...images, ...others].filter((image) => !DIGEST.test(image))).toEqual([]);
});

test('the database is the same as in development, with the same order of Russian names', async ({ checkout }) => {
  const development = database(readCompose(checkout.directory, 'compose.yaml'));
  const staging = database(readCompose(checkout.directory, `${STAGING}/compose.yaml`));
  const sorting = (service: Mapping) => /POSTGRES_INITDB_ARGS[^a-z-]+(--[^",]+)/.exec(JSON.stringify(service['environment']))?.[1];

  expect(staging['image']).toBe(development['image']);
  expect(sorting(staging)).toBe(sorting(development));
  expect(sorting(development)).toContain('ru-RU');
});

test('the script can be started and has no mistakes that bash itself can see', async ({ checkout }) => {
  const script = join(checkout.directory, STAGING, 'staging.sh');

  const { exitCode, output } = await run('bash', ['-n', script]);

  expect(exitCode, output).toBe(0);
  expect(statSync(script).mode & 0o100).toBe(0o100);
});

test('the timer calls "staging.sh update" every minute', async ({ checkout }) => {
  const service = read(checkout.directory, `${STAGING}/rms-staging.service`);
  const timer = read(checkout.directory, `${STAGING}/rms-staging.timer`);
  const [, calendar] = /^OnCalendar=(.+)$/m.exec(timer) ?? [];
  const [, pause] = /^OnUnit(?:Active|Inactive)Sec=(.+)$/m.exec(timer) ?? [];

  expect(service).toMatch(/^ExecStart=.*staging\.sh update$/m);
  expect(service).toMatch(/^Type=oneshot$/m);
  expect(MINUTE.test(calendar ?? '') || /^(1 ?min|1m|60s?)$/.test(pause ?? ''), timer).toBe(true);
  expect(timer).toMatch(/^WantedBy=timers\.target$/m);
});

test('nothing private is published: no address of a machine, no hash, no key', async ({ checkout }) => {
  for (const file of publicFiles(checkout.directory)) {
    expect(existsSync(join(checkout.directory, file)), file).toBe(true);
    const text = read(checkout.directory, file);
    const addresses = [...text.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)].map(([address]) => address);
    expect(addresses.filter((address) => !HARMLESS_ADDRESSES.has(address)), file).toEqual([]);
    expect(text, `${file}: a hash of a password`).not.toMatch(/\$2[abxy]\$\d\d\$[./A-Za-z0-9]{53}/);
    expect(text, `${file}: a private key`).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY/);
  }
});

test('the document says how to use every command and every setting', async ({ checkout }) => {
  const text = read(checkout.directory, DOCUMENT);

  for (const command of ['update', 'update --again', 'reset', 'status', 'stop', 'start']) expect(text).toContain(`staging.sh ${command}`);
  for (const setting of [
    'STAGING_IMAGE',
    'STAGING_PORT',
    'STAGING_PROJECT',
    'STAGING_LOGIN',
    'STAGING_PASSWORD_HASH',
    'STAGING_MIN_FREE_GB',
    'STAGING_START_SECONDS',
    'DATABASE_OWNER_PASSWORD',
    'DATABASE_APP_PASSWORD',
  ]) {
    expect(text).toContain(setting);
  }
});
