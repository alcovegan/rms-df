import { expect, test, vi } from 'vitest';

import type { SendingOutcome } from '../forms/send.ts';
import { toSeenPerson } from './ask-employees.ts';
import { isPersonUnchanged, type PersonRole, type SeenPerson } from './entered-person.ts';
import { createPersonForm, type SentPerson } from './person-form.ts';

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

test('chosen and taken back, or in another order: nothing has changed', () => {
  const { form } = open('gleb');
  const seen = { ...GLEB, role: { ...MANAGER, venueIds: ['a', 'b'] } };
  form.type({ role: { ...MANAGER, venueIds: ['b', 'a'] } }, seen);
  expect(isPersonUnchanged(form.getState().entered)).toBe(true);
});

test('the role of an owner is not a matter of the form', () => {
  const owner = { id: 'vera', name: 'Вера', position: 'владелец', phone: null, isOwner: true, access: 'active', role: { role: 'owner', wholeGroup: true, cities: [], venues: [] } } as const;
  expect(toSeenPerson({ ...owner, role: { ...owner.role, cities: [], venues: [] } })).not.toHaveProperty('role');
});
