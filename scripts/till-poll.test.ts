import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { expect, test } from 'vitest';

import { REPOSITORY_ROOT } from './settings.ts';
import { serverTillVariables } from './till-variables.ts';

const PORT = 14813;
const REAL = { TILL_URL: 'https://till.example', TILL_LOGIN: 'exchange', TILL_PASSWORD: 'secret' };
const pollOf = (environment: NodeJS.ProcessEnv) => serverTillVariables(environment, PORT).TILL_POLL_SECONDS;

test('the training till is asked every 15 seconds: whoever has sold something wants to see it', () => {
  expect(pollOf({})).toBe('15');
  expect(pollOf({ TILL_URL: `http://127.0.0.1:${PORT}` })).toBe('15');
});

test('a real till is asked every five minutes', () => {
  expect(pollOf(REAL)).toBe('300');
});

test.each([{}, REAL])('a pause that somebody has set counts for every till', (till) => {
  expect(pollOf({ ...till, TILL_POLL_SECONDS: '60' })).toBe('60');
});

test('whoever copies .env.example does not lose the 15 seconds', () => {
  expect(pollOf(parseEnv(readFileSync(`${REPOSITORY_ROOT}.env.example`, 'utf8')))).toBe('15');
});
