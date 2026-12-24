import { REPOSITORY_ROOT } from '../settings.ts';
import { startProcessGroup } from './process-group.ts';

const DEFAULT_TIMEOUT_MS = 60_000;
/** An interrupted `docker` first tells the engine about it. */
const INTERRUPT_GRACE_MS = 5_000;

export interface DockerOptions {
  readonly env?: NodeJS.ProcessEnv;
  /** Interrupts the command. */
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly onLine?: (line: string) => void;
}

/** Runs one `docker` command and returns the lines it printed. */
export async function docker(args: readonly string[], options: DockerOptions = {}): Promise<string[]> {
  const { env = process.env, signal, timeoutMs = DEFAULT_TIMEOUT_MS, onLine } = options;
  const lines: string[] = [];
  const group = startProcessGroup('docker', args, {
    cwd: REPOSITORY_ROOT,
    env,
    onLine: (line) => {
      lines.push(line);
      onLine?.(line);
    },
  });
  const timeout = AbortSignal.timeout(timeoutMs);
  const interruption = AbortSignal.any([timeout, ...(signal ? [signal] : [])]);
  const interrupt = () => void group.stop({ graceMs: INTERRUPT_GRACE_MS });
  if (interruption.aborted) interrupt();
  interruption.addEventListener('abort', interrupt, { once: true });

  const { code, error } = await group.exited;
  interruption.removeEventListener('abort', interrupt);

  const command = `docker ${args.join(' ')}`;
  if (error?.code === 'ENOENT') throw new Error('Не найдена программа docker. Установите Docker Desktop.');
  if (error) throw new Error(`Не удалось выполнить «${command}»: ${error.message}`);
  if (timeout.aborted) throw new Error(`Docker не ответил за ${timeoutMs / 1000} с на «${command}».`);
  if (code !== 0) throw new Error([`Команда «${command}» завершилась с ошибкой:`, ...lines].join('\n'));
  return lines;
}
