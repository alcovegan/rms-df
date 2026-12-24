import { z } from 'zod';

const STATUS_URL = '/api/system/status';
/** Longer than the server itself waits for the database: otherwise a hanging database would look like a dead server. */
const ANSWER_TIMEOUT_MS = 5_000;

const workingSchema = z.object({ databaseTime: z.iso.datetime() });
const databaseDownSchema = z.object({ error: z.literal('database_unavailable') });

export type SystemStatus =
  | { readonly state: 'working'; readonly databaseTime: string }
  | { readonly state: 'database-down' }
  | { readonly state: 'server-down' };

export interface CheckOptions {
  readonly timeoutMs?: number;
}

/**
 * Asks the server how the system is doing. Never rejects: anything that is not a clear answer of our server, for
 * example an error page of a proxy, means for a person that the server does not respond.
 */
export async function checkSystem(
  request: typeof fetch,
  { timeoutMs = ANSWER_TIMEOUT_MS }: CheckOptions = {},
): Promise<SystemStatus> {
  try {
    const response = await request(STATUS_URL, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    const body: unknown = await response.json();
    if (response.ok) return { state: 'working', databaseTime: workingSchema.parse(body).databaseTime };
    databaseDownSchema.parse(body);
    return { state: 'database-down' };
  } catch {
    return { state: 'server-down' };
  }
}
