import { expect, test } from 'vitest';

import { readTillSettings } from './settings.ts';

const ENVIRONMENT = {
  TILL_URL: 'http://127.0.0.1:14813',
  TILL_LOGIN: 'rms',
  TILL_PASSWORD: 'very-secret',
  TILL_TIME_ZONE: 'Asia/Vladivostok',
  TILL_POLL_SECONDS: '300',
  TILL_RETRY_SECONDS: '60',
};

test('reads how to ask the till and how often', () => {
  expect(readTillSettings(ENVIRONMENT)).toEqual({
    url: 'http://127.0.0.1:14813',
    login: 'rms',
    password: 'very-secret',
    timeZone: 'Asia/Vladivostok',
    pollSeconds: 300,
    retrySeconds: 60,
  });
});

test('a slash at the end of the address is not a path', () => {
  expect(readTillSettings({ ...ENVIRONMENT, TILL_URL: 'https://iiko.example/' }).url).toBe('https://iiko.example');
});

test.each([
  ['TILL_URL', undefined],
  ['TILL_URL', 'iiko.example'],
  ['TILL_URL', 'https://iiko.example/resto'],
  ['TILL_URL', 'https://iiko.example/?key=1'],
  ['TILL_URL', 'https://rms:very-secret@iiko.example'],
  ['TILL_LOGIN', ''],
  ['TILL_PASSWORD', undefined],
  ['TILL_TIME_ZONE', 'Moscow'],
  ['TILL_POLL_SECONDS', '0'],
  ['TILL_POLL_SECONDS', '1.5'],
  ['TILL_RETRY_SECONDS', 'often'],
  // A timer of Node cannot wait that long and would fire at once.
  ['TILL_RETRY_SECONDS', '3000000'],
])('refuses %s=%s, names the variable and prints no value', (name, value) => {
  const start = () => readTillSettings({ ...ENVIRONMENT, [name]: value });

  expect(start).toThrow(new RegExp(`: ${name}$`));
  expect(start).not.toThrow(/secret/);
});
