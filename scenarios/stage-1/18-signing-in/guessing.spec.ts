import { Access, newPhone, PASSWORD, type Reply } from '../../support/access.js';
import { mappingOf } from '../../support/json.js';
import { allowStarts } from '../../support/fixtures.js';
import { expect, test } from '../../support/access-system.js';

/** Guessing a password: after 5 failures in a row one waits, longer after each further one. Time is moved in the database. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const FREE_FAILURES = 5;
const MOST_SECONDS = 900;

async function fail(access: Access, phone: string, times: number): Promise<void> {
  for (let attempt = 1; attempt <= times; attempt += 1) {
    const reply = await access.signIn(phone, 'мимо мимо');
    expect(reply.body, `failure ${attempt}`).toEqual({ error: 'wrong_phone_or_password' });
  }
}

/** The seconds to wait that a refusal tells, in the body and in the header alike. */
function waitOf(reply: Reply, expected: number): void {
  expect(reply.status, reply.text).toBe(429);
  expect(mappingOf(reply.body)['error']).toBe('too_many_attempts');
  const seconds = Number(mappingOf(reply.body)['retryAfterSeconds']);
  expect(reply.headers.get('retry-after')).toBe(String(seconds));
  expect(seconds).toBeLessThanOrEqual(expected);
  expect(seconds, 'a moment has passed at most').toBeGreaterThan(expected - 20);
}

test('after 5 failures in a row even the right password waits a minute, in every spelling of the number', async ({ stock }) => {
  const access = new Access(stock.system);
  const [person, other] = [await access.hire(), await access.hire()];
  await fail(access, person.phone, FREE_FAILURES);
  waitOf(await access.signIn(person.phone, person.password), 60);
  waitOf(await access.signIn(`8${person.phone.slice(2)}`, person.password), 60);
  expect((await access.signIn(other.phone, other.password)).status, 'only this number').toBe(200);
  expect((await access.session(person.token)).status, 'who is signed in stays so').toBe(200);
});

test('every further failure after the wait doubles it, 15 minutes at most; success clears everything, and so does a day without a failure', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.hire();
  await fail(access, person.phone, FREE_FAILURES);
  for (const seconds of [120, 240, 480, MOST_SECONDS, MOST_SECONDS]) {
    access.ageFailures(person.phone, '16 minutes');
    await fail(access, person.phone, 1);
    waitOf(await access.signIn(person.phone, person.password), seconds);
  }
  access.ageFailures(person.phone, '16 minutes');
  expect((await access.signIn(person.phone, person.password)).status).toBe(200);
  await fail(access, person.phone, FREE_FAILURES - 1);
  expect((await access.signIn(person.phone, person.password)).status, 'counted from the beginning').toBe(200);

  await fail(access, person.phone, FREE_FAILURES);
  access.ageFailures(person.phone, '25 hours');
  await fail(access, person.phone, FREE_FAILURES - 1);
  expect((await access.signIn(person.phone, person.password)).status, 'a day later').toBe(200);
});

test('a number that nobody has waits in the same way, and so tells nothing', async ({ stock }) => {
  const access = new Access(stock.system);
  const phone = newPhone();
  await fail(access, phone, FREE_FAILURES);
  waitOf(await access.signIn(phone, PASSWORD), 60);
  access.ageFailures(phone, '2 minutes');
  await fail(access, phone, 1);
  waitOf(await access.signIn(phone, PASSWORD), 120);
});

test('the wait survives a restart of the server', async ({ launch }) => {
  allowStarts(2);
  const environment = { TRAINING_TILL_SHIFTS: 'none' };
  const first = await launch({ environment });
  await first.waitUntilReady();
  const phone = newPhone();
  await fail(new Access(first), phone, FREE_FAILURES);
  first.pressCtrlC();
  await first.waitForExit(30_000);
  const second = await launch({ environment, project: first.project, ports: first.ports });
  await second.waitUntilReady();
  waitOf(await new Access(second).signIn(phone, PASSWORD), 60);
});
