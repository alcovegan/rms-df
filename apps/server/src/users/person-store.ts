import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import { auditLog, type AuditedRoleChange, cities, type PersonValues, type RoleByIds, userAccess, userRoleCities, userRoles, userRoleVenues, users, venues } from '../database/schema.ts';
import { waitForPeople } from '../database/turns.ts';
import { refuse } from '../stock/document-store.ts';
import { isPersonAsSeen, isPhoneTaken, type KnownPerson, type NewPerson, type PersonCorrection, type PersonRefusal, planPersonCorrection, type StoredPerson } from './person-rules.ts';
import { isSameRole, type KnownPlaces, planRole } from './role-rules.ts';
import { selectRole } from './stored-role.ts';

export type PersonOutcome = { readonly state: 'recorded' | 'repeated' } | PersonRefusal;

export interface PersonEditor {
  /** Adds a person together with their role and the entries of the audit log or nothing at all. The same person may be sent again. */
  readonly addPerson: (person: NewPerson, authorId: string) => Promise<PersonOutcome>;
  /** The same for a correction. One that is there already is `repeated` and changes nothing. */
  readonly correctPerson: (correction: PersonCorrection, authorId: string) => Promise<PersonOutcome>;
}

/** By name. */
export function readPeople(transaction: NodePgDatabase): Promise<KnownPerson[]> {
  return transaction
    .select({ id: users.id, name: users.name, position: users.position, phone: userAccess.phone, isOwner: sql<boolean>`coalesce(${userAccess.isOwner}, false)`, role: selectRole('group') })
    .from(users)
    .leftJoin(userAccess, eq(userAccess.userId, users.id))
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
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

/** Puts a role in the place of the one from before. Null: none. Only in the turn of the people, and without an entry of the audit log. */
export async function writeRole(transaction: NodePgDatabase, userId: string, role: RoleByIds | null): Promise<void> {
  const ofPerson = transaction.select({ id: userRoles.id }).from(userRoles).where(eq(userRoles.userId, userId));
  await transaction.delete(userRoleCities).where(inArray(userRoleCities.roleId, ofPerson));
  await transaction.delete(userRoleVenues).where(inArray(userRoleVenues.roleId, ofPerson));
  await transaction.delete(userRoles).where(eq(userRoles.userId, userId));
  if (!role) return;
  const [written] = await transaction.insert(userRoles).values({ userId, role: role.role, wholeGroup: role.wholeGroup }).returning({ id: userRoles.id });
  if (!written) throw new Error('The database has returned no role');
  const roleId = written.id;
  if (role.cityIds.length > 0) await transaction.insert(userRoleCities).values(role.cityIds.map((cityId) => ({ roleId, cityId })));
  if (role.venueIds.length > 0) await transaction.insert(userRoleVenues).values(role.venueIds.map((venueId) => ({ roleId, venueId })));
}

/** The same together with its entry. `name`: of the person. */
async function changeRole(transaction: NodePgDatabase, { id, name }: Pick<StoredPerson, 'id' | 'name'>, change: Pick<AuditedRoleChange, 'earlier' | 'now'>, authorId: string): Promise<void> {
  await writeRole(transaction, id, change.now);
  await transaction.insert(auditLog).values({ userId: authorId, action: 'role_changed', content: { userId: id, name, ...change, lines: [] } });
}

/** Writes a person without their role and without an entry of the audit log. */
export async function insertPerson(transaction: NodePgDatabase, { id, name, position, phone }: NewPerson): Promise<void> {
  await transaction.insert(users).values({ id, name, position });
  await writePhone(transaction, id, phone);
}

/** What was added under the id is asked of the audit log: the person may have been corrected since. */
async function isRepeated(transaction: NodePgDatabase, { id, name, position, phone, role = null }: NewPerson, authorId: string, places: KnownPlaces): Promise<boolean> {
  const sent = { addedUserId: id, name, position, phone } satisfies PersonValues & { addedUserId: string };
  const entries = await transaction
    .select({ content: auditLog.content })
    .from(auditLog)
    .where(and(eq(auditLog.action, 'user_added'), eq(auditLog.userId, authorId), sql`${auditLog.content} @> ${JSON.stringify(sent)}::jsonb`));
  return entries.some(({ content }) => 'addedUserId' in content && isSameRole(content.sentRole ?? null, role, places));
}

export function createPersonEditor({ inShortTransaction }: Pick<Database, 'inShortTransaction'>): PersonEditor {
  return {
    addPerson: (person, authorId) =>
      inShortTransaction(async (transaction): Promise<PersonOutcome> => {
        await waitForPeople(transaction);
        const people = await readPeople(transaction);
        const places = await readPlaces(transaction);
        const { id, name, position, phone, role = null } = person;
        const plan = planRole({ isOwner: false }, { wanted: role }, places);
        if (plan.state === 'refused') return plan;
        if (people.some((one) => one.id === id)) return (await isRepeated(transaction, person, authorId, places)) ? { state: 'repeated' } : refuse('recorded_differently');
        if (isPhoneTaken(people, phone, id)) return refuse('phone_taken');
        await insertPerson(transaction, person);
        await transaction.insert(auditLog).values({ userId: authorId, action: 'user_added', content: { addedUserId: id, name, position, phone, ...(role && { sentRole: role }), lines: [] } });
        if (plan.state === 'planned') await changeRole(transaction, person, plan.change, authorId);
        return { state: 'recorded' };
      }),

    correctPerson: (correction, authorId) =>
      inShortTransaction(async (transaction): Promise<PersonOutcome> => {
        await waitForPeople(transaction);
        const people = await readPeople(transaction);
        const { id, wanted, seen } = correction;
        const now = people.find((person) => person.id === id);
        if (!now) return refuse('not_found');
        const role = wanted.role === undefined ? undefined : planRole(now, { wanted: wanted.role, seen: seen.role ?? null }, await readPlaces(transaction));
        if (role?.state === 'refused') return role;
        const plan = planPersonCorrection(people, correction);
        if (plan.state === 'refused') return plan;
        if (plan.state === 'unchanged' && role?.state !== 'planned') return { state: 'repeated' };
        // Whoever changes only the role has looked at the whole person as well.
        if (!isPersonAsSeen(now, seen)) return refuse('changed_meanwhile');
        if (plan.state === 'planned') {
          await transaction.update(users).set({ name: wanted.name, position: wanted.position }).where(eq(users.id, id));
          await writePhone(transaction, id, wanted.phone);
          await transaction.insert(auditLog).values({ userId: authorId, action: 'user_changed', content: plan.content });
        }
        if (role?.state === 'planned') await changeRole(transaction, { id, name: wanted.name }, role.change, authorId);
        return { state: 'recorded' };
      }),
  };
}
