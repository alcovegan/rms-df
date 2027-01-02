import { Access } from '../../support/access.js';
import { forCities, forVenues, roleEntries, shownRole } from '../../support/roles.js';
import { addWithRoles, changeRoles, hireWithRoles, rolesInList } from '../../support/several-roles.js';
import { expect, test } from '../../support/several-roles-system.js';

/** Whom somebody who is no owner sees in «Сотрудники», and with which of their roles. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

test('a manager here and a buyer there sees the people of the venue of the manager, with the roles that work there', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const { x, y, z } = sites;
  const reader = await hireWithRoles(access, [forVenues('manager', x.venue), forVenues('buyer', z.venue)]);
  const here = await addWithRoles(access, [forVenues('chef', y.venue), forVenues('manager', x.venue, y.venue)]);
  const ofCity = await addWithRoles(access, [forCities('buyer', x.city)]);
  // The buyer there gives no right to see who works there.
  const there = await addWithRoles(access, [forVenues('manager', z.venue), forVenues('chef', y.venue)]);

  expect(await rolesInList(access, reader.token, here)).toEqual([shownRole('manager', { venues: [x.venue] })]);
  expect(await rolesInList(access, reader.token, ofCity)).toEqual([shownRole('buyer', { cities: [x.city] })]);
  const answer = await access.call('GET', '/api/users', { token: reader.token });
  expect(answer.text).not.toContain(there.name);
  expect(answer.text).not.toContain(there.phone);
  expect(answer.text).not.toContain(y.venue.name);
  expect((await rolesInList(access, owner, there))?.map(({ role }) => role)).toEqual(['chef', 'manager']);
  expect((await rolesInList(access, owner, here))?.map(({ role }) => role)).toEqual(['chef', 'manager']);
});

test('the journal tells nothing about a role that works in none of the reader’s venues, neither before nor after', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, z } = sites;
  const reader = await hireWithRoles(access, [forVenues('manager', x.venue), forVenues('buyer', z.venue)]);
  const own = forVenues('manager', x.venue);
  // Stays all the time: without it the person would leave «Сотрудники» of the reader, and every entry about them with it.
  const steady = forVenues('accountant', x.venue);
  const foreign = forVenues('chef', z.venue);
  const person = await addWithRoles(access, [steady, own, foreign]);
  const told = async () => {
    const entries = (await access.journal(reader.token)).filter((entry) => entry['action'] === 'role_changed' && JSON.stringify(entry).includes(person.name));
    expect.soft(JSON.stringify(entries)).not.toContain(z.venue.name);
    return entries.length;
  };
  expect(await told()).toBe(2);
  await changeRoles(access, person, [steady, own], [steady, own, foreign]);
  expect(await told(), 'taking a role of another venue').toBe(2);
  await changeRoles(access, person, [steady, own, foreign], [steady, own]);
  expect(await told(), 'giving one there').toBe(2);
  await changeRoles(access, person, [steady, foreign], [steady, own, foreign]);
  expect(await told(), 'taking the role of the own venue').toBe(3);
  expect(await roleEntries(access, person.name), 'the owner reads every change').toHaveLength(6);
});
