import { GROUP_SECTIONS, levelAt, type Role } from '@rms/domain';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { forgetEverything, watchForgetting } from '../lib/forgetting.ts';
import { createMemory } from '../lib/use-question.ts';
import type { SessionAnswer } from './ask-session.ts';
import { rightsOf } from './person-context.ts';
import { type Person, personSchema } from './person.ts';
import { createSession } from './session.ts';

type Access = NonNullable<Person['access']>;
const RIVER = { id: 'river', name: 'Самовар на Заречной' };
const LAKE = { id: 'lake', name: 'Самовар на Озёрной' };
interface Given {
  readonly role: Role;
  /** Undefined: the whole group. */
  readonly venues?: readonly { readonly id: string; readonly name: string }[];
}
const levelsOf = (roles: readonly Role[]) => Object.fromEntries(GROUP_SECTIONS.map((section) => [section, levelAt(roles.map((role) => ({ role, scope: 'group' })), section, null)]));
/** As the server tells it. */
const withRoles = (...given: readonly Given[]): Extract<Access, { readonly roles: unknown }> => {
  const everywhere = given.filter(({ venues }) => !venues).map(({ role }) => role);
  const ids = new Set(given.flatMap(({ venues = [] }) => venues.map(({ id }) => id)));
  const at = (id: string) => given.filter(({ venues }) => !venues || venues.some((venue) => venue.id === id)).map(({ role }) => role);
  return {
    roles: given.map(({ role, venues }) => ({ role, wholeGroup: !venues, cities: [], venues: [...(venues ?? [])] })),
    everywhere: levelsOf(everywhere),
    venues: [...ids].map((id) => ({ id, levels: levelsOf(at(id)) })),
  };
};
const at = (role: Role, ...venues: readonly { id: string; name: string }[]) => withRoles({ role, venues });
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
  ['one more role', { ...DARIA, access: withRoles({ role: 'manager', venues: [RIVER] }, { role: 'buyer', venues: [RIVER] }) }],
  ['a new venue in the city of the role', { ...DARIA, access: { ...at('manager', RIVER), venues: [...at('manager', RIVER, LAKE).venues] } }],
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

describe('what a person may do', () => {
  const [S, F] = [{ id: 'station', name: 'Вокзальная' }, { id: 'forest', name: 'Лесная' }];
  const nina = rightsOf({ access: withRoles({ role: 'manager', venues: [S] }, { role: 'buyer', venues: [S, F] }) });

  test('somewhere, at one place, or at one of several', () => {
    expect([nina.may('stock', 'decides'), nina.may('stock', 'decides', S.id), nina.may('stock', 'sees', F.id), nina.may('stock', 'sees', [F.id, S.id]), nina.may('stock', 'sees', [])]).toEqual([true, true, false, true, false]);
    expect([nina.may('goods_receipts', 'decides', F.id), nina.may('goods_receipts', 'sees', 'foreign'), nina.may('goods_receipts', 'sees', null)]).toEqual([true, false, false]);
  });

  test('two things at one place are more than one here and the other there', () => {
    const needs = [{ section: 'cost', level: 'sees' }, { section: 'goods_receipts', level: 'sees' }] as const;
    const apart = rightsOf({ access: withRoles({ role: 'chef', venues: [S] }, { role: 'buyer', venues: [F] }) });
    expect([nina.mayAll(needs), apart.may('cost'), apart.may('goods_receipts'), apart.mayAll(needs)]).toEqual([true, true, true, false]);
    expect([apart.mayAll(needs, S.id), nina.mayAll(needs, F.id)]).toEqual([false, false]);
  });

  test('for the whole group only with a role for all of it, and that counts in every venue', () => {
    const chef = rightsOf({ access: withRoles({ role: 'chef' }, { role: 'manager', venues: [S] }) });
    expect([chef.mayForAll('recipes', 'decides'), chef.mayForAll('stock', 'decides'), chef.may('recipes', 'decides', 'foreign')]).toEqual([true, false, true]);
    expect(nina.mayForAll('recipes')).toBe(false);
  });

  test('where a section is closed beside another one', () => {
    const receiving = { section: 'goods_receipts', level: 'decides' } as const;
    expect(nina.mayBeside(receiving, 'stock')).toBe(true);
    for (const access of [at('manager', S), withRoles({ role: 'owner' }), null]) expect(rightsOf({ access }).mayBeside(receiving, 'stock')).toBe(false);
  });

  test('a role in a city without venues opens its sections all the same', () => {
    expect(rightsOf({ access: at('manager') }).may('stock')).toBe(true);
    expect(rightsOf({ access: null }).may('menu')).toBe(false);
  });

  test('a server from before there could be several roles tells one of them', () => {
    const river = rightsOf({ access: { role: 'chef', scope: { wholeGroup: false, cities: [], venues: [RIVER] } } });
    // Which venues stand in a city it does not say: whatever it shows at all belongs to the person.
    expect([river.may('stock'), river.may('stock', 'sees', 'in the city'), river.may('stock', 'decides'), river.mayForAll('recipes', 'decides')]).toEqual([true, true, false, false]);
    expect(rightsOf({ access: { role: 'chef', scope: { wholeGroup: true, cities: [], venues: [] } } }).mayForAll('recipes', 'decides')).toBe(true);
  });
});

test('of an answer that tells it both ways the page reads the several roles', () => {
  const both = { ...DARIA, access: { ...at('manager', RIVER), role: 'owner', scope: { wholeGroup: true, cities: [], venues: [] }, sections: {} } };
  expect(personSchema.parse(both)).toEqual(DARIA);
  const before = { ...DARIA, access: { role: 'manager', scope: { wholeGroup: false, cities: [], venues: [RIVER] } } };
  expect(personSchema.parse(before)).toEqual(before);
});
