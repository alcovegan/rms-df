import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { describe, expect, test } from 'vitest';

import { userAccess, users } from '../database/schema.ts';
import { grantsOf, selectRoles, showRoles, type StoredRole } from './stored-role.ts';

/** Never asked: only the text of the question is read. */
const database = drizzle('postgres://nobody@127.0.0.1:1/nothing', { casing: 'snake_case' });
const questionFor = (scope: Parameters<typeof selectRoles>[1]) => database.select({ roles: selectRoles(users.id, scope) }).from(users).leftJoin(userAccess, eq(userAccess.userId, users.id)).toSQL();

describe('the roles of a person', () => {
  test('come as one list, so that somebody with several is still one person', () => {
    const { sql } = questionFor('group');
    expect(sql).toMatch(/^select \(select coalesce\(json_agg\(json_build_object\(/);
    expect(sql).toMatch(/from "rms"\."user_roles" where "rms"\."user_roles"\."user_id" = "rms"\."users"\."id"\) from "rms"\."users"/);
    expect(sql).not.toContain('any(');
  });

  test('are for a smaller scope only those that work in it', () => {
    const { sql, params } = questionFor(new Set(['river']));
    expect(sql).toMatch(/"user_id" = "rms"\."users"\."id" and \("rms"\."user_roles"\."whole_group" or exists \(select from "rms"\."venues" where /);
    // Of the places of a role: cities, venues and where it works. And whether it works there at all.
    expect(params.filter((param) => Array.isArray(param))).toEqual([['river'], ['river'], ['river'], ['river']]);
  });
});

const role = (name: StoredRole['role'], changes: Partial<StoredRole> = {}): StoredRole => ({ role: name, wholeGroup: false, cities: [], venues: [], worksIn: [{ id: 'river', cityId: 'yar' }], ...changes });

test('each role keeps its own places, and being an owner wins over all of them', () => {
  const roles = [role('manager'), role('accountant', { wholeGroup: true, worksIn: [] }), role('buyer', { worksIn: [] })];
  expect(grantsOf({ isOwner: false, roles })).toEqual([{ role: 'manager', scope: new Set(['river']) }, { role: 'accountant', scope: 'group' }, { role: 'buyer', scope: new Set() }]);
  expect(grantsOf({ isOwner: true, roles })).toEqual([{ role: 'owner', scope: 'group' }]);
  expect(grantsOf({ isOwner: false })).toEqual([]);
});

test('roles are told in the order of the table of roles, without the venues that they work in', () => {
  expect(showRoles({ isOwner: false, roles: [role('accountant'), role('chef'), role('manager')] }).map((one) => one.role)).toEqual(['chef', 'manager', 'accountant']);
  expect(showRoles({ isOwner: false, roles: [role('chef')] })).toEqual([{ role: 'chef', wholeGroup: false, cities: [], venues: [] }]);
});
