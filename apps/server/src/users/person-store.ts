import { and, asc, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import { auditLog, type PersonValues, userAccess, users } from '../database/schema.ts';
import { waitForPeople } from '../database/turns.ts';
import { refuse } from '../stock/document-store.ts';
import { isPhoneTaken, type NewPerson, type PersonCorrection, type PersonRefusal, planPersonCorrection, type StoredPerson } from './person-rules.ts';

export type PersonOutcome = { readonly state: 'recorded' | 'repeated' } | PersonRefusal;

export interface PersonEditor {
  /** Adds a person together with the entry of the audit log or nothing at all. The same person may be sent again. */
  readonly addPerson: (person: NewPerson, authorId: string) => Promise<PersonOutcome>;
  /** The same for a correction. One that is there already is `repeated` and changes nothing. */
  readonly correctPerson: (correction: PersonCorrection, authorId: string) => Promise<PersonOutcome>;
}

/** By name. */
export function readPeople(transaction: NodePgDatabase): Promise<StoredPerson[]> {
  return transaction
    .select({ id: users.id, name: users.name, position: users.position, phone: userAccess.phone })
    .from(users)
    .leftJoin(userAccess, eq(userAccess.userId, users.id))
    .orderBy(asc(users.name), asc(users.id));
}

/** The role of the server may name only these two columns: it can make nobody an owner. */
export async function writePhone(transaction: NodePgDatabase, userId: string, phone: string): Promise<void> {
  await transaction.execute(
    sql`insert into ${userAccess} (user_id, phone) values (${userId}, ${phone}) on conflict (user_id) do update set phone = excluded.phone`,
  );
}

/** Writes a person without an entry of the audit log. */
export async function insertPerson(transaction: NodePgDatabase, { id, name, position, phone }: NewPerson): Promise<void> {
  await transaction.insert(users).values({ id, name, position });
  await writePhone(transaction, id, phone);
}

/** What was added under the id is asked of the audit log: the person may have been corrected since. */
async function isRepeated(transaction: NodePgDatabase, { id, name, position, phone }: NewPerson, authorId: string): Promise<boolean> {
  const sent = { addedUserId: id, name, position, phone } satisfies PersonValues & { addedUserId: string };
  const entries = await transaction
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.action, 'user_added'), eq(auditLog.userId, authorId), sql`${auditLog.content} @> ${JSON.stringify(sent)}::jsonb`));
  return entries.length > 0;
}

export function createPersonEditor({ inShortTransaction }: Pick<Database, 'inShortTransaction'>): PersonEditor {
  return {
    addPerson: (person, authorId) =>
      inShortTransaction(async (transaction): Promise<PersonOutcome> => {
        await waitForPeople(transaction);
        const people = await readPeople(transaction);
        const { id, name, position, phone } = person;
        if (people.some((one) => one.id === id)) return (await isRepeated(transaction, person, authorId)) ? { state: 'repeated' } : refuse('recorded_differently');
        if (isPhoneTaken(people, phone, id)) return refuse('phone_taken');
        await insertPerson(transaction, person);
        await transaction.insert(auditLog).values({ userId: authorId, action: 'user_added', content: { addedUserId: id, name, position, phone, lines: [] } });
        return { state: 'recorded' };
      }),

    correctPerson: (correction, authorId) =>
      inShortTransaction(async (transaction): Promise<PersonOutcome> => {
        await waitForPeople(transaction);
        const plan = planPersonCorrection(await readPeople(transaction), correction);
        if (plan.state === 'refused') return plan;
        if (plan.state === 'unchanged') return { state: 'repeated' };
        const { id, wanted } = correction;
        await transaction.update(users).set({ name: wanted.name, position: wanted.position }).where(eq(users.id, id));
        await writePhone(transaction, id, wanted.phone);
        await transaction.insert(auditLog).values({ userId: authorId, action: 'user_changed', content: plan.content });
        return { state: 'recorded' };
      }),
  };
}
