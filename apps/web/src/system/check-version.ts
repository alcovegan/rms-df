import { z } from 'zod';

import { askServer, type AskOptions } from '../lib/ask-server.ts';

const VERSION_URL = '/api/system/version';

/** In development the server has no version: both are null, and that is no version for the page either. */
const versionSchema = z.object({ version: z.string().regex(/^[0-9a-f]{40}$/), versionTime: z.iso.datetime() });

export interface SystemVersion {
  /** Full number of the commit. */
  readonly number: string;
  readonly time: string;
}

/** Asks the server which version it is. Undefined if there is none or if nobody says. Never rejects. */
export async function checkVersion(
  request: typeof fetch,
  options?: Pick<AskOptions<never>, 'timeoutMs'>,
): Promise<SystemVersion | undefined> {
  const answer = await askServer(request, VERSION_URL, versionSchema, options);
  return answer.state === 'answered' ? { number: answer.data.version, time: answer.data.versionTime } : undefined;
}
