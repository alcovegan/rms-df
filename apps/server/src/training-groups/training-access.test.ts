import { readPhone } from '@rms/domain';
import { expect, test } from 'vitest';

import { groupC } from './group-c.ts';
import { TRAINING_PASSWORD } from './group-content.ts';
import { groupM } from './group-m.ts';
import { findMissingAccess, findTakenPhone, type StoredAccess } from './training-access.ts';

const { access = [] } = groupM;
const WHOLE: StoredAccess[] = access.map(({ userId, phone, isOwner = false }) => ({ userId, phone, isOwner, hasPassword: true }));
const change = (place: number, of: Partial<StoredAccess>) => WHOLE.map((one, index) => (index === place ? { ...one, ...of } : one));

test.each([['М', groupM], ['С', groupC]])('everybody of group %s can sign in, and its owner is the owner', (_name, group) => {
  expect(new Set(group.access?.map(({ userId }) => userId))).toEqual(new Set(group.users.map(({ id }) => id)));
  const owners = group.access?.filter(({ isOwner }) => isOwner).map(({ userId }) => userId);
  expect(owners).toEqual(group.users.filter(({ position }) => position === 'владелец').map(({ id }) => id));
});

test('no number is used twice, and nobody can have one of them', () => {
  const phones = [...access, ...(groupC.access ?? [])].map(({ phone }) => phone);
  expect(new Set(phones).size).toBe(phones.length);
  expect(phones.filter((phone) => readPhone(phone) !== phone || !phone.startsWith('+7000000'))).toEqual([]);
  expect(TRAINING_PASSWORD).toBe('rms-training');
});

test('a whole group gets nothing', () => {
  expect(findMissingAccess(WHOLE, access)).toEqual([]);
});

test('a group from before gets everything. Its owner is one already, the migration has seen to that', () => {
  const before = WHOLE.map(({ userId, isOwner }) => ({ userId, phone: null, isOwner, hasPassword: false }));
  expect(findMissingAccess(before, access)).toEqual(access.map(({ userId, phone }) => ({ userId, phone, needsPassword: true })));
  expect(findMissingAccess([], access)).toEqual(access.map((one) => ({ ...one, needsPassword: true })));
});

test('a number and a password of their own stay', () => {
  expect(findMissingAccess(change(0, { phone: '+79001234567' }), access)).toEqual([]);
  expect(findMissingAccess(change(0, { phone: null }), access)).toEqual([{ userId: access[0]?.userId, phone: access[0]?.phone, needsPassword: false }]);
});

test('the number of somebody else stays theirs', () => {
  const taken = [...change(0, { phone: null }), { userId: 'somebody', phone: access[0]?.phone ?? '', isOwner: false, hasPassword: false }];
  expect(findMissingAccess(taken, access)).toEqual([]);
});

test('a number of the group that somebody else has is found, whoever of the group has it is no stranger', () => {
  const owner = { userId: 'vera', phone: '+79001234567', isOwner: true, hasPassword: true };
  expect(findTakenPhone([owner], access)).toBeUndefined();
  expect(findTakenPhone([...WHOLE, owner, { ...owner, userId: 'nobody', phone: null }], access)).toBeUndefined();
  const taken = { ...owner, phone: access[1]?.phone ?? '' };
  expect(findTakenPhone([owner, taken], access)).toBe(taken);
});
