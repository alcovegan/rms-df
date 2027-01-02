import type { PeopleOptions } from '../../app.ts';
import type { SignedInUser } from '../identify-user.ts';
import { createToken } from '../token.ts';

/** An owner: tests that are about something else than access act as somebody who may do everything. */
export const ANNA: SignedInUser = { id: '019b7000-0000-7000-8000-000000000501', name: 'Анна Волкова', position: 'управляющий', phone: '+79007654321', isOwner: true };
export const ANNAS_SESSION = createToken();
/** As if it had ended long ago. */
export const NOBODYS_SESSION = createToken();

export function cookieOf(session: string): { readonly cookie: string } {
  return { cookie: `rms_session=${session}` };
}

/** What the browser of Anna sends along. */
export const AS_ANNA = cookieOf(ANNAS_SESSION);

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

/** Only these people are signed in, each with a session of their own. */
export function createPeople(sessions: ReadonlyMap<string, SignedInUser>, changes: Partial<PeopleOptions> = {}): PeopleOptions {
  return {
    findSession: async (token) => sessions.get(token),
    signIn: notExpected,
    endSession: notExpected,
    lookAtInvitation: notExpected,
    acceptInvitation: notExpected,
    addPerson: notExpected,
    correctPerson: notExpected,
    giveInvitation: notExpected,
    isSecure: false,
    ...changes,
  };
}

/** For a server that nobody but Anna uses. */
export function createOnlyAnna(changes: Partial<PeopleOptions> = {}): PeopleOptions {
  return createPeople(new Map([[ANNAS_SESSION, ANNA]]), changes);
}
