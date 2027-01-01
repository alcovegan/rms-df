/**
 * Script: the process behind "pnpm dev".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: starts the database, applies migrations, starts the server, the web interface and the training till, and stops all of them.
 * Context: started by scripts/dev.ts, not by a person. It lives in a session of its own because pnpm kills the whole
 *   process group of a script when pnpm itself is killed, for example together with its terminal window. A process
 *   in that group would have no time to stop the database.
 * Inputs: environment variables of .env.example, a pipe on stdin that closes when the starter is gone.
 * Side effects: a container, a network and a volume of Docker, four ports on 127.0.0.1.
 * Safety: touches only the Docker project named in COMPOSE_PROJECT_NAME. Removes a volume only if this very start has
 *   created it and was interrupted before the database worked.
 * Idempotency: safe to repeat, also after a kill: what the previous start has left is removed first.
 * Related: docs/architecture.md, scripts/README.md
 */
import { join } from 'node:path';

import { messageOf } from '../messages.ts';
import { serverDatabaseUrl, withoutDatabaseVariables } from '../server-database.ts';
import { type DevSettings, loadEnvironmentFile, readDevSettings, readPageAddress, REPOSITORY_ROOT } from '../settings.ts';
import { serverTillVariables, trainingTillEnvironment, withoutTillVariables } from '../till-variables.ts';
import { checkDocker, clearEarlierStart, createDatabasePart } from './database.ts';
import { type Part, runParts, type RunResult } from './lifecycle.ts';
import { takeLock } from './lock.ts';
import { findTakenPorts } from './ports.ts';
import { startProcessGroup } from './process-group.ts';
import { createProcessPart } from './process-part.ts';
import { openOutputs, watchTerminal } from './terminal.ts';

const MIGRATION_GRACE_MS = 5_000;
/** All parts of the system talk to each other on this machine, and nobody else can reach them. */
const HOST = '127.0.0.1';
/** Empty means the default. "pnpm dev" has a database of its own, whatever `.env` says to the other commands. */
const OWN_DATABASE = { DATABASE_HOST: '', DATABASE_OWNER_PASSWORD: '' };

const clock = new Intl.DateTimeFormat('ru-RU', { timeStyle: 'medium' });

/** Every line says when and by whom it was printed. */
function createLog(source: string): (line: string) => void {
  return (line) => process.stdout.write(`${clock.format()} [${source}] ${line}\n`);
}

const say = createLog('система');

const FAREWELLS: Record<RunResult, string> = {
  stopped: 'Всё остановлено, данные базы сохранены.',
  failed: 'Из-за ошибки остановлено всё, что запустила эта команда.',
  unclean: 'Остановить удалось не всё, причина строками выше.',
};

function createParts(settings: DevSettings): Part[] {
  const { ports } = settings;
  const databaseLog = createLog('база');
  const env: NodeJS.ProcessEnv = {
    ...withoutDatabaseVariables(withoutTillVariables(process.env)),
    PORT: String(ports.PORT),
    WEB_PORT: String(ports.WEB_PORT),
    DATABASE_PORT: String(ports.DATABASE_PORT),
    COMPOSE_PROJECT_NAME: settings.project,
  };

  let releaseLock: (() => void) | undefined;
  const checks: Part = {
    name: 'проверка перед запуском',
    async start({ stopping }) {
      releaseLock = takeLock(settings.project);
      await checkDocker(stopping);
      await clearEarlierStart({ settings, log: say }, stopping);
      const taken = await findTakenPorts(Object.values(ports));
      if (taken.length === 0) return;
      const problems = Object.entries(ports)
        .filter(([, port]) => taken.includes(port))
        .map(([name, port]) => `Порт ${port} уже занят другой программой. Освободите его или задайте другой ${name}.`);
      throw new Error(problems.join('\n'));
    },
    // Is called last: until then the container belongs to this process.
    async stop() {
      releaseLock?.();
    },
  };

  const migrations: Part = {
    name: 'миграции',
    async start({ stopping }) {
      const log = createLog('миграции');
      const group = startProcessGroup(process.execPath, ['scripts/migrate.ts'], {
        cwd: REPOSITORY_ROOT,
        env: { ...env, ...OWN_DATABASE, DATABASE_APP_PASSWORD: process.env['DATABASE_APP_PASSWORD'] },
        onLine: log,
      });
      stopping.addEventListener('abort', () => void group.stop({ graceMs: MIGRATION_GRACE_MS }), { once: true });
      const { code } = await group.exited;
      if (code !== 0) throw new Error('Не удалось обновить структуру базы, причина строкой выше.');
    },
  };

  const server = createProcessPart({
    name: 'сервер',
    args: ['apps/server/src/main.ts'],
    cwd: REPOSITORY_ROOT,
    env: {
      ...env,
      ...serverTillVariables(process.env, ports.TRAINING_TILL_PORT),
      HOST,
      DATABASE_URL: serverDatabaseUrl(process.env, ports.DATABASE_PORT),
      RMS_ADDRESS: readPageAddress(process.env),
    },
    url: `http://${HOST}:${ports.PORT}/api/system/status`,
    log: createLog('сервер'),
  });

  const web = createProcessPart({
    name: 'веб-интерфейс',
    args: ['dev-server.ts'],
    cwd: join(REPOSITORY_ROOT, 'apps/web'),
    env,
    url: `http://${HOST}:${ports.WEB_PORT}/`,
    log: createLog('веб'),
  });

  const till = createProcessPart({
    name: 'учебная касса',
    args: ['src/main.ts'],
    cwd: join(REPOSITORY_ROOT, 'apps/training-till'),
    // A stranger to RMS: it gets no address of the database.
    env: { ...trainingTillEnvironment(withoutDatabaseVariables(process.env), ports.TRAINING_TILL_PORT), TRAINING_TILL_HOST: HOST },
    url: `http://${HOST}:${ports.TRAINING_TILL_PORT}/health`,
    log: createLog('касса'),
  });

  return [checks, createDatabasePart({ settings, log: databaseLog }), migrations, till, server, web].map(announce);
}

/** Says what is being started, so that a long wait does not look like a hanging program. */
function announce(part: Part): Part {
  return {
    ...part,
    start: (signals) => {
      say(`Запуск: ${part.name}`);
      return part.start(signals);
    },
  };
}

async function main(): Promise<void> {
  // The terminal window may be closed while the system is still stopping.
  openOutputs();

  const stopping = new AbortController();
  const hurry = new AbortController();
  const requestStop = (): void => {
    if (stopping.signal.aborted) {
      say('Останавливаю немедленно.');
      hurry.abort();
      return;
    }
    say('Останавливаю. Чтобы не ждать, нажмите Ctrl+C ещё раз.');
    stopping.abort();
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, requestStop);
  const stopOnce = (): void => {
    if (!stopping.signal.aborted) requestStop();
  };
  process.stdin.once('close', stopOnce);
  watchTerminal(stopOnce);
  process.stdin.resume();

  let result: RunResult = 'failed';
  try {
    loadEnvironmentFile();
    const settings = readDevSettings(process.env);
    result = await runParts(createParts(settings), {
      stopping: stopping.signal,
      hurry: hurry.signal,
      onReady: () => say(`Готово. Откройте http://127.0.0.1:${settings.ports.WEB_PORT} — остановить можно через Ctrl+C.`),
      reportProblem: (message) => message.split('\n').forEach((line) => say(`Ошибка: ${line}`)),
    });
  } catch (error) {
    say(`Ошибка: ${messageOf(error)}`);
  }
  say(FAREWELLS[result]);
  process.exit(result === 'stopped' ? 0 : 1);
}

await main();
