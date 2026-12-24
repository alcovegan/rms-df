import { writeSync } from 'node:fs';
import { isatty } from 'node:tty';

const OUTPUTS = [1, 2] as const;
const CHECK_INTERVAL_MS = 500;
const NOTHING = new Uint8Array(0);

/**
 * Node opens the outputs when somebody needs them for the first time, for example Node itself when a child process
 * ends. If the terminal is already closed, that never returns and the process hangs. So they are opened in advance.
 */
export function openOutputs(): void {
  for (const output of [process.stdout, process.stderr]) {
    // Nobody reads the output of a closed terminal, and an error without a listener would end the process.
    output.on('error', () => undefined);
  }
}

/** Writing nothing prints nothing, but fails if the terminal is not there any more. */
function isClosed(output: number): boolean {
  try {
    writeSync(output, NOTHING);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EIO';
  }
}

/**
 * Calls back when the terminal is closed. SIGHUP is not enough: pnpm 10 does not pass it on when it is the first
 * process of the terminal, for example in a tab opened with a command.
 */
export function watchTerminal(onClosed: () => void): void {
  const terminals = OUTPUTS.filter((output) => isatty(output));
  if (terminals.length === 0) return;
  const timer = setInterval(() => {
    if (!terminals.some(isClosed)) return;
    clearInterval(timer);
    onClosed();
  }, CHECK_INTERVAL_MS);
  timer.unref();
}
