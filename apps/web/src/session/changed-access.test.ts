import { beforeEach, expect, test, vi } from 'vitest';

import { forgetEverything, watchForgetting } from '../lib/forgetting.ts';
import { createMemory } from '../lib/use-question.ts';
import type { SessionAnswer } from './ask-session.ts';
import { rightsOf } from './person-context.ts';
import type { Person } from './person.ts';
import { createSession } from './session.ts';

type Access = NonNullable<Person['access']>;
const RIVER = { id: 'river', name: 'Самовар на Заречной' };
const LAKE = { id: 'lake', name: 'Самовар на Озёрной' };
const at = (role: Access['role'], ...venues: readonly { id: string; name: string }[]): Access => ({ role, scope: { wholeGroup: false, cities: [], venues: [...venues] } });
const DARIA: Person = { id: 'daria', name: 'Дарья', position: 'управляющий', phone: null, isOwner: false, access: at('manager', RIVER) };

const forget = vi.fn<() => void>();
beforeEach(() => void forget.mockClear());

async function seeing(...people: readonly (Person | null)[]) {
  const answers = people.map((user): SessionAnswer => ({ state: 'answered', data: { user } }));
  const session = createSession({ storage: undefined, ask: async () => answers.shift() ?? { state: 'server-down' }, forget });
  for (const _ of people) await session.check();
  return session;
}

test.each<[string, Person | null]>([
  ['another role', { ...DARIA, access: at('chef', RIVER) }],
  ['another place', { ...DARIA, access: at('manager', LAKE) }],
  ['one more place', { ...DARIA, access: at('manager', RIVER, LAKE) }],
  ['no role any more', { ...DARIA, access: null }],
  ['another person', { ...DARIA, id: 'egor' }],
  ['nobody', null],
])('%s: everything read before is forgotten', async (_what, next) => {
  await seeing(DARIA, next);
  expect(forget).toHaveBeenCalledOnce();
});

test.each<[string, Person]>([
  ['nothing new', DARIA],
  ['another name of a venue', { ...DARIA, access: at('manager', { ...RIVER, name: 'Самовар' }) }],
  ['another position', { ...DARIA, position: 'директор' }],
])('%s: nothing is forgotten', async (_what, next) => {
  const session = await seeing(DARIA, next);
  expect(forget).not.toHaveBeenCalled();
  expect(session.getState().person).toEqual(next);
});

test('it is forgotten before anybody hears of the new role', async () => {
  const session = await seeing(DARIA);
  const heard: number[] = [];
  session.subscribe(() => heard.push(forget.mock.calls.length));
  session.begin({ ...DARIA, access: null });
  expect(heard).toEqual([1]);
});

test('a memory is empty after that, and an answer from before is known as such', () => {
  const memory = createMemory<string>();
  memory.data = 'остатки Озёрной';
  const isForgotten = watchForgetting();
  expect(isForgotten()).toBe(false);
  forgetEverything();
  expect(memory.data).toBeUndefined();
  expect(isForgotten()).toBe(true);
  expect(watchForgetting()()).toBe(false);
});

test('what a person may do', () => {
  const chef = rightsOf({ access: at('chef', RIVER) });
  expect([chef.may('stock'), chef.may('stock', 'decides'), chef.may('purchase_orders'), chef.may('recipes', 'decides'), chef.mayForAll('recipes', 'decides')]).toEqual([true, false, false, true, false]);
  expect(rightsOf({ access: { role: 'chef', scope: { wholeGroup: true, cities: [], venues: [] } } })).toMatchObject({ isWholeGroup: true });
  expect(rightsOf({ access: null }).may('menu')).toBe(false);
});
