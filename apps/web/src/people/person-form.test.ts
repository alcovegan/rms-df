import { expect, test, vi } from 'vitest';

import type { SendingOutcome } from '../forms/send.ts';
import { findPersonMistakes, isPersonUnchanged, type SeenPerson } from './entered-person.ts';
import { createPersonForm, type SentPerson } from './person-form.ts';

const ANNA: SeenPerson = { name: 'Анна', position: 'повар', phone: '+79001234567' };

function open(id: string | undefined) {
  const send = vi.fn<(sent: SentPerson) => Promise<SendingOutcome<{ id: string }>>>().mockResolvedValue({ state: 'recorded', id: 'new' });
  const form = createPersonForm({ id, owner: 'vera', storage: undefined, send, createId: () => 'new' });
  return { form, send };
}

test('somebody new is sent in the name of the owner, with the number in the one spelling', async () => {
  const { form, send } = open(undefined);
  form.type({ name: '  Анна  Волкова' }, undefined);
  form.type({ position: 'повар' }, undefined);
  form.type({ phone: '8 (900) 123-45-67' }, undefined);
  await form.send(undefined);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.lastCall?.[0]).toMatchObject({ userId: 'vera', body: { id: 'new', name: 'Анна Волкова', position: 'повар', phone: '+79001234567' } });
});

test('a correction says what was seen, and a field that nobody has touched follows the others', async () => {
  const { form, send } = open('anna');
  form.type({ name: 'Анна Волкова' }, ANNA);
  // Somebody else has corrected the position meanwhile.
  await form.send({ ...ANNA, position: 'управляющий' });
  expect(send.mock.lastCall?.[0].body).toMatchObject({ name: 'Анна Волкова', position: 'управляющий', phone: '+79001234567', seen: ANNA });
});

test('the same number in another spelling changes nothing', () => {
  const { form } = open('anna');
  form.type({ phone: '8 900 1234567' }, ANNA);
  expect(isPersonUnchanged(form.getState().entered)).toBe(true);
  form.type({ phone: '8 900 1234568' }, ANNA);
  expect(isPersonUnchanged(form.getState().entered)).toBe(false);
});

test('what keeps the form from being sent', () => {
  expect(findPersonMistakes({ name: ' ', position: 'а'.repeat(101), phone: '' })).toEqual({ name: 'missing', position: 'too_long', phone: 'missing' });
  expect(findPersonMistakes({ name: 'Анна', position: 'повар', phone: '12345' })).toEqual({ phone: 'unreadable' });
  expect(findPersonMistakes({ name: 'Анна', position: 'повар', phone: '900 123 45 67' })).toEqual({});
});
