import { expect, test } from 'vitest';

import { readServerSettings } from './settings.ts';

const DATABASE_URL = 'postgres://rms:secret@127.0.0.1:14812/rms';

test('reads the port and the address of the database', () => {
  expect(readServerSettings({ PORT: '14810', DATABASE_URL })).toMatchObject({ port: 14810, databaseUrl: DATABASE_URL });
});

test.each([undefined, '', 'abc', '0', '70000', '14810.5'])('refuses PORT=%s and names the variable', (port) => {
  expect(() => readServerSettings({ PORT: port, DATABASE_URL })).toThrow(/PORT/);
});

test('refuses to start without DATABASE_URL', () => {
  expect(() => readServerSettings({ PORT: '14810' })).toThrow(/DATABASE_URL/);
});

test('does not print a wrong DATABASE_URL: it may contain a password', () => {
  const start = () => readServerSettings({ PORT: '14810', DATABASE_URL: 'mysql://rms:secret@127.0.0.1/rms' });

  expect(start).toThrow(/DATABASE_URL/);
  expect(start).not.toThrow(/secret/);
});
