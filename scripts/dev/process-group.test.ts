import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, expect, test, vi } from 'vitest';

import { type ProcessGroup, type ProcessGroupOptions, startProcessGroup } from './process-group.ts';

const LONG_GRACE_MS = 10_000;

const groups: ProcessGroup[] = [];

/** Runs a script in a real Node process: signals and process trees cannot be checked on fakes. */
function runNode(script: string, options: Partial<ProcessGroupOptions> = {}) {
  const lines: string[] = [];
  const group = startProcessGroup(process.execPath, ['--input-type=module', '--eval', script], {
    env: process.env,
    onLine: (line) => lines.push(line),
    ...options,
  });
  groups.push(group);
  return { group, lines, says: (text: string) => vi.waitFor(() => expect(lines).toContain(text), { timeout: 5_000 }) };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

afterEach(() => {
  for (const group of groups.splice(0)) group.kill();
});

test('passes on every line of the output and reports the exit code', async () => {
  const { group, lines } = runNode(`console.log('one'); console.error('two'); process.stdout.write('no newline'); process.exitCode = 3;`);

  expect(await group.exited).toEqual({ code: 3, signal: null });
  expect(lines.toSorted()).toEqual(['no newline', 'one', 'two']);
});

test('a missing program is an exit with an error, not a crash', async () => {
  const group = startProcessGroup('/no/such/program', [], { env: process.env, onLine: () => {} });

  expect(await group.exited).toMatchObject({ code: null, error: { code: 'ENOENT' } });
});

test('a polite process gets the time to finish its work', async () => {
  const { group, lines, says } = runNode(`
    process.on('SIGTERM', () => setTimeout(() => { console.log('saved'); process.exit(0); }, 100));
    setInterval(() => {}, 1000); console.log('ready');`);
  await says('ready');

  await group.stop({ graceMs: LONG_GRACE_MS });

  expect(lines).toContain('saved');
});

const STUBBORN = `process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('ready');`;

test('a process that ignores the request is killed when its time is over', async () => {
  const { group, says } = runNode(STUBBORN);
  await says('ready');

  await group.stop({ graceMs: 50 });

  expect(await group.exited).toMatchObject({ signal: 'SIGKILL' });
});

test('hurrying does not wait for the end of the grace period', async () => {
  const { group, says } = runNode(STUBBORN);
  await says('ready');
  const hurry = new AbortController();

  const stopped = group.stop({ graceMs: LONG_GRACE_MS, hurry: hurry.signal });
  hurry.abort();
  await stopped;

  expect(await group.exited).toMatchObject({ signal: 'SIGKILL' });
});

test('grandchildren do not outlive the process that started them', async () => {
  const { group, lines, says } = runNode(`
    import { spawn } from 'node:child_process';
    const child = spawn(process.execPath, ['--eval', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('grandchild ready')"], { stdio: 'inherit' });
    console.log('pid ' + child.pid);
    process.on('SIGTERM', () => process.exit(0));`);
  await says('grandchild ready');
  const grandchild = Number(lines.find((line) => line.startsWith('pid '))?.slice(4));
  expect(isAlive(grandchild)).toBe(true);

  await group.stop({ graceMs: LONG_GRACE_MS });

  await vi.waitFor(() => expect(isAlive(grandchild)).toBe(false));
});

test('stopping something that has already ended is fine', async () => {
  const { group } = runNode('');
  await group.exited;
  await sleep(10);

  await expect(group.stop({ graceMs: LONG_GRACE_MS })).resolves.toBeUndefined();
});
