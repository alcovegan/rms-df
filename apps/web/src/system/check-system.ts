import { z } from 'zod';

import { askServer, type AskOptions } from '../lib/ask-server.ts';

const STATUS_URL = '/api/system/status';

const workingSchema = z.object({ databaseTime: z.iso.datetime() });

export type SystemStatus =
  | { readonly state: 'working'; readonly databaseTime: string }
  | { readonly state: 'database-down' }
  | { readonly state: 'server-down' };

/** Asks the server how the system is doing. Never rejects. */
export async function checkSystem(request: typeof fetch, options?: Pick<AskOptions<never>, 'timeoutMs'>): Promise<SystemStatus> {
  const answer = await askServer(request, STATUS_URL, workingSchema, options);
  return answer.state === 'answered' ? { state: 'working', databaseTime: answer.data.databaseTime } : answer;
}
