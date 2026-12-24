import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { expect, test } from 'vitest';

import { readDevSettings, REPOSITORY_ROOT } from './settings.ts';
import { tillVariables, trainingTillEnvironment } from './till-variables.ts';

const PORT = 14813;

test('without any variables RMS works with the training till next to it', () => {
  const till = trainingTillEnvironment({}, PORT);

  expect(tillVariables({}, PORT)).toEqual({
    TILL_URL: 'http://127.0.0.1:14813',
    TILL_LOGIN: till['TRAINING_TILL_LOGIN'],
    TILL_PASSWORD: till['TRAINING_TILL_PASSWORD'],
    TILL_TIME_ZONE: 'Europe/Moscow',
    TILL_POLL_SECONDS: '300',
    TILL_RETRY_SECONDS: '60',
  });
});

test('the address follows the port of the training till', () => {
  expect(tillVariables({}, 24813)['TILL_URL']).toBe('http://127.0.0.1:24813');
});

test('what is set outside is passed on as it is', () => {
  const outside = { TILL_URL: 'https://till.example', TILL_LOGIN: 'exchange', TILL_PASSWORD: 'x y', TILL_POLL_SECONDS: '5' };

  expect(tillVariables(outside, PORT)).toMatchObject(outside);
});

test('.env.example, copied as it is, changes nothing', () => {
  const example = parseEnv(readFileSync(`${REPOSITORY_ROOT}.env.example`, 'utf8'));

  expect(readDevSettings(example)).toEqual(readDevSettings({}));
  expect(tillVariables(example, PORT)).toEqual(tillVariables({}, PORT));
  expect(Object.keys(example)).toEqual(expect.arrayContaining(Object.keys(tillVariables({}, PORT))));
});

test('the training till is not told the login of a real one', () => {
  const environment = trainingTillEnvironment({ PATH: '/bin', TILL_LOGIN: 'exchange', TILL_PASSWORD: 'real-secret' }, PORT);

  expect(environment).toMatchObject({ PATH: '/bin', TRAINING_TILL_PORT: '14813' });
  expect(JSON.stringify(environment)).not.toMatch(/real-secret|exchange/);
});
