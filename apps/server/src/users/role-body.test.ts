import { expect, test } from 'vitest';

import { correctedPersonSchema, newPersonSchema } from './people-schemas.ts';

const [CITY, VENUE] = ['019b7000-0000-7000-8000-000000010001', '019b7000-0000-7000-8000-00000001030a'];
const PERSON = { id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10', name: 'Дарья', position: 'повар', phone: '+79001234567' };
const ROLE = { role: 'manager', wholeGroup: false, cityIds: [CITY], venueIds: [VENUE] };
const SEEN = { name: 'Дарья', position: 'повар', phone: null };
const isNew = (role: unknown) => newPersonSchema.safeParse({ ...PERSON, role }).success;

test.each([[null], [ROLE], [{ ...ROLE, cityIds: [] }], [{ ...ROLE, venueIds: [] }], [{ role: 'buyer', wholeGroup: true, cityIds: [], venueIds: [] }]])('%j is a role', (role) => {
  expect(isNew(role)).toBe(true);
});

test.each([
  ['an owner', { ...ROLE, role: 'owner' }],
  ['an unknown role', { ...ROLE, role: 'waiter' }],
  ['the whole group and a place', { ...ROLE, wholeGroup: true }],
  ['no place at all', { ...ROLE, cityIds: [], venueIds: [] }],
  ['a place that is no id', { ...ROLE, cityIds: ['Лесногорье'] }],
  ['half of it', { role: 'manager', wholeGroup: false, cityIds: [CITY] }],
  ['only the name', 'manager'],
])('%s is none', (_what, role) => {
  expect(isNew(role)).toBe(false);
});

test('a body from before the roles says nothing about them', () => {
  expect(newPersonSchema.parse(PERSON)).not.toHaveProperty('role');
  const { id: _id, ...values } = PERSON;
  expect(correctedPersonSchema.parse({ ...values, seen: SEEN })).toEqual({ wanted: values, seen: SEEN });
});

test('whoever corrects a role says which one they have seen, and ids are written in small letters', () => {
  const { id: _id, ...values } = PERSON;
  expect(correctedPersonSchema.safeParse({ ...values, role: ROLE, seen: SEEN }).success).toBe(false);
  expect(correctedPersonSchema.parse({ ...values, role: { ...ROLE, venueIds: [VENUE.toUpperCase()] }, seen: { ...SEEN, role: null } })).toEqual({ wanted: { ...values, role: ROLE }, seen: { ...SEEN, role: null } });
});
