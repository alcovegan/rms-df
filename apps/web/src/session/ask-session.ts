import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { type Person, personSchema } from './person.ts';

/** TEMPORARY, ticket 18, step C: `nullable` goes, then nobody is a refusal. */
const sessionSchema = z.object({ user: personSchema.nullable() });
export type SessionAnswer = ServerAnswer<z.infer<typeof sessionSchema>>;

export function askSession(request: typeof fetch): Promise<SessionAnswer> {
  return askServer(request, '/api/session', sessionSchema, { whenSignedOut: { user: null } });
}

/** Longer than a question: many passwords may be waiting for their turn. */
const SIGN_IN_TIMEOUT_MS = 15_000;

const refusalSchema = z.discriminatedUnion('error', [
  z.object({ error: z.literal('wrong_phone_or_password') }),
  z.object({ error: z.literal('too_many_attempts'), retryAfterSeconds: z.int() }),
  z.object({ error: z.literal('invitation_over') }),
]);
const databaseDownSchema = z.object({ error: z.literal('database_unavailable') });
const signedInSchema = z.object({ user: personSchema });

export type SigningInOutcome =
  | { readonly state: 'signed-in'; readonly person: Person }
  /** The same for an unknown number: the server does not say which of the two it was. */
  | { readonly state: 'wrong' }
  | { readonly state: 'wait'; readonly seconds: number }
  /** Only with a link. */
  | { readonly state: 'over' }
  | { readonly state: 'server-down' | 'database-down' };

async function beginSession(request: typeof fetch, url: string, body: object): Promise<SigningInOutcome> {
  try {
    const response = await request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SIGN_IN_TIMEOUT_MS),
    });
    const answer: unknown = await response.json();
    if (response.ok) return { state: 'signed-in', person: signedInSchema.parse(answer).user };
    if (databaseDownSchema.safeParse(answer).success) return { state: 'database-down' };
    const refusal = refusalSchema.parse(answer);
    if (refusal.error === 'too_many_attempts') return { state: 'wait', seconds: refusal.retryAfterSeconds };
    return { state: refusal.error === 'invitation_over' ? 'over' : 'wrong' };
  } catch {
    // No answer at all, or one that is not ours, for example the page of a proxy.
    return { state: 'server-down' };
  }
}

/** Never rejects, like everything here. */
export function signIn(request: typeof fetch, entered: { readonly phone: string; readonly password: string }): Promise<SigningInOutcome> {
  return beginSession(request, '/api/session', entered);
}

export function acceptInvitation(request: typeof fetch, entered: { readonly token: string; readonly password: string }): Promise<SigningInOutcome> {
  return beginSession(request, '/api/invitations/accept', entered);
}

const NO_CONTENT = 204;

/** Nobody is told that they are signed out unless the server has said it: the phone may belong to somebody else a minute later. */
export async function signOut(request: typeof fetch): Promise<'signed-out' | 'server-down' | 'database-down'> {
  try {
    const response = await request('/api/session', { method: 'DELETE', signal: AbortSignal.timeout(SIGN_IN_TIMEOUT_MS) });
    if (response.status === NO_CONTENT) return 'signed-out';
    return databaseDownSchema.safeParse(await response.json()).success ? 'database-down' : 'server-down';
  } catch {
    return 'server-down';
  }
}

const invitedSchema = z.object({ name: z.string(), phone: z.string() });
export type InvitedPerson = z.infer<typeof invitedSchema>;

/** Null: the link does not work, and nobody is told why. */
export async function lookAtInvitation(request: typeof fetch, token: string): Promise<ServerAnswer<InvitedPerson | null>> {
  const look: typeof fetch = (url, init) => request(url, { ...init, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
  return askServer(look, '/api/invitations/look', invitedSchema.nullable(), { whenOver: null });
}
