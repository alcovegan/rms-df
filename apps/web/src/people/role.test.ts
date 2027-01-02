import { GIVEN_ROLES } from '@rms/domain';
import { describe, expect, test, vi } from 'vitest';

import type { SendingOutcome } from '../forms/send.ts';
import { toSeenPerson } from './ask-employees.ts';
import { findFreeRoles, findPersonMistakes, isPersonUnchanged, type PersonRole, type RoleBlock, type SeenPerson, shownPerson, withNewRole } from './entered-person.ts';
import { createPersonForm, type SentPerson } from './person-form.ts';
import { describeRoleChange, describeRoles } from './role-words.ts';

const MANAGER: PersonRole = { role: 'manager', wholeGroup: false, cityIds: ['forest'], venueIds: [] };
const BUYER: PersonRole = { role: 'buyer', wholeGroup: false, cityIds: [], venueIds: ['a', 'b'] };
const NINA: SeenPerson = { name: 'Нина Ершова', position: 'управляющий', phone: '+79001234567', roles: [BUYER, MANAGER] };
const blocks = (...roles: readonly (PersonRole | (Omit<PersonRole, 'role'> & { role: null }))[]): RoleBlock[] => roles.map((role, key) => ({ ...role, key }));

function open(id: string | undefined) {
  const send = vi.fn<(sent: SentPerson) => Promise<SendingOutcome<{ id: string }>>>().mockResolvedValue({ state: 'recorded', id: 'new' });
  return { send, form: createPersonForm({ id, owner: 'vera', storage: undefined, send, createId: () => 'new' }) };
}

describe('what is sent', () => {
  test('roles that nobody has touched are not, also not as seen', async () => {
    const { form, send } = open('nina');
    form.type({ position: 'директор' }, NINA);
    await form.send(NINA);
    const { roles: _roles, ...seen } = NINA;
    expect(send.mock.lastCall?.[0].body).toEqual({ ...seen, position: 'директор', seen });
  });

  test('all of them go together with all that were seen, without what only the form knows', async () => {
    const { form, send } = open('nina');
    form.type({ roles: blocks(BUYER, { ...MANAGER, role: 'chef', wholeGroup: true }) }, NINA);
    await form.send(NINA);
    expect(send.mock.lastCall?.[0].body.roles).toEqual([BUYER, { role: 'chef', wholeGroup: true, cityIds: [], venueIds: [] }]);
    expect(send.mock.lastCall?.[0].body.seen).toEqual(NINA);
  });

  test('nothing but an empty list takes all of them', async () => {
    const { form, send } = open('nina');
    form.type({ roles: [] }, NINA);
    expect(isPersonUnchanged(form.getState().entered)).toBe(false);
    await form.send(NINA);
    expect(send.mock.lastCall?.[0].body).toMatchObject({ roles: [], seen: { roles: [BUYER, MANAGER] } });
  });
});

test('chosen and taken back, or in another order: nothing has changed', () => {
  const { form } = open('nina');
  form.type({ roles: blocks(MANAGER, { ...BUYER, venueIds: ['b', 'a'] }) }, NINA);
  expect(isPersonUnchanged(form.getState().entered)).toBe(true);
  form.type({ roles: withNewRole(blocks(MANAGER, BUYER)) }, NINA);
  expect(isPersonUnchanged(form.getState().entered), 'a block in which nothing is chosen has to be told').toBe(false);
});

describe('the blocks of the form', () => {
  test('a new one comes last, has nothing chosen and a key of its own, also after another one was taken away', () => {
    const [first, second] = blocks(BUYER, MANAGER) as [RoleBlock, RoleBlock];
    expect(withNewRole([first, second])).toEqual([first, second, { key: 2, role: null, wholeGroup: false, cityIds: [], venueIds: [] }]);
    expect(withNewRole([second]).map(({ key }) => key)).toEqual([1, 2]);
    expect(withNewRole([]).map(({ key }) => key)).toEqual([0]);
  });

  test('a role is offered once', () => {
    expect(findFreeRoles([])).toEqual(GIVEN_ROLES);
    const free = findFreeRoles(blocks(BUYER, MANAGER), 'manager');
    expect(free).toContain('manager');
    expect(free).not.toContain('buyer');
    expect(free).toHaveLength(GIVEN_ROLES.length - 1);
  });

  test('a mistake belongs to its block', () => {
    const values = { ...shownPerson({}, NINA), roles: [...blocks(MANAGER, { ...BUYER, venueIds: [] }), { key: 7, role: null, wholeGroup: false, cityIds: [], venueIds: [] }] };
    expect(findPersonMistakes(values).roles).toEqual(
      new Map([
        [1, { isRoleMissing: false, isPlaceMissing: true }],
        [7, { isRoleMissing: true, isPlaceMissing: true }],
      ]),
    );
    for (const roles of [[], blocks(MANAGER), blocks({ ...MANAGER, cityIds: [], wholeGroup: true })]) expect(findPersonMistakes({ ...values, roles })).toEqual({});
  });
});

test('the role of an owner is not a matter of the form', () => {
  const owner = { id: 'vera', name: 'Вера', position: 'владелец', phone: null, isOwner: true, access: 'active' as const, roles: [{ role: 'owner' as const, wholeGroup: true, cities: [], venues: [] }] };
  expect(toSeenPerson(owner)).not.toHaveProperty('roles');
});

test('in words', () => {
  const placed = { role: 'manager', wholeGroup: false, placeNames: ['Лесногорье'] } as const;
  const [forest, station] = [{ id: 'forest', name: 'Лесногорье' }, { id: 'station', name: 'Самовар на Вокзальной' }];
  expect(describeRoles([{ role: 'buyer', wholeGroup: false, cities: [forest], venues: [] }, { role: 'manager', wholeGroup: false, cities: [], venues: [station] }, { role: 'chef', wholeGroup: true, cities: [], venues: [] }])).toEqual([
    'Роль «Закупщик», Лесногорье',
    'Роль «Управляющий», Самовар на Вокзальной',
    'Роль «Шеф-повар», вся группа',
  ]);
  expect(describeRoles([])).toEqual(['Роли нет']);
  expect(describeRoleChange('Нина Ершова', null, placed)).toEqual({ change: 'Нина Ершова: роль «Управляющий», Лесногорье', before: undefined });
  expect(describeRoleChange('Нина Ершова', placed, null)).toEqual({ change: 'Нина Ершова: роль «Управляющий» снята', before: 'Раньше: роль «Управляющий», Лесногорье' });
});
