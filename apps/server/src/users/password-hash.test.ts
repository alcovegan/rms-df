import { scryptSync } from 'node:crypto';

import { expect, test } from 'vitest';

import { hashPassword, isPasswordOf } from './password-hash.ts';

test('a password is recognised, and another one is not', async () => {
  const stored = await hashPassword('rms-training');
  expect(await isPasswordOf(stored, 'rms-training')).toBe(true);
  expect(await isPasswordOf(stored, 'rms-training ')).toBe(false);
  expect(await isPasswordOf(stored, 'RMS-training')).toBe(false);
});

test('the same password is kept differently every time, with the numbers that it was made with', async () => {
  const [one, other] = await Promise.all([hashPassword('rms-training'), hashPassword('rms-training')]);
  expect(one).not.toBe(other);
  const [, salt = '', key] = /^scrypt\$32768\$8\$1\$([\w-]{22})\$([\w-]{86})$/.exec(one) ?? [];
  const expected = scryptSync('rms-training', Buffer.from(salt, 'base64url'), 64, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  expect(key).toBe(expected.toString('base64url'));
});

test('a hash with other numbers still works', async () => {
  const salt = Buffer.from('0123456789abcdef');
  const key = scryptSync('long ago', salt, 32, { N: 1024, r: 4, p: 2 });
  expect(await isPasswordOf(`scrypt$1024$4$2$${salt.toString('base64url')}$${key.toString('base64url')}`, 'long ago')).toBe(true);
});

test('one letter written in two ways is one letter', async () => {
  expect(await isPasswordOf(await hashPassword('мой пароль'), 'мои\u0306 пароль')).toBe(true);
});

test('nobody has any password, and that takes as long as a wrong one', async () => {
  expect(await isPasswordOf(undefined, '')).toBe(false);
  const stored = await hashPassword('rms-training');
  const measure = async (of: string | undefined) => {
    const times: number[] = [];
    for (let round = 0; round < 5; round += 1) {
      const start = performance.now();
      await isPasswordOf(of, 'wrong password');
      times.push(performance.now() - start);
    }
    return Math.min(...times);
  };
  const [nobody, somebody] = [await measure(undefined), await measure(stored)];
  expect(nobody).toBeGreaterThan(somebody / 2);
});

test('a broken hash is an error that does not show it', async () => {
  await expect(isPasswordOf('scrypt$secret', 'any')).rejects.toThrow(/^A stored password hash cannot be read$/);
});
