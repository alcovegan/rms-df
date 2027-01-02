import { expect, test, vi } from 'vitest';

import type { SendingOutcome } from '../forms/send.ts';
import { toSeenPerson } from './ask-employees.ts';
import { findPersonMistakes, isPersonUnchanged, type PersonRole, type SeenPerson } from './entered-person.ts';
import { createPersonForm, type SentPerson } from './person-form.ts';
import { describeRoleAlone, describeRoleChange } from './role-words.ts';

const MANAGER: PersonRole = { role: 'manager', wholeGroup: false, cityIds: ['forest'], venueIds: [] };
const GLEB: SeenPerson = { name: 'Глеб Воронцов', position: 'управляющий', phone: '+79001234567', role: MANAGER };

function open(id: string | undefined) {
  const send = vi.fn<(sent: SentPerson) => Promise<SendingOutcome<{ id: string }>>>().mockResolvedValue({ state: 'recorded', id: 'new' });
  return { send, form: createPersonForm({ id, owner: 'vera', storage: undefined, send, createId: () => 'new' }) };
}

test('a role that nobody has touched is not sent, also not as seen', async () => {
  const { form, send } = open('gleb');
  form.type({ position: 'директор' }, GLEB);
  await form.send(GLEB);
  const { role: _role, ...seen } = GLEB;
  expect(send.mock.lastCall?.[0].body).toEqual({ ...seen, position: 'директор', seen });
});

test('a new role goes together with the one that was seen', async () => {
  const { form, send } = open('gleb');
  form.type({ role: { ...MANAGER, role: 'chef', wholeGroup: true } }, GLEB);
  await form.send(GLEB);
  expect(send.mock.lastCall?.[0].body).toMatchObject({ role: { role: 'chef', wholeGroup: true, cityIds: [], venueIds: [] }, seen: { role: MANAGER } });
});

test('a role is taken away', async () => {
  const { form, send } = open('gleb');
  form.type({ role: null }, GLEB);
  expect(isPersonUnchanged(form.getState().entered)).toBe(false);
  await form.send(GLEB);
  expect(send.mock.lastCall?.[0].body).toMatchObject({ role: null, seen: { role: MANAGER } });
});

test('chosen and taken back, or in another order: nothing has changed', () => {
  const { form } = open('gleb');
  const seen = { ...GLEB, role: { ...MANAGER, venueIds: ['a', 'b'] } };
  form.type({ role: { ...MANAGER, venueIds: ['b', 'a'] } }, seen);
  expect(isPersonUnchanged(form.getState().entered)).toBe(true);
});

test('a role has to work somewhere', () => {
  const values = { name: 'Глеб', position: 'повар', phone: '+79001234567' };
  expect(findPersonMistakes({ ...values, role: { ...MANAGER, cityIds: [] } })).toEqual({ place: 'missing' });
  expect(findPersonMistakes({ ...values, role: { ...MANAGER, cityIds: [], wholeGroup: true } })).toEqual({});
  expect(findPersonMistakes({ ...values, role: MANAGER })).toEqual({});
  expect(findPersonMistakes({ ...values, role: null })).toEqual({});
});

test('the role of an owner is not a matter of the form', () => {
  const owner = { id: 'vera', name: 'Вера', position: 'владелец', phone: null, isOwner: true, access: 'active', role: { role: 'owner', wholeGroup: true, cities: [], venues: [] } } as const;
  expect(toSeenPerson({ ...owner, role: { ...owner.role, cities: [], venues: [] } })).not.toHaveProperty('role');
});

test('in words', () => {
  const placed = { role: 'manager', wholeGroup: false, placeNames: ['Лесногорье'] } as const;
  expect(describeRoleAlone(placed)).toBe('Роль «Управляющий», Лесногорье');
  expect(describeRoleAlone({ ...placed, wholeGroup: true, placeNames: [] })).toBe('Роль «Управляющий», вся группа');
  expect(describeRoleAlone(null)).toBe('Роли нет');
  expect(describeRoleChange('Глеб Воронцов', null, placed)).toEqual({ change: 'Глеб Воронцов: роль «Управляющий», Лесногорье', before: 'Раньше роли не было' });
  expect(describeRoleChange('Глеб Воронцов', placed, null)).toEqual({ change: 'Глеб Воронцов: роль снята', before: 'Раньше: роль «Управляющий», Лесногорье' });
});
