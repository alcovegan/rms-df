import { expect, test } from 'vitest';

import { readDevSettings } from './settings.ts';

test('without any variables the system uses its own ports', () => {
  expect(readDevSettings({})).toEqual({
    ports: { PORT: 14810, WEB_PORT: 14811, DATABASE_PORT: 14812, TRAINING_TILL_PORT: 14813 },
    project: 'rms',
    databaseUrl: 'postgres://rms:rms@127.0.0.1:14812/rms',
  });
});

test('every port and the project can be changed', () => {
  const settings = readDevSettings({
    PORT: '20001',
    WEB_PORT: '20002',
    DATABASE_PORT: '20003',
    TRAINING_TILL_PORT: '20004',
    COMPOSE_PROJECT_NAME: 'rms-second',
  });

  expect(settings.ports).toEqual({ PORT: 20001, WEB_PORT: 20002, DATABASE_PORT: 20003, TRAINING_TILL_PORT: 20004 });
  expect(settings.project).toBe('rms-second');
  expect(settings.databaseUrl).toContain(':20003/');
});

test('an empty variable means the default, as in a copied .env.example', () => {
  expect(readDevSettings({ PORT: '', COMPOSE_PROJECT_NAME: '' })).toEqual(readDevSettings({}));
});

test.each(['abc', '0', '65536', '14810.5', '-1'])('refuses WEB_PORT=%s and names the variable', (port) => {
  expect(() => readDevSettings({ WEB_PORT: port })).toThrow(/WEB_PORT/);
});

test('refuses two parts on one port and names both', () => {
  expect(() => readDevSettings({ PORT: '14811' })).toThrow(/PORT.*WEB_PORT/);
});
