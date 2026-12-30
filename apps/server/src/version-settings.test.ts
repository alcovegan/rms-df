import { expect, test } from 'vitest';

import { readServerSettings, readVersion } from './settings.ts';

const DATABASE_URL = 'postgres://rms:secret@127.0.0.1:14812/rms';
const RMS_VERSION = '776b49af0c1d2e3f4a5b6c7d8e9f001122334455';
const RMS_VERSION_TIME = '2026-12-30T21:05:00Z';

test.each([undefined, ''])('with HOST=%j only this machine can reach the server', (host) => {
  expect(readServerSettings({ HOST: host, PORT: '14810', DATABASE_URL }).host).toBe('127.0.0.1');
});

test.each(['0.0.0.0', '::1', '127.0.0.2', 'localhost', 'rms-server.example'])('HOST may be %s', (host) => {
  expect(readServerSettings({ HOST: host, PORT: '14810', DATABASE_URL }).host).toBe(host);
});

test.each(['http://0.0.0.0', 'two words', '0.0.0.0:80', '-', ' '])('refuses HOST=%j and names only the variable', (host) => {
  expect(() => readServerSettings({ HOST: host, PORT: '14810', DATABASE_URL })).toThrow(/^Missing or wrong environment variables: HOST$/);
});

test('the image brings the number and the time of the version', () => {
  expect(readVersion({ RMS_VERSION, RMS_VERSION_TIME })).toEqual({ number: RMS_VERSION, time: '2026-12-30T21:05:00.000Z' });
});

test.each([{}, { RMS_VERSION: '', RMS_VERSION_TIME: '' }])('in development there is no version: %j', (environment) => {
  expect(readVersion(environment)).toBeUndefined();
});

test.each([
  ['a short number', { RMS_VERSION: '776b49a', RMS_VERSION_TIME }, 'RMS_VERSION'],
  ['a number with capital letters', { RMS_VERSION: RMS_VERSION.toUpperCase(), RMS_VERSION_TIME }, 'RMS_VERSION'],
  ['no number', { RMS_VERSION_TIME }, 'RMS_VERSION'],
  ['no time', { RMS_VERSION }, 'RMS_VERSION_TIME'],
  ['an empty time', { RMS_VERSION, RMS_VERSION_TIME: '' }, 'RMS_VERSION_TIME'],
  ['a time that is not in UTC', { RMS_VERSION, RMS_VERSION_TIME: '2026-12-31T00:05:00+03:00' }, 'RMS_VERSION_TIME'],
  ['a day that does not exist', { RMS_VERSION, RMS_VERSION_TIME: '2026-02-31T10:00:00Z' }, 'RMS_VERSION_TIME'],
])('refuses %s and names only the variable', (_what, environment, name) => {
  expect(() => readVersion(environment)).toThrow(new Error(`Missing or wrong environment variables: ${name}`));
});
