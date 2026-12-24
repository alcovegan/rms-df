/** Exit codes that all checks share. */
export const PASSED = 0;
export const FAILED = 1;
const WRONG_USAGE = 2;
/** What a shell reports for a program that was stopped with Ctrl+C. */
const INTERRUPTED = 130;

/** The check was called in a wrong way, so it says nothing about the code. */
export class UsageError extends Error {}

/** Somebody has stopped the check, so nothing more should be started. */
export class InterruptedError extends Error {}

function isUsageError(error: unknown): boolean {
  const isFromParseArgs = error instanceof Error && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS');
  return error instanceof UsageError || isFromParseArgs;
}

/** Runs a check and turns its result into the exit code of the process. */
export async function runCheck(check: () => number | Promise<number>): Promise<void> {
  try {
    process.exitCode = await check();
  } catch (error) {
    if (error instanceof InterruptedError) {
      console.error('Прервано.');
      process.exitCode = INTERRUPTED;
      return;
    }
    console.error(`Ошибка: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = isUsageError(error) ? WRONG_USAGE : FAILED;
  }
}

export function requireOption(value: string | undefined, name: string): string {
  if (!value) throw new UsageError(`не задан параметр --${name}`);
  return value;
}
