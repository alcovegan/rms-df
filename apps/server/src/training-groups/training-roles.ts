import { eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { auditLog, cities } from '../database/schema.ts';
import { waitForPeople } from '../database/turns.ts';
import type { KnownPerson } from '../users/person-rules.ts';
import { insertRole, readPeople } from '../users/person-store.ts';
import type { TrainingGroup, TrainingRole } from './group-content.ts';

/**
 * Only for somebody who is there, is no owner and has none. `decidedAbout`: the people about whose roles the journal says something.
 * One that an owner has taken away is not given back.
 */
export function findMissingRoles(people: readonly Pick<KnownPerson, 'id' | 'isOwner' | 'roles'>[], decidedAbout: ReadonlySet<string>, roles: readonly TrainingRole[]): TrainingRole[] {
  return roles.filter(({ userId }) => {
    const person = people.find(({ id }) => id === userId);
    return person && !person.isOwner && !person.roles?.length && !decidedAbout.has(userId);
  });
}

/** Gives the people of the group their roles, without the journal: nobody has done it in RMS. Returns how many roles that were. */
export async function completeRoles(transaction: NodePgDatabase, { roles = [] }: TrainingGroup): Promise<number> {
  await waitForPeople(transaction);
  const decided = await transaction.select({ userId: sql<string>`${auditLog.content} ->> 'userId'` }).from(auditLog).where(eq(auditLog.action, 'role_changed'));
  const missing = findMissingRoles(await readPeople(transaction), new Set(decided.map(({ userId }) => userId)), roles);
  const cityIds = new Map((await transaction.select().from(cities)).map(({ id, name }) => [name, id]));
  for (const { userId, role, cities: inCities = [], venueIds = [] } of missing) {
    await insertRole(transaction, userId, { role, wholeGroup: false, cityIds: inCities.flatMap((name) => cityIds.get(name) ?? []), venueIds });
  }
  return missing.length;
}
