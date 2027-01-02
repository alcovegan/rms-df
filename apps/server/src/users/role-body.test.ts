import { expect, test } from 'vitest';

import { correctedPersonSchema, newPersonSchema } from './people-schemas.ts';

const [CITY, VENUE] = ['019b7000-0000-7000-8000-000000010001', '019b7000-0000-7000-8000-00000001030a'];
const PERSON = { id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10', name: 'Дарья', position: 'повар', phone: '+79001234567' };
const ROLE = { role: 'manager', wholeGroup: false, cityIds: [CITY], venueIds: [VENUE] };
const SEEN = { name: 'Дарья', position: 'повар', phone: null };
const { id: _id, ...VALUES } = PERSON;
const isNew = (roles: unknown) => newPersonSchema.safeParse({ ...PERSON, roles }).success;

test.each([[[]], [[ROLE]], [[{ ...ROLE, cityIds: [] }]], [[{ ...ROLE, venueIds: [] }]], [[ROLE, { role: 'buyer', wholeGroup: true, cityIds: [], venueIds: [] }]]])('%j are roles', (roles) => {
  expect(isNew(roles)).toBe(true);
});

test.each([
  ['an owner', [{ ...ROLE, role: 'owner' }]],
  ['an unknown role', [{ ...ROLE, role: 'waiter' }]],
  ['the whole group and a place', [{ ...ROLE, wholeGroup: true }]],
  ['no place at all', [ROLE, { ...ROLE, role: 'buyer', cityIds: [], venueIds: [] }]],
  ['a place that is no id', [{ ...ROLE, cityIds: ['Лесногорье'] }]],
  ['half of it', [{ role: 'manager', wholeGroup: false, cityIds: [CITY] }]],
  ['only the name', ['manager']],
  ['the same role twice, also for different places', [ROLE, { ...ROLE, cityIds: [] }]],
  ['one that is no list', ROLE],
  ['null', null],
])('%s are none', (_what, roles) => {
  expect(isNew(roles)).toBe(false);
});

test('a body without roles says nothing about them', () => {
  expect(newPersonSchema.parse(PERSON)).not.toHaveProperty('roles');
  expect(correctedPersonSchema.parse({ ...VALUES, seen: SEEN })).toEqual({ wanted: VALUES, seen: SEEN });
});

test.each([null, ROLE])('a body from before there could be several is refused and not taken for one without roles: %j', (role) => {
  expect(newPersonSchema.safeParse({ ...PERSON, role }).success).toBe(false);
  expect(newPersonSchema.safeParse({ ...PERSON, role, roles: [] }).success).toBe(false);
  expect(correctedPersonSchema.safeParse({ ...VALUES, role, seen: { ...SEEN, role: null } }).success).toBe(false);
  expect(correctedPersonSchema.safeParse({ ...VALUES, roles: [], seen: { ...SEEN, roles: [], role } }).success).toBe(false);
});

test('whoever corrects roles says which ones they have seen, and ids are written in small letters', () => {
  expect(correctedPersonSchema.safeParse({ ...VALUES, roles: [ROLE], seen: SEEN }).success).toBe(false);
  expect(correctedPersonSchema.parse({ ...VALUES, roles: [{ ...ROLE, venueIds: [VENUE.toUpperCase()] }], seen: { ...SEEN, roles: [] } })).toEqual({ wanted: { ...VALUES, roles: [ROLE] }, seen: { ...SEEN, roles: [] } });
});
