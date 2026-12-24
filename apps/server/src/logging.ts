import type { FastifyLoggerOptions } from 'fastify';

type LoggedError = {
  readonly type: string;
  readonly message: string;
  readonly code?: string;
  readonly stack: string;
};

/**
 * Only the fields that help to find the reason. The default one copies everything, and errors of `pg` carry the whole
 * connection with its secret key.
 */
function describeError(error: unknown): LoggedError {
  if (!(error instanceof Error)) return { type: typeof error, message: String(error), stack: '' };
  return {
    type: error.name,
    message: error.message,
    ...('code' in error ? { code: String(error.code) } : {}),
    stack: error.stack ?? '',
  };
}

export function createLoggerOptions() {
  return {
    // Without the name of the computer and the process number in every line.
    base: null,
    serializers: { err: describeError },
  } satisfies FastifyLoggerOptions & { base: null };
}
