import type { GivenRole } from '@rms/domain';

import type { PeopleOptions } from '../../app.ts';
import type { SignedInUser } from '../identify-user.ts';
import { createToken } from '../token.ts';

/** An owner: the tests of the addresses are about something else than who may ask them. */
export const ANNA: SignedInUser = { id: '019b7000-0000-7000-8000-000000000501', name: 'Анна Волкова', position: 'управляющий', phone: '+79007654321', isOwner: true };
export const ANNAS_SESSION = createToken();
/** As if it had ended long ago. */
export const NOBODYS_SESSION = createToken();

export function cookieOf(session: string): { readonly cookie: string } {
  return { cookie: `rms_session=${session}` };
}

/** What the list of the people says about the role of somebody who has none. */
export const NO_ROLE = { role: null, roles: [] };

/** An answer without the roles that are empty, for the tests that are not about roles. */
export function withoutEmptyRoles(body: string): unknown {
  return JSON.parse(body, (key: string, value: unknown) => ((key === 'role' && value === null) || (key === 'roles' && Array.isArray(value) && value.length === 0) ? undefined : value));
}

interface OneRole {
  readonly role: GivenRole;
  readonly wholeGroup: boolean;
  readonly cities: readonly { readonly id: string; readonly name: string }[];
  readonly venues: readonly { readonly id: string; readonly name: string }[];
  /** Ids of venues. */
  readonly worksIn: readonly string[];
}

/** Somebody with this one role, as it is told before ticket 20 (`role`) and after it (`roles`). Spread in. */
export function withRole(role: OneRole | null) {
  return { role, roles: role ? [{ ...role, worksIn: role.worksIn.map((id) => ({ id, cityId: id })) }] : [] };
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
