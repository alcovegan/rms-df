import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, test, vi } from 'vitest';

const folder = mkdtempSync(join(tmpdir(), 'rms-terminal-'));
const journal = join(folder, 'journal');

/**
 * Behaves like scripts/dev.ts under pnpm 10, which keeps SIGHUP to itself: hears nothing about the closed terminal
 * and starts a program that shares its output. The pipe to that program matters: when the program ends, Node itself
 * touches the outputs of this process.
 */
const PROGRAM = `
  import { spawn } from 'node:child_process';
  import { appendFileSync } from 'node:fs';
  import { openOutputs, watchTerminal } from ${JSON.stringify(new URL('terminal.ts', import.meta.url).href)};
  process.on('SIGHUP', () => {});
  openOutputs();
  const say = (word) => appendFileSync(${JSON.stringify(journal)}, word + ' ');
  const child = spawn(process.execPath, ['--eval', 'setInterval(() => {}, 1000)'], { detached: true, stdio: ['pipe', 'inherit', 'inherit'] });
  child.once('exit', () => say('child-ended'));
  process.once('exit', () => say('ended'));
  say(process.pid);
  watchTerminal(() => { say('closed'); child.kill('SIGKILL'); });
`;

function said(): string {
  return existsSync(journal) ? readFileSync(journal, 'utf8') : '';
}

afterEach(() => {
  const pid = Number(said().split(' ')[0]);
  try {
    if (pid > 0) process.kill(pid, 'SIGKILL');
  } catch {
    // It has ended by itself, as it should.
  }
  rmSync(folder, { recursive: true, force: true });
});

test('a closed terminal is noticed without any signal, and the program can still end', { timeout: 15_000 }, async () => {
  const program = join(folder, 'program.mjs');
  writeFileSync(program, PROGRAM);
  // `script` gives the program a real terminal, which closes when `script` is killed.
  const args = process.platform === 'darwin'
    ? ['-q', '/dev/null', process.execPath, program]
    : ['-q', '-c', `${process.execPath} ${program}`, '/dev/null'];
  const terminal = spawn('script', args, { stdio: ['ignore', 'ignore', 'inherit'] });
  await vi.waitFor(() => expect(said()).not.toBe(''), { timeout: 5_000 });
  await new Promise((done) => setTimeout(done, 1_500));
  expect(said()).not.toContain('closed');

  terminal.kill('SIGKILL');

  await vi.waitFor(() => expect(said()).toMatch(/ closed child-ended ended $/), { timeout: 8_000 });
});
