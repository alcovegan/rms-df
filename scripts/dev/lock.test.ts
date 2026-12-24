import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { afterAll, expect, test } from 'vitest';

import { takeLock } from './lock.ts';

const runFile = promisify(execFile);
const project = `rms-unit-${randomUUID()}`;

/** Program that takes the lock at the given moment, reports the result and holds the lock for a while. */
const CONTENDER = `
  const { takeLock } = await import(${JSON.stringify(new URL('lock.ts', import.meta.url).href)});
  const [startAt, project, holdMs] = process.argv.slice(1);
  while (Date.now() < Number(startAt)) {}
  try { takeLock(project); console.log('taken'); await new Promise((done) => setTimeout(done, Number(holdMs))); }
  catch { console.log('refused'); }`;

function contend(startAt: number, holdMs: number): string[] {
  return ['--input-type=module', '--eval', CONTENDER, String(startAt), project, String(holdMs)];
}

afterAll(() => {
  for (const file of readdirSync(tmpdir())) {
    if (file.startsWith(`rms-dev-${project}`)) rmSync(join(tmpdir(), file), { force: true });
  }
});

test('the second start is refused and hears which process is the first', () => {
  const release = takeLock(project);

  expect(() => takeLock(project)).toThrow(new RegExp(`уже запущена, процесс ${process.pid}`));

  release();
  expect(() => takeLock(project)()).not.toThrow();
});

test('systems with different names do not wait for each other', () => {
  const release = takeLock(project);

  expect(() => takeLock(`${project}-second`)()).not.toThrow();

  release();
});

test('a killed start does not block the next one', async () => {
  const killed = spawn(process.execPath, contend(0, 60_000), { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(killed.stdout, 'data');
  expect(() => takeLock(project)).toThrow(/уже запущена/);

  killed.kill('SIGKILL');
  await once(killed, 'exit');

  expect(() => takeLock(project)()).not.toThrow();
});

test('of many starts at the same moment exactly one goes on', { timeout: 20_000 }, async () => {
  const startAt = Date.now() + 700;

  const answers = await Promise.all(
    Array.from({ length: 6 }, () => runFile(process.execPath, contend(startAt, 3_000))),
  );

  expect(answers.map(({ stdout }) => stdout.trim()).toSorted()).toEqual([...Array<string>(5).fill('refused'), 'taken']);
});
