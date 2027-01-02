import { z } from 'zod';

/**
 * The server does not know who asks, the page acts for somebody who is not signed in any more, or their role does not open
 * this any more.
 */
const identityRefusalSchema = z.object({ error: z.enum(['user_unknown', 'user_changed', 'not_allowed']) });

/** A promise that it returns ends when the page knows better who is signed in and what they may do. */
type Listener = () => void | Promise<unknown>;
const listeners = new Set<Listener>();

/** The returned function ends it. */
export function onIdentityRefused(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Any question may be the first one to learn that nobody is signed in any more or that a role has changed. Whoever waits for
 * the returned promise goes on when the page has asked about that.
 */
export async function reportIdentityRefusal(answer: unknown): Promise<void> {
  if (!identityRefusalSchema.safeParse(answer).success) return;
  await Promise.all([...listeners].map((listener) => Promise.resolve(listener())));
}
