import { z } from 'zod';

/** The server does not know who asks, or the page acts for somebody who is not signed in any more. */
const identityRefusalSchema = z.object({ error: z.enum(['user_unknown', 'user_changed']) });

const listeners = new Set<() => void>();

/** The returned function ends it. */
export function onIdentityRefused(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Any question may be the first one to learn that nobody is signed in any more. Returns whether the answer says so. */
export function reportIdentityRefusal(answer: unknown): boolean {
  if (!identityRefusalSchema.safeParse(answer).success) return false;
  for (const listener of listeners) listener();
  return true;
}
