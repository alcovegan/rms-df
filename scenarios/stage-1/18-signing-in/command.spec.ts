import { randomUUID } from 'node:crypto';

import { Access, linkIn, newPhone, PASSWORD, sessionSetCookie, tokenOfReply, userOf } from '../../support/access.js';
import { query, readTables } from '../../support/database.js';
import { allowStarts, expect, test } from '../../support/fixtures.js';
import type { DevSystem } from '../../support/system.js';

/** `pnpm owner:invite`: the first sign-in of an owner, in a database without anybody. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const QUIET = { TRAINING_TILL_SHIFTS: 'none' };
const ADDRESS = 'https://rms.example.test';

async function started(launch: (options: { environment: Record<string, string> }) => Promise<DevSystem>, environment: Record<string, string> = QUIET): Promise<DevSystem> {
  const system = await launch({ environment });
  await system.waitUntilReady();
  return system;
}

test('in a system without people the command adds the owner and prints a link of 3 days that works once', async ({ launch }) => {
  allowStarts(1);
  const system = await started(launch);
  const access = new Access(system);
  const phone = newPhone();
  const earlier = await system.runCommand('owner:invite', 'Вера Первая', phone);
  expect(earlier.exitCode, earlier.output).toBe(0);
  // Asked again: the same person, and only the newer link works.
  const { exitCode, output } = await system.runCommand('owner:invite', 'Вера Первая', `8${phone.slice(2)}`);
  expect(exitCode, output).toBe(0);
  expect(output).toMatch(/3 дн|три дня/i);
  expect(output).toMatch(/один раз|однораз/i);
  const link = linkIn(output);
  expect([`http://127.0.0.1:${system.ports.web}`, `http://localhost:${system.ports.web}`], 'the page of `pnpm dev`').toContain(link.address);

  expect((await access.accept(linkIn(earlier.output).token, PASSWORD)).status).toBe(410);
  const accepted = await access.accept(link.token, PASSWORD);
  expect(accepted.status, accepted.text).toBe(200);
  expect(userOf(accepted)['name']).toBe('Вера Первая');
  const owner = tokenOfReply(accepted);
  expect(await access.users(owner)).toMatchObject([{ name: 'Вера Первая', position: 'владелец', phone, isOwner: true, access: 'active' }]);
  expect((await access.accept(link.token, PASSWORD)).status).toBe(410);
  const given = (await access.journal(owner)).filter(({ action }) => action === 'invitation_given');
  expect(given).toMatchObject([{ userName: 'Вера Первая', byCommand: true }, { userName: 'Вера Первая', byCommand: true }]);
  await access.addUser({}, owner);
});

test('the command makes somebody of this name an owner with this number, and refuses what is not clear', async ({ launch }) => {
  allowStarts(1);
  const system = await started(launch);
  const access = new Access(system);
  const [manager, first, second] = [randomUUID(), randomUUID(), randomUUID()];
  query(access.container, `insert into rms.users (id, name, position) values ('${manager}', 'Анна Старая', 'управляющий'), ('${first}', 'Двое Одинаковых', 'повар'), ('${second}', 'Двое Одинаковых', 'повар')`);
  const phone = newPhone();
  const done = await system.runCommand('owner:invite', 'Анна Старая', phone);
  expect(done.exitCode, done.output).toBe(0);
  expect(query(access.container, `select user_id || ' ' || phone || ' ' || is_owner from rms.user_access`)).toBe(`${manager} ${phone} true`);
  expect(query(access.container, 'select count(*) from rms.users'), 'nobody is added').toBe('3');
  expect(query(access.container, `select position from rms.users where id = '${manager}'`)).toBe('управляющий');

  const read = () => readTables(access.container);
  const before = read();
  for (const [what, name, number] of [['two of this name', 'Двое Одинаковых', newPhone()], ['the number of somebody else', 'Кто-то Новый', phone], ['no number', 'Кто-то Новый', '12345'], ['no name', '  ', newPhone()]] as const) {
    const refused = await system.runCommand('owner:invite', name, number);
    expect.soft(refused.exitCode, `${what}: ${refused.output}`).not.toBe(0);
    expect.soft(refused.output, what).not.toMatch(/\/invite#/);
    expect.soft(refused.output, what).not.toContain('"owner:invite" not found');
  }
  expect(read()).toEqual(before);
});

test('`RMS_ADDRESS` is the address of the link, and an https one makes the cookie `Secure`', async ({ launch }) => {
  allowStarts(1);
  const system = await started(launch, { ...QUIET, RMS_ADDRESS: ADDRESS });
  const access = new Access(system);
  const phone = newPhone();
  const { exitCode, output } = await system.runCommand('owner:invite', 'Вера Защищённая', phone);
  expect(exitCode, output).toBe(0);
  const link = linkIn(output);
  expect(link.address).toBe(ADDRESS);
  const accepted = await access.accept(link.token, PASSWORD);
  expect(sessionSetCookie(accepted)).toMatch(/; *Secure/i);
  expect(sessionSetCookie(await access.signIn(phone, PASSWORD))).toMatch(/; *Secure/i);
});
