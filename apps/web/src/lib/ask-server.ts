import { z } from 'zod';

/** Longer than the server itself waits for the database: otherwise a hanging database would look like a dead server. */
const ANSWER_TIMEOUT_MS = 5_000;

/** The server knows for sure that there is no such thing, or that nothing can have such an id. */
const notFoundSchema = z.object({ error: z.enum(['not_found', 'invalid_request']) });
const databaseDownSchema = z.object({ error: z.literal('database_unavailable') });

export type ServerAnswer<T> =
  | { readonly state: 'answered'; readonly data: T }
  | { readonly state: 'database-down' }
  | { readonly state: 'server-down' };

export interface AskOptions<T> {
  readonly timeoutMs?: number;
  /** The answer if there is no such thing. Without it that is a failure like any other. */
  readonly whenNotFound?: T;
}

/**
 * Asks our server. Never rejects: anything that is not a clear answer of it, for example an error page of a proxy, means
 * for a person that the server does not respond.
 */
export async function askServer<T>(
  request: typeof fetch,
  url: string,
  schema: z.ZodType<T>,
  { timeoutMs = ANSWER_TIMEOUT_MS, whenNotFound }: AskOptions<T> = {},
): Promise<ServerAnswer<T>> {
  try {
    const response = await request(url, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    const body: unknown = await response.json();
    if (response.ok) return { state: 'answered', data: schema.parse(body) };
    if (whenNotFound !== undefined && notFoundSchema.safeParse(body).success) return { state: 'answered', data: whenNotFound };
    databaseDownSchema.parse(body);
    return { state: 'database-down' };
  } catch {
    return { state: 'server-down' };
  }
}
