import { z } from 'zod';

/** Longer than the server itself waits for the database: otherwise a hanging database would look like a dead server. */
const ANSWER_TIMEOUT_MS = 5_000;

const databaseDownSchema = z.object({ error: z.literal('database_unavailable') });

export type ServerAnswer<T> =
  | { readonly state: 'answered'; readonly data: T }
  | { readonly state: 'database-down' }
  | { readonly state: 'server-down' };

export interface AskOptions {
  readonly timeoutMs?: number;
}

/**
 * Asks our server. Never rejects: anything that is not a clear answer of it, for example an error page of a proxy, means
 * for a person that the server does not respond.
 */
export async function askServer<T>(
  request: typeof fetch,
  url: string,
  schema: z.ZodType<T>,
  { timeoutMs = ANSWER_TIMEOUT_MS }: AskOptions = {},
): Promise<ServerAnswer<T>> {
  try {
    const response = await request(url, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    const body: unknown = await response.json();
    if (response.ok) return { state: 'answered', data: schema.parse(body) };
    databaseDownSchema.parse(body);
    return { state: 'database-down' };
  } catch {
    return { state: 'server-down' };
  }
}
