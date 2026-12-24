import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

import { messageOf } from '../messages.ts';
import type { DevSettings } from '../settings.ts';
import { docker, DockerNotInstalledError } from './docker.ts';
import type { Part } from './lifecycle.ts';
import { describeOwner } from './lock.ts';

const SERVICE = 'database';
const PROJECT_LABEL = 'com.docker.compose.project';
const SERVICE_LABEL = 'com.docker.compose.service';
/** Set in compose.yaml: the process of "pnpm dev" that is responsible for the container. */
const OWNER_LABEL = 'rms.dev.pid';
/** Part of the command line of that process. */
const OWNER_COMMAND = 'scripts/dev/supervisor.ts';

/** Name of the volume in compose.yaml. Compose puts the name of the project before it. */
const VOLUME = 'database-data';

const CHECK_TIMEOUT_MS = 15_000;
const PULL_TIMEOUT_MS = 15 * 60_000;
const HEALTH_TIMEOUT_MS = 90_000;
const HEALTH_POLL_MS = 250;
const STOP_GRACE_SECONDS = 10;
/** For removing by force: a Docker that is alive needs a fraction of it. */
const FORCE_TIMEOUT_MS = 3_000;
const LAST_LOG_LINES = 20;

export interface DatabaseOptions {
  readonly settings: DevSettings;
  readonly log: (line: string) => void;
}

function byLabels(project: string): string[] {
  return ['--filter', `label=${PROJECT_LABEL}=${project}`, '--filter', `label=${SERVICE_LABEL}=${SERVICE}`];
}

function composeRunner({ project, ports }: DevSettings) {
  const env = {
    ...process.env,
    COMPOSE_PROJECT_NAME: project,
    DATABASE_PORT: String(ports.DATABASE_PORT),
    RMS_DEV_PID: String(process.pid),
  };
  return (args: readonly string[], options: { signal?: AbortSignal; timeoutMs?: number } = {}) =>
    docker(['compose', '--file', 'compose.yaml', '--progress', 'plain', ...args], { env, ...options });
}

export async function checkDocker(stopping: AbortSignal): Promise<void> {
  try {
    await docker(['version', '--format', '{{.Server.Version}}'], { signal: stopping, timeoutMs: CHECK_TIMEOUT_MS });
  } catch (error) {
    if (error instanceof DockerNotInstalledError) throw error;
    throw new Error('Docker не отвечает. Запустите Docker Desktop и повторите команду.', { cause: error });
  }
}

/** A number alone is not enough: after a restart of the machine it may belong to another program. */
export function isDevProcess(pid: number): boolean {
  try {
    return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).includes(OWNER_COMMAND);
  } catch {
    // `ps` exits with an error when there is no such process.
    return false;
  }
}

/**
 * Looks for the container of an earlier start. A running "pnpm dev" keeps it, an earlier one that was killed could
 * not remove it: then it is removed here, and the data stays in the volume.
 */
export async function clearEarlierStart({ settings, log }: DatabaseOptions, stopping: AbortSignal): Promise<void> {
  const format = `{{.ID}} {{.Label "${OWNER_LABEL}"}}`;
  const containers = await docker(['ps', '--all', ...byLabels(settings.project), '--format', format], {
    signal: stopping,
  });
  if (containers.length === 0) return;

  const owner = containers.map((line) => Number(line.split(' ')[1])).find((pid) => pid > 0 && isDevProcess(pid));
  if (owner !== undefined) {
    throw new Error(describeOwner(settings.project, owner));
  }
  log('Прошлый запуск не успел убрать контейнер базы, убираю. Данные сохранятся.');
  await composeRunner(settings)(['down', '--timeout', String(STOP_GRACE_SECONDS)]);
}

/** PostgreSQL in a container. The data lives in a volume, which outlives the container. */
export function createDatabasePart({ settings, log }: DatabaseOptions): Part {
  const compose = composeRunner(settings);
  const volume = `${settings.project}_${VOLUME}`;
  let isNewVolume = false;
  let wasHealthy = false;

  /** By the name and not by a label: a volume that somebody has restored by hand has no labels. */
  async function volumeExists(stopping: AbortSignal): Promise<boolean> {
    return (await docker(['volume', 'ls', '--quiet'], { signal: stopping })).includes(volume);
  }

  /** Not "image ls": it does not find an image that is named together with its digest. */
  async function hasImage(image: string, stopping: AbortSignal): Promise<boolean> {
    try {
      await docker(['image', 'inspect', '--format', '{{.Id}}', image], { signal: stopping });
      return true;
    } catch {
      // Most likely there is no such image. Any other trouble shows up in the download that follows.
      stopping.throwIfAborted();
      return false;
    }
  }

  async function downloadImage(stopping: AbortSignal): Promise<void> {
    const [image] = await compose(['config', '--images'], { signal: stopping });
    if (!image) throw new Error('В compose.yaml не указан образ базы.');
    if (await hasImage(image, stopping)) return;
    log(`Скачиваю образ ${image}. Так бывает только в первый раз, это может занять несколько минут.`);
    await compose(['pull', '--quiet'], { signal: stopping, timeoutMs: PULL_TIMEOUT_MS });
  }

  async function waitUntilHealthy(stopping: AbortSignal): Promise<void> {
    const deadline = performance.now() + HEALTH_TIMEOUT_MS;
    const [container] = await compose(['ps', '--all', '--quiet', SERVICE], { signal: stopping });
    if (!container) throw new Error('Контейнер базы не появился.');
    const format = '{{.State.Status}} {{.State.Health.Status}}';
    for (;;) {
      stopping.throwIfAborted();
      const [state] = await docker(['inspect', '--format', format, container], { signal: stopping });
      if (state === 'running healthy') return;
      if (state?.startsWith('exited') || performance.now() > deadline) {
        const lastLines = await docker(['logs', '--tail', String(LAST_LOG_LINES), container], { signal: stopping });
        throw new Error(['База данных не запустилась. Последние строки её журнала:', ...lastLines, ...volumeAdvice()].join('\n'));
      }
      await sleep(HEALTH_POLL_MS);
    }
  }

  function volumeAdvice(): string[] {
    if (isNewVolume) return [];
    return [`Том ${volume} был до этого запуска, поэтому он сохранён. Если данные не нужны: docker volume rm ${volume}`];
  }

  /** Returns false if the container may still be there. */
  async function stopPolitely(hurry: AbortSignal): Promise<boolean> {
    try {
      const graceSeconds = isUseless() ? 0 : STOP_GRACE_SECONDS;
      await compose(['down', '--timeout', String(graceSeconds)], { signal: hurry });
      return (await findContainers()).length === 0;
    } catch {
      // Interrupted or failed: removing by force is next, and it reports the problem if it fails as well.
      return false;
    }
  }

  async function removeByForce(): Promise<void> {
    const options = { timeoutMs: FORCE_TIMEOUT_MS };
    try {
      const containers = await findContainers();
      if (containers.length > 0) await docker(['rm', '--force', ...containers], options);
      // Only the network is left for it.
      await compose(['down', '--timeout', '0'], options);
    } catch (error) {
      throw new Error(
        `Контейнер базы мог остаться и занимать порт ${settings.ports.DATABASE_PORT}. ` +
          `Его уберёт следующий «pnpm dev».\n${messageOf(error)}`,
        { cause: error },
      );
    }
  }

  function findContainers(): Promise<string[]> {
    return docker(['ps', '--all', '--quiet', ...byLabels(settings.project)], { timeoutMs: FORCE_TIMEOUT_MS });
  }

  /** PostgreSQL never starts on a volume where its creation was interrupted. There is no data in it yet. */
  function isUseless(): boolean {
    return isNewVolume && !wasHealthy;
  }

  return {
    name: 'база данных',
    async start({ stopping, hurry }) {
      await downloadImage(stopping);
      isNewVolume = !(await volumeExists(stopping));
      stopping.throwIfAborted();
      // Not interrupted by the first Ctrl+C: the engine might create the container after its client is gone, and
      // nobody would remove it. It takes about a second.
      await compose(['up', '--detach', SERVICE], { signal: hurry });
      await waitUntilHealthy(stopping);
      wasHealthy = true;
    },
    async stop({ hurry }) {
      if (!(await stopPolitely(hurry))) await removeByForce();
      // By its name, and never with "down --volumes": only the volume that this start has created.
      if (isUseless()) await docker(['volume', 'rm', '--force', volume], { timeoutMs: FORCE_TIMEOUT_MS });
    },
  };
}
