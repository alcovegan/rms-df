import { expect, test } from 'vitest';

import { withoutDatabaseVariables } from './server-database.ts';
import { readDevSettings } from './settings.ts';

test('the commands go to the database that the variables name', () => {
  const { hostname, port, username, pathname } = new URL(readDevSettings({ DATABASE_HOST: 'database', DATABASE_PORT: '5432' }).databaseUrl);

  expect({ hostname, port, username, pathname }).toEqual({ hostname: 'database', port: '5432', username: 'rms', pathname: '/rms' });
});

test.each(['own/er+pass:w@rd=%41', "q'uo\"te $HOME {a} #1?", '~!&*()[]|\\`<>,;^'])('the password of the owner gets into the address whole: %s', (password) => {
  const { hostname, password: written } = new URL(readDevSettings({ DATABASE_OWNER_PASSWORD: password }).databaseUrl);

  expect(decodeURIComponent(written)).toBe(password);
  expect(hostname).toBe('127.0.0.1');
});

test.each(['two words', 'postgres://database', 'database:5432', 'user@database', '::1'])('refuses DATABASE_HOST=%s and names only the variable', (host) => {
  const read = () => readDevSettings({ DATABASE_HOST: host });

  expect(read).toThrow(/DATABASE_HOST/);
  expect(read).not.toThrow(new RegExp(host));
});

test.each(['пароль-секрет', 'secret\n'])('a password of the owner that cannot be used is refused without being named: %j', (password) => {
  const read = () => readDevSettings({ DATABASE_OWNER_PASSWORD: password });

  expect(read).toThrow(/DATABASE_OWNER_PASSWORD/);
  expect(read).not.toThrow(/секрет|secret/);
});

test('the other programs learn nothing about the owner of the database', () => {
  expect(withoutDatabaseVariables({ PATH: '/bin', DATABASE_HOST: 'database', DATABASE_OWNER_PASSWORD: 'secret' })).toEqual({ PATH: '/bin' });
});
