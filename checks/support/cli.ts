/** Exit codes that all checks share. */
export const PASSED = 0;
export const FAILED = 1;
const WRONG_USAGE = 2;

/** The check was called in a wrong way, so it says nothing about the code. */
export class UsageError extends Error {}

function isUsageError(error: unknown): boolean {
  const isFromParseArgs = error instanceof Error && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS');
  return error instanceof UsageError || isFromParseArgs;
}

/** Runs a check and turns its result into the exit code of the process. */
export async function runCheck(check: () => number | Promise<number>): Promise<void> {
  try {
    process.exitCode = await check();
  } catch (error) {
    console.error(`Ошибка: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = isUsageError(error) ? WRONG_USAGE : FAILED;
  }
}

export function requireOption(value: string | undefined, name: string): string {
  if (!value) throw new UsageError(`не задан параметр --${name}`);
  return value;
}
