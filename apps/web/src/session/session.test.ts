import { expect, test } from 'vitest';

import type { TextStorage } from '../lib/storage.ts';
import type { SessionAnswer } from './ask-session.ts';
import { initialsOf, type Person } from './person.ts';
import { createSession } from './session.ts';

/** What ticket 19 adds to a person: no role. Spread in, so that it is no mistake to a type that does not know it yet. */
const NO_ACCESS = { access: null };
/** What is expected of a remembered person: what the page keeps of an answer is up to its schema. */
const SHOWN_ANNA = { id: 'anna', name: 'Анна Волкова', position: 'управляющий', phone: '+79001234567', isOwner: false };
const ANNA: Person = { ...SHOWN_ANNA, ...NO_ACCESS };
const BORIS: Person = { id: 'boris', name: 'Борис', position: 'помощник', phone: null, isOwner: false, ...NO_ACCESS };

function createStorage(): TextStorage {
  const values = new Map<string, string>();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value), removeItem: (key) => void values.delete(key) };
}
const is = (user: Person | null): SessionAnswer => ({ state: 'answered', data: { user } });
const SERVER_DOWN: SessionAnswer = { state: 'server-down' };

/** The answers come one after the other. */
function open(answers: SessionAnswer[], storage = createStorage()) {
  const session = createSession({ storage, ask: async () => answers.shift() ?? SERVER_DOWN });
  return { session, storage };
}

test('until the server has answered, nobody is shown anything', async () => {
  const { session } = open([is(ANNA)]);
  expect(session.getState()).toMatchObject({ person: undefined, isSettled: false });
  await session.check();
  expect(session.getState()).toMatchObject({ person: SHOWN_ANNA, isSettled: true, hasReplaced: false });
});

test('while the server is away, the page remembers who it was', async () => {
  const { session, storage } = open([is(ANNA)]);
  await session.check();
  const again = open([SERVER_DOWN, is(ANNA)], storage).session;
  await again.check();
  expect(again.getState()).toMatchObject({ person: SHOWN_ANNA, isSettled: true, trouble: 'server-down' });
  await again.check();
  expect(again.getState()).toMatchObject({ person: SHOWN_ANNA, trouble: undefined });
});

test('a session that ends while the page is open leaves the name of its person', async () => {
  const { session } = open([is(ANNA), is(null), is(null)]);
  await session.check();
  await session.check();
  expect(session.getState()).toMatchObject({ person: undefined, ended: SHOWN_ANNA });
  await session.check();
  expect(session.getState(), 'also after the next question').toMatchObject({ ended: SHOWN_ANNA });
  session.begin(ANNA);
  expect(session.getState()).toMatchObject({ person: SHOWN_ANNA, ended: undefined });
});

test('whoever has worked here while the server was away is told that their session is over', async () => {
  const { session, storage } = open([is(ANNA)]);
  await session.check();
  const again = open([SERVER_DOWN, is(null)], storage).session;
  await again.check();
  await again.check();
  expect(again.getState()).toMatchObject({ person: undefined, ended: SHOWN_ANNA });
});

test('whoever was only remembered is simply not signed in', async () => {
  const { session, storage } = open([is(ANNA)]);
  await session.check();
  const again = open([is(null)], storage);
  await again.session.check();
  expect(again.session.getState()).toMatchObject({ person: undefined, ended: undefined });
  expect(storage.getItem('rms:person')).toBeNull();
});

test('somebody else has signed in in another tab', async () => {
  const { session } = open([is(ANNA), is(BORIS), is(BORIS)]);
  await session.check();
  await session.check();
  expect(session.getState()).toMatchObject({ person: BORIS, hasReplaced: true });
  await session.check();
  expect(session.getState().hasReplaced, 'until somebody has read it').toBe(true);
  session.forgetReplaced();
  expect(session.getState().hasReplaced).toBe(false);
});

test('after signing out nothing of the person is remembered', async () => {
  const { session, storage } = open([is(ANNA)]);
  await session.check();
  session.end();
  expect(session.getState()).toMatchObject({ person: undefined, ended: undefined });
  expect(storage.getItem('rms:person')).toBeNull();
});

test('an answer from before signing in says nothing about now', async () => {
  const { promise, resolve } = Promise.withResolvers<SessionAnswer>();
  const session = createSession({ storage: createStorage(), ask: () => promise });
  const checking = session.check();
  session.begin(BORIS);
  resolve(is(null));
  await checking;
  expect(session.getState()).toMatchObject({ person: BORIS, ended: undefined });
});

test('the person stays the same object as long as nothing about them is new', async () => {
  const { session } = open([is(ANNA), is({ ...ANNA }), is({ ...ANNA, isOwner: true })]);
  await session.check();
  const { person } = session.getState();
  await session.check();
  expect(session.getState().person).toBe(person);
  await session.check();
  expect(session.getState().person).toEqual({ ...ANNA, isOwner: true });
});

test('if the server does not answer, whoever the page remembers does not wait for it', async () => {
  const { session: first, storage } = open([is(ANNA)]);
  await first.check();
  const { session } = open([], storage);
  session.settle();
  expect(session.getState()).toMatchObject({ person: SHOWN_ANNA, isSettled: true });
});

test.each([
  ['Анна Волкова', 'АВ'],
  ['анна', 'А'],
  ['Анна Мария Волкова', 'АМ'],
  ['Салтыков-Щедрин', 'СЩ'],
  ['  Ёжиков   «Пётр» ', 'Ё'],
])('%s is %s', (name, initials) => {
  expect(initialsOf(name)).toBe(initials);
});
