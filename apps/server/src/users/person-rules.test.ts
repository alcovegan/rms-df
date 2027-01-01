import { expect, test } from 'vitest';

import { isPhoneTaken, type PersonCorrection, planPersonCorrection, type StoredPerson } from './person-rules.ts';

const ANNA: StoredPerson = { id: 'anna', name: 'Анна', position: 'управляющий', phone: '+79001234567' };
const BORIS: StoredPerson = { id: 'boris', name: 'Борис', position: 'помощник', phone: null };
const PEOPLE = [ANNA, BORIS];
const correct = (change: Partial<PersonCorrection['wanted']>, seen: Partial<PersonCorrection['seen']> = {}) =>
  planPersonCorrection(PEOPLE, { id: 'boris', wanted: { name: 'Борис', position: 'помощник', phone: '+79007654321', ...change }, seen: { ...BORIS, ...seen } });

test('only what is different is changed, together with what it was', () => {
  expect(correct({ name: 'Борис Орлов' })).toEqual({
    state: 'planned',
    content: {
      changedUserId: 'boris',
      name: 'Борис',
      changes: [
        { field: 'name', from: 'Борис', to: 'Борис Орлов' },
        { field: 'phone', from: null, to: '+79007654321' },
      ],
      lines: [],
    },
  });
});

test('the same correction again changes nothing, whatever was seen', () => {
  const again = { id: 'anna', wanted: { name: 'Анна', position: 'управляющий', phone: '+79001234567' }, seen: { name: 'Аня', position: 'помощник', phone: null } };
  expect(planPersonCorrection(PEOPLE, again)).toEqual({ state: 'unchanged' });
});

test.each([{ name: 'Боря' }, { position: 'повар' }, { phone: '+79000000000' }])('somebody else has corrected it meanwhile: %j was seen', (seen) => {
  expect(correct({}, seen)).toMatchObject({ reason: 'changed_meanwhile' });
});

test('the number of somebody else is refused, and nobody is refused their own', () => {
  expect(correct({ phone: '+79001234567' })).toMatchObject({ reason: 'phone_taken' });
  expect(isPhoneTaken(PEOPLE, '+79001234567', 'anna')).toBe(false);
  expect(isPhoneTaken(PEOPLE, '+79001234567', 'new')).toBe(true);
});

test('nobody has this id', () => {
  expect(planPersonCorrection([ANNA], { id: 'boris', wanted: { name: 'Б', position: 'п', phone: '+79007654321' }, seen: BORIS })).toMatchObject({ reason: 'not_found' });
});
