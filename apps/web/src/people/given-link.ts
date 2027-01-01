import { z } from 'zod';

import { type Refusal, sendToServer, type Trouble } from '../forms/send.ts';

const invitationSchema = z.object({ token: z.string(), expiresAt: z.iso.datetime() });

export interface GivenLink extends z.infer<typeof invitationSchema> {
  readonly userId: string;
  readonly name: string;
  /** Another one worked until now. */
  readonly hadEarlier: boolean;
  /** The password of before goes on working until there is a new one. */
  readonly hasPassword: boolean;
}

interface Invited {
  readonly id: string;
  readonly name: string;
  readonly access: 'none' | 'invited' | 'active';
}

/** Only as long as its page is open: the server tells a link once, and nobody else should find it here. */
let shown: GivenLink | undefined;
/** Whoever has got a link from this page before. A person with a password may have one that the list does not tell about. */
const given = new Set<string>();

/**
 * Gives a link. Without a form of its own: if the answer gets lost, the next link simply takes the place of that one. Returns
 * what went wrong, if anything has.
 */
export async function giveLink(request: typeof fetch, ownerId: string, { id, name, access }: Invited): Promise<Trouble | Refusal | undefined> {
  const outcome = await sendToServer(request, { url: `/api/users/${encodeURIComponent(id)}/invitations`, userId: ownerId, body: {}, answer: invitationSchema });
  if (outcome.state === 'unknown') return outcome.trouble;
  if (outcome.state === 'refused') return outcome.refusal;
  shown = { userId: id, name, token: outcome.token, expiresAt: outcome.expiresAt, hadEarlier: access === 'invited' || given.has(id), hasPassword: access === 'active' };
  given.add(id);
  return undefined;
}

export function findGivenLink(userId: string): GivenLink | undefined {
  return shown?.userId === userId ? shown : undefined;
}

let leaving: ReturnType<typeof setTimeout> | undefined;

/** Somebody looks at the link. The returned function tells that they have left, and then it is gone. */
export function keepGivenLink(link: GivenLink): () => void {
  clearTimeout(leaving);
  return () => {
    // Not at once: React opens every page twice while the interface is being developed.
    leaving = setTimeout(() => {
      if (shown === link) shown = undefined;
    });
  };
}
