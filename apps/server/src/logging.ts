import { DrizzleQueryError } from 'drizzle-orm';
import type { FastifyLoggerOptions } from 'fastify';

const MAX_QUERY_LENGTH = 200;

type LoggedError = {
  readonly type: string;
  readonly message: string;
  readonly code?: string;
  readonly stack: string;
  /** Only the beginning, and never the parameters: they are the sales of the restaurant. */
  readonly query?: string;
};

function codeOf(error: Error): string | undefined {
  return 'code' in error ? String(error.code) : undefined;
}

/** Why something failed, in one line. */
export function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  // Its own message is the whole query with all of its parameters. What the database has said is the cause.
  if (error instanceof DrizzleQueryError) return error.cause ? reasonOf(error.cause) : 'the query failed';
  if (error instanceof AggregateError && error.message === '') return error.errors.map(reasonOf).join('; ');
  const code = codeOf(error);
  const own = code === undefined ? error.message : `${error.message} (${code})`;
  return error.cause === undefined ? own : `${own}: ${reasonOf(error.cause)}`;
}

/** The places of a stack without the message, which stands at its beginning. */
function placesOf(stack: string): string {
  return stack
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .join('\n');
}

function describeQueryError(error: DrizzleQueryError): LoggedError {
  const code = error.cause ? codeOf(error.cause) : undefined;
  return {
    type: 'DrizzleQueryError',
    message: reasonOf(error),
    ...(code === undefined ? {} : { code }),
    query: error.query.slice(0, MAX_QUERY_LENGTH),
    stack: placesOf(error.stack ?? ''),
  };
}

/**
 * Only the fields that help to find the reason. The default one copies everything, and errors of `pg` carry the whole
 * connection with its secret key.
 */
function describeError(error: unknown): LoggedError {
  if (!(error instanceof Error)) return { type: typeof error, message: String(error), stack: '' };
  if (error instanceof DrizzleQueryError) return describeQueryError(error);
  const code = codeOf(error);
  return {
    type: error.name,
    message: error.message,
    ...(code === undefined ? {} : { code }),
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
