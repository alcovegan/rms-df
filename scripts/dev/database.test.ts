import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { readDevSettings } from '../settings.ts';
import { checkDocker, createDatabasePart } from './database.ts';

const FAKE_DOCKER_FOLDER = fileURLToPath(new URL('test-support', import.meta.url));
const PROJECT = 'rms-unit';
const VOLUME = `${PROJECT}_database-data`;
/** Far less than the time limit of an ordinary command: shows that nobody has waited for one. */
const AT_ONCE_MS = 9_000;
const NEVER = new AbortController().signal;

let state: string;

beforeEach(() => {
  state = mkdtempSync(join(tmpdir(), 'rms-fake-docker-'));
  mkdirSync(join(state, 'volumes'));
  set('health', 'running healthy');
  vi.stubEnv('FAKE_DOCKER', state);
  vi.stubEnv('PATH', `${FAKE_DOCKER_FOLDER}:${process.env['PATH']}`);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(state, { recursive: true, force: true });
});

function set(file: string, text: string): void {
  writeFileSync(join(state, file), `${text}\n`);
}

function hasVolume(): boolean {
  return existsSync(join(state, 'volumes', VOLUME));
}

function hasContainer(): boolean {
  return existsSync(join(state, 'container'));
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // No such process.
    return false;
  }
}

function createPart() {
  return createDatabasePart({ settings: readDevSettings({ COMPOSE_PROJECT_NAME: PROJECT }), log: () => {} });
}

/** Starts the database and interrupts the start while it is waiting for the first answer of PostgreSQL. */
async function interruptFirstStart(part: ReturnType<typeof createPart>): Promise<void> {
  set('health', 'running starting');
  const stopping = new AbortController();
  const started = part.start({ stopping: stopping.signal, hurry: NEVER });
  await vi.waitFor(() => expect(readFileSync(join(state, 'calls'), 'utf8')).toContain('inspect'), { timeout: 5_000 });
  stopping.abort();
  await expect(started).rejects.toThrow(/abort|завершилась/);
}

describe('advice before the start', () => {
  test('on a machine without Docker is to install it', async () => {
    vi.stubEnv('PATH', '/no/such/folder');

    await expect(checkDocker(NEVER)).rejects.toThrow(/Установите Docker/);
  });

  test('with Docker that does not work is to start it', async () => {
    set('fails', 'version');

    await expect(checkDocker(NEVER)).rejects.toThrow(/Запустите Docker/);
  });
});

describe('the image of the database', () => {
  const calls = () => readFileSync(join(state, 'calls'), 'utf8');

  test('is not downloaded again when it is on the machine', async () => {
    await createPart().start({ stopping: NEVER, hurry: NEVER });

    expect(calls()).not.toContain(' pull');
  });

  test('is downloaded when it is missing', async () => {
    set('fails', 'image');

    await createPart().start({ stopping: NEVER, hurry: NEVER });

    expect(calls()).toContain(' pull');
  });
});

describe('the volume with the data', () => {
  test('is kept when somebody else has created it, even if the database cannot start on it', async () => {
    writeFileSync(join(state, 'volumes', VOLUME), '');
    set('health', 'exited unhealthy');
    const part = createPart();

    const problem = await part.start({ stopping: NEVER, hurry: NEVER }).catch(String);
    await part.stop?.({ hurry: NEVER });

    expect(hasVolume()).toBe(true);
    expect(problem).toContain(`docker volume rm ${VOLUME}`);
  });

  test('is kept when an earlier start has created it', async () => {
    set(`volumes/${VOLUME}`, PROJECT);
    const part = createPart();

    await interruptFirstStart(part);
    await part.stop?.({ hurry: NEVER });

    expect(hasVolume()).toBe(true);
  });

  test('is kept after the database has worked', async () => {
    const part = createPart();

    await part.start({ stopping: NEVER, hurry: NEVER });
    await part.stop?.({ hurry: NEVER });

    expect(hasVolume()).toBe(true);
    expect(hasContainer()).toBe(false);
  });

  test('is removed when this start has created it and was interrupted: PostgreSQL never starts on a half', async () => {
    const part = createPart();

    await interruptFirstStart(part);
    await part.stop?.({ hurry: NEVER });

    expect(hasVolume()).toBe(false);
  });

  test('is kept when Docker does not say whether it existed before', async () => {
    writeFileSync(join(state, 'volumes', VOLUME), '');
    set('hangs', 'volume');
    const stopping = new AbortController();
    const part = createPart();

    const started = part.start({ stopping: stopping.signal, hurry: NEVER });
    await vi.waitFor(() => expect(readFileSync(join(state, 'calls'), 'utf8')).toContain('volume'), { timeout: 5_000 });
    stopping.abort();
    await expect(started).rejects.toThrow(/abort|завершилась/);
    set('hangs', '');
    await part.stop?.({ hurry: NEVER });

    expect(hasVolume()).toBe(true);
  });
});

describe('the second Ctrl+C', () => {
  async function stopInHurry(part: ReturnType<typeof createPart>): Promise<number> {
    const hurry = new AbortController();
    const startedAt = performance.now();
    const stopped = part.stop?.({ hurry: hurry.signal });
    setTimeout(() => hurry.abort(), 200);
    try {
      await stopped;
    } finally {
      expect(performance.now() - startedAt).toBeLessThan(AT_ONCE_MS);
    }
    return performance.now() - startedAt;
  }

  test('removes the container by force when the usual way hangs', { timeout: 15_000 }, async () => {
    const part = createPart();
    await part.start({ stopping: NEVER, hurry: NEVER });
    set('hangs', '10');

    await stopInHurry(part);

    expect(hasContainer()).toBe(false);
    expect(hasVolume()).toBe(true);
  });

  test('gives up on a dead Docker, says what is left and leaves no helpers behind', { timeout: 15_000 }, async () => {
    const part = createPart();
    await part.start({ stopping: NEVER, hurry: NEVER });
    set('hangs', 'down kill rm ps');

    await expect(stopInHurry(part)).rejects.toThrow(/Контейнер.*14812.*pnpm dev/s);

    const helpers = readFileSync(join(state, 'hanging'), 'utf8').trim().split('\n').map(Number);
    expect(helpers.filter(isAlive)).toEqual([]);
  });
});
