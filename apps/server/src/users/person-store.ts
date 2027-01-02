import type { GivenRole } from '@rms/domain';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import { auditLog, type AuditedPerson, cities, type PersonValues, type RoleByIds, userAccess, userRoleCities, userRoles, userRoleVenues, users, venues } from '../database/schema.ts';
import { waitForPeople } from '../database/turns.ts';
import { refuse } from '../stock/document-store.ts';
import { isPersonAsSeen, isPhoneTaken, type KnownPerson, type NewPerson, type PersonCorrection, type PersonRefusal, planPersonCorrection, type StoredPerson } from './person-rules.ts';
import { isSameRoles, type KnownPlaces, planRoles, type RoleChange } from './role-rules.ts';
import { selectRoles } from './stored-role.ts';

export type PersonOutcome = { readonly state: 'recorded' | 'repeated' } | PersonRefusal;

export interface PersonEditor {
  /** Adds a person together with their roles and the entries of the audit log or nothing at all. The same person may be sent again. */
  readonly addPerson: (person: NewPerson, authorId: string) => Promise<PersonOutcome>;
  /** The same for a correction. One that is there already is `repeated` and changes nothing. */
  readonly correctPerson: (correction: PersonCorrection, authorId: string) => Promise<PersonOutcome>;
}

/** By name. */
export function readPeople(transaction: NodePgDatabase): Promise<KnownPerson[]> {
  return transaction
    .select({ id: users.id, name: users.name, position: users.position, phone: userAccess.phone, isOwner: sql<boolean>`coalesce(${userAccess.isOwner}, false)`, roles: selectRoles(users.id, 'group') })
    .from(users)
    .leftJoin(userAccess, eq(userAccess.userId, users.id))
    .orderBy(asc(users.name), asc(users.id));
}

export async function readPlaces(transaction: NodePgDatabase): Promise<KnownPlaces> {
  return { cities: await transaction.select().from(cities), venues: await transaction.select({ id: venues.id, name: venues.name, cityId: venues.cityId }).from(venues) };
}

/** The role of the server may name only these two columns: it can make nobody an owner. */
export async function writePhone(transaction: NodePgDatabase, userId: string, phone: string): Promise<void> {
  await transaction.execute(
    sql`insert into ${userAccess} (user_id, phone) values (${userId}, ${phone}) on conflict (user_id) do update set phone = excluded.phone`,
  );
}

/** Takes a role from a person, with its places. Their other roles stay. */
async function deleteRole(transaction: NodePgDatabase, userId: string, role: GivenRole): Promise<void> {
  const isWanted = and(eq(userRoles.userId, userId), eq(userRoles.role, role));
  const ids = transaction.select({ id: userRoles.id }).from(userRoles).where(isWanted);
  await transaction.delete(userRoleCities).where(inArray(userRoleCities.roleId, ids));
  await transaction.delete(userRoleVenues).where(inArray(userRoleVenues.roleId, ids));
  await transaction.delete(userRoles).where(isWanted);
}

/** One that the person does not have yet. Only in the turn of the people, and without an entry of the audit log. */
export async function insertRole(transaction: NodePgDatabase, userId: string, role: RoleByIds): Promise<void> {
  const [written] = await transaction.insert(userRoles).values({ userId, role: role.role, wholeGroup: role.wholeGroup }).returning({ id: userRoles.id });
  if (!written) throw new Error('The database has returned no role');
  const roleId = written.id;
  if (role.cityIds.length > 0) await transaction.insert(userRoleCities).values(role.cityIds.map((cityId) => ({ roleId, cityId })));
  if (role.venueIds.length > 0) await transaction.insert(userRoleVenues).values(role.venueIds.map((venueId) => ({ roleId, venueId })));
}

/** Writes each of these changes together with its entry of the audit log. `name`: of the person. `authorId`: undefined for a command on the server. */
export async function changeRoles(transaction: NodePgDatabase, { id, name }: Pick<StoredPerson, 'id' | 'name'>, changes: readonly RoleChange[], authorId: string | undefined): Promise<void> {
  const byCommand = authorId === undefined && { byCommand: true as const };
  for (const { earlier, now } of changes) {
    if (earlier) await deleteRole(transaction, id, earlier.role);
    if (now) await insertRole(transaction, id, now);
    await transaction.insert(auditLog).values({ userId: authorId ?? id, action: 'role_changed', content: { userId: id, name, earlier, now, ...byCommand, lines: [] } });
  }
}

/** Writes a person without their roles and without an entry of the audit log. */
export async function insertPerson(transaction: NodePgDatabase, { id, name, position, phone }: NewPerson): Promise<void> {
  await transaction.insert(users).values({ id, name, position });
  await writePhone(transaction, id, phone);
}

/** The roles that came along with a person. Before there could be several, the entry had one or none. */
function sentRolesOf({ sentRoles, sentRole }: AuditedPerson): readonly RoleByIds[] {
  return sentRoles ?? (sentRole ? [sentRole] : []);
}

/** What was added under the id is asked of the audit log: the person may have been corrected since. */
async function isRepeated(transaction: NodePgDatabase, { id, name, position, phone, roles = [] }: NewPerson, authorId: string, places: KnownPlaces): Promise<boolean> {
  const sent = { addedUserId: id, name, position, phone } satisfies PersonValues & { addedUserId: string };
  const entries = await transaction
    .select({ content: auditLog.content })
    .from(auditLog)
    .where(and(eq(auditLog.action, 'user_added'), eq(auditLog.userId, authorId), sql`${auditLog.content} @> ${JSON.stringify(sent)}::jsonb`));
  return entries.some(({ content }) => 'addedUserId' in content && isSameRoles(sentRolesOf(content), roles, places));
}

export function createPersonEditor({ inShortTransaction }: Pick<Database, 'inShortTransaction'>): PersonEditor {
  return {
    addPerson: (person, authorId) =>
      inShortTransaction(async (transaction): Promise<PersonOutcome> => {
        await waitForPeople(transaction);
        const people = await readPeople(transaction);
        const places = await readPlaces(transaction);
        const { id, name, position, phone, roles = [] } = person;
        const plan = planRoles({ isOwner: false }, { wanted: roles }, places);
        if (plan.state === 'refused') return plan;
        if (people.some((one) => one.id === id)) return (await isRepeated(transaction, person, authorId, places)) ? { state: 'repeated' } : refuse('recorded_differently');
        if (isPhoneTaken(people, phone, id)) return refuse('phone_taken');
        await insertPerson(transaction, person);
        await transaction.insert(auditLog).values({ userId: authorId, action: 'user_added', content: { addedUserId: id, name, position, phone, ...(roles.length > 0 && { sentRoles: roles }), lines: [] } });
        if (plan.state === 'planned') await changeRoles(transaction, person, plan.changes, authorId);
        return { state: 'recorded' };
      }),

    correctPerson: (correction, authorId) =>
      inShortTransaction(async (transaction): Promise<PersonOutcome> => {
        await waitForPeople(transaction);
        const people = await readPeople(transaction);
        const { id, wanted, seen } = correction;
        const now = people.find((person) => person.id === id);
        if (!now) return refuse('not_found');
        const roles = wanted.roles && planRoles(now, { wanted: wanted.roles, seen: seen.roles ?? [] }, await readPlaces(transaction));
        if (roles?.state === 'refused') return roles;
        const plan = planPersonCorrection(people, correction);
        if (plan.state === 'refused') return plan;
        if (plan.state === 'unchanged' && roles?.state !== 'planned') return { state: 'repeated' };
        // Whoever changes only the roles has looked at the whole person as well.
        if (!isPersonAsSeen(now, seen)) return refuse('changed_meanwhile');
        if (plan.state === 'planned') {
          await transaction.update(users).set({ name: wanted.name, position: wanted.position }).where(eq(users.id, id));
          await writePhone(transaction, id, wanted.phone);
          await transaction.insert(auditLog).values({ userId: authorId, action: 'user_changed', content: plan.content });
        }
        if (roles?.state === 'planned') await changeRoles(transaction, { id, name: wanted.name }, roles.changes, authorId);
        return { state: 'recorded' };
      }),
  };
}
