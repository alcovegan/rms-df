import { expect, test } from 'vitest';

import { findStagingProblem } from './staging-answers.ts';

const ADDRESSES = { closed: 'http://closed', open: 'http://open' };
const VERSION = '776b49af0c1d2e3f4a5b6c7d8e9f001122334455';

type Answers = Readonly<Record<string, () => Response>>;

const HEALTHY: Answers = {
  'http://open/': () => new Response('<!doctype html><div id="root"></div>'),
  'http://closed/': () => new Response('', { status: 401 }),
  'http://open/api/system/status': () => Response.json({ databaseTime: '2026-12-30T11:05:00.000Z' }),
  'http://open/api/system/version': () => Response.json({ version: VERSION, versionTime: '2026-12-30T11:05:00.000Z' }),
};

function find(changes: Answers = {}): Promise<string | undefined> {
  const answers = { ...HEALTHY, ...changes };
  const request = async (input: string | URL | Request): Promise<Response> => {
    const answer = answers[input instanceof Request ? input.url : String(input)];
    if (!answer) throw new TypeError('fetch failed');
    return answer();
  };
  return findStagingProblem(request, ADDRESSES, VERSION);
}

test('nothing is wrong when everything answers as it should', async () => {
  expect(await find()).toBeUndefined();
});

const unhealthy: [what: string, changes: Answers, words: RegExp][] = [
  ['another page is served', { 'http://open/': () => new Response('It works!') }, /^страница: /],
  ['the page opens without the password', { 'http://closed/': () => new Response('<div id="root">') }, /^общий пароль: .*200/],
  ['the database is away', { 'http://open/api/system/status': () => Response.json({ error: 'database_unavailable' }, { status: 503 }) }, /^состояние системы: .*503/],
  ['the server is away', { 'http://open/api/system/status': () => new Response('', { status: 502 }) }, /^состояние системы: .*502/],
  ['the address of the version is unknown', { 'http://open/api/system/version': () => Response.json({ error: 'not_found' }, { status: 404 }) }, /^номер версии: .*404/],
  ['the server is another version', { 'http://open/api/system/version': () => Response.json({ version: 'f'.repeat(40) }) }, /^номер версии: .*другую/],
  ['the server has no version', { 'http://open/api/system/version': () => Response.json({ version: null }) }, /^номер версии: /],
  ['a page comes instead of the version', { 'http://open/api/system/version': () => new Response('<div id="root">') }, /^номер версии: /],
];

test.each(unhealthy)('%s: the reason is one line', async (_what, changes, words) => {
  const problem = await find(changes);

  expect(problem).toMatch(words);
  expect(problem).not.toContain('\n');
});

test('a connection that breaks is a reason too', async () => {
  const problem = await findStagingProblem(() => Promise.reject(new TypeError('fetch failed')), ADDRESSES, VERSION);

  expect(problem).toBe('страница: fetch failed');
});
