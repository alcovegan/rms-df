import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { expect, test } from 'vitest';

import { REPOSITORY_ROOT } from './settings.ts';
import { readServerPassword, serverDatabaseUrl, withoutDatabaseVariables } from './server-database.ts';

const PORT = 14812;

test('the server works under a role of its own, not under the one of the owner', () => {
  const { username, password, host, pathname } = new URL(serverDatabaseUrl({}, PORT));

  expect({ username, host, pathname }).toEqual({ username: 'rms_app', host: '127.0.0.1:14812', pathname: '/rms' });
  expect(password).toBe(readServerPassword({}));
});

test('a password of our own gets into the address whole, whatever characters it has', () => {
  const environment = { DATABASE_APP_PASSWORD: 'p@ss/w:rd#1%' };

  expect(decodeURIComponent(new URL(serverDatabaseUrl(environment, PORT)).password)).toBe('p@ss/w:rd#1%');
});

test.each(['пароль-секрет', 'two secret words', 'secret\n'])('a password that cannot be used is refused without being named: %j', (password) => {
  const read = () => readServerPassword({ DATABASE_APP_PASSWORD: password });

  expect(read).toThrow(/DATABASE_APP_PASSWORD/);
  expect(read).not.toThrow(/секрет|secret/);
});

test('the other programs learn neither the password nor the address of the database', () => {
  const environment = { PATH: '/bin', DATABASE_PORT: '14812', DATABASE_APP_PASSWORD: 'secret', DATABASE_URL: 'postgres://rms:rms@host/rms' };

  expect(withoutDatabaseVariables(environment)).toEqual({ PATH: '/bin', DATABASE_PORT: '14812' });
});

test('.env.example, copied as it is, changes nothing', () => {
  const example = parseEnv(readFileSync(`${REPOSITORY_ROOT}.env.example`, 'utf8'));

  expect(example).toHaveProperty('DATABASE_APP_PASSWORD');
  expect(readServerPassword(example)).toBe(readServerPassword({}));
});
