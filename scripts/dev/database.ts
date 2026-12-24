import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

import type { DevSettings } from '../settings.ts';
import { docker } from './docker.ts';
import type { Part } from './lifecycle.ts';

const SERVICE = 'database';
const PROJECT_LABEL = 'com.docker.compose.project';
const SERVICE_LABEL = 'com.docker.compose.service';
/** Set in compose.yaml: the process of "pnpm dev" that is responsible for the container. */
const OWNER_LABEL = 'rms.dev.pid';
/** Part of the command line of that process. */
const OWNER_COMMAND = 'scripts/dev/supervisor.ts';

const PULL_TIMEOUT_MS = 15 * 60_000;
const HEALTH_TIMEOUT_MS = 90_000;
const HEALTH_POLL_MS = 250;
const STOP_GRACE_SECONDS = 10;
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

/** A number alone is not enough: after a restart of the machine it may belong to another program. */
function isDevProcess(pid: number): boolean {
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
    throw new Error(
      `Система «${settings.project}» уже запущена, процесс ${owner}. ` +
        'Остановите её или задайте второй системе другие порты и COMPOSE_PROJECT_NAME.',
    );
  }
  log('Прошлый запуск не успел убрать контейнер базы, убираю. Данные сохранятся.');
  await composeRunner(settings)(['down', '--timeout', String(STOP_GRACE_SECONDS)]);
}

/** PostgreSQL in a container. The data lives in a volume, which outlives the container. */
export function createDatabasePart({ settings, log }: DatabaseOptions): Part {
  const compose = composeRunner(settings);
  let isNewVolume = false;
  let wasHealthy = false;

  async function hasVolume(): Promise<boolean> {
    const filter = ['--filter', `label=${PROJECT_LABEL}=${settings.project}`];
    return (await docker(['volume', 'ls', '--quiet', ...filter])).length > 0;
  }

  async function downloadImage(stopping: AbortSignal): Promise<void> {
    const [image] = await compose(['config', '--images']);
    if (!image) throw new Error('В compose.yaml не указан образ базы.');
    const present = await docker(['image', 'ls', '--quiet', image]);
    if (present.length > 0) return;
    log(`Скачиваю образ ${image}. Так бывает только в первый раз, это может занять несколько минут.`);
    await compose(['pull', '--quiet'], { signal: stopping, timeoutMs: PULL_TIMEOUT_MS });
  }

  async function waitUntilHealthy(stopping: AbortSignal): Promise<void> {
    const deadline = performance.now() + HEALTH_TIMEOUT_MS;
    const [container] = await compose(['ps', '--all', '--quiet', SERVICE]);
    if (!container) throw new Error('Контейнер базы не появился.');
    for (;;) {
      stopping.throwIfAborted();
      const [state] = await docker(['inspect', '--format', '{{.State.Status}} {{.State.Health.Status}}', container]);
      if (state === 'running healthy') return;
      if (state?.startsWith('exited') || performance.now() > deadline) {
        const lastLines = await docker(['logs', '--tail', String(LAST_LOG_LINES), container]);
        throw new Error(['База данных не запустилась. Последние строки её журнала:', ...lastLines].join('\n'));
      }
      await sleep(HEALTH_POLL_MS);
    }
  }

  return {
    name: 'база данных',
    async start({ stopping }) {
      await downloadImage(stopping);
      isNewVolume = !(await hasVolume());
      stopping.throwIfAborted();
      // Not interrupted by Ctrl+C: the engine might create the container after its client is gone, and nobody would
      // remove it. It takes about a second.
      await compose(['up', '--detach', SERVICE]);
      await waitUntilHealthy(stopping);
      wasHealthy = true;
    },
    async stop({ hurry }) {
      // A database whose creation was interrupted never starts again. This run has created it, so nothing is lost.
      const isUseless = isNewVolume && !wasHealthy;
      // It only shortens the waiting of "down" below, which reports the problems of both.
      const killAtOnce = () => void compose(['kill', SERVICE]).catch(() => undefined);
      if (!hurry.aborted) hurry.addEventListener('abort', killAtOnce, { once: true });
      const graceSeconds = hurry.aborted || isUseless ? 0 : STOP_GRACE_SECONDS;
      await compose(['down', '--timeout', String(graceSeconds), ...(isUseless ? ['--volumes'] : [])]);
      hurry.removeEventListener('abort', killAtOnce);

      const left = await docker(['ps', '--all', '--quiet', ...byLabels(settings.project)]);
      if (left.length > 0) await docker(['rm', '--force', ...left]);
    },
  };
}
