import { type App, buildApp, type PeopleOptions, type StockOptions } from '../../app.ts';
import type { SignedInUser } from '../identify-user.ts';
import { createToken } from '../token.ts';

export const VERA: SignedInUser = { id: '019b7000-0000-7000-8000-000000010501', name: 'Вера Самойлова', position: 'владелец', phone: '+79001234567', isOwner: true };
export const BORIS: SignedInUser = { id: '019b7000-0000-7000-8000-000000010502', name: 'Борис Орлов', position: 'управляющий', phone: null, isOwner: false };
export const VERAS_SESSION = createToken();
export const BORIS_SESSION = createToken();

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

/** The server without a database. Vera and Boris are signed in, each in a browser of their own. */
export function buildPeopleApp(people: Partial<PeopleOptions> = {}, stock: Partial<StockOptions> = {}): Promise<App> {
  return buildApp({
    readDatabaseTime: async () => '2027-01-01T10:00:00.000Z',
    people: {
      findSession: async (token) => new Map([[VERAS_SESSION, VERA], [BORIS_SESSION, BORIS]]).get(token),
      signIn: notExpected,
      endSession: notExpected,
      lookAtInvitation: notExpected,
      acceptInvitation: notExpected,
      addPerson: notExpected,
      correctPerson: notExpected,
      giveInvitation: notExpected,
      isSecure: false,
      ...people,
    },
    stock: {
      readUsers: async () => [VERA, BORIS],
      findUser: async (id) => [VERA, BORIS].find((user) => user.id === id),
      recordDocument: notExpected,
      reader: { readWarehouses: async () => [], readStockItems: notExpected, readStock: notExpected, readAuditLog: notExpected },
      ...stock,
    },
  });
}

export function cookieOf(session: string): { readonly cookie: string } {
  return { cookie: `rms_session=${session}` };
}
