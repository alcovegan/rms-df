import { randomUUID } from 'node:crypto';

import { findTextProblem, LONGEST_NAME, readPhone, tidyText } from '@rms/domain';
import { getTableName, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import { auditLog, rms, userAccess } from '../database/schema.ts';
import { waitForPeople } from '../database/turns.ts';
import { type Invitation, writeInvitation } from './invitation-store.ts';
import { planPersonCorrection } from './person-rules.ts';
import { insertPerson, readPeople, readPlaces, writeRole } from './person-store.ts';
import { planRole } from './role-rules.ts';

const CONNECT_TIMEOUT_MS = 5_000;
const QUERY_TIMEOUT_MS = 10_000;
const OWNER_POSITION = 'владелец';

export type OwnerInvitationResult =
  | ({ readonly state: 'invited'; readonly isNew: boolean; readonly name: string } & Invitation)
  | { readonly state: 'not-migrated' | 'wrong-name' | 'wrong-phone' | 'several' }
  | { readonly state: 'phone-taken'; readonly by: string };

/**
 * Makes somebody an owner and gives them a link, or changes nothing at all. The only way in while nobody has a password yet,
 * and the only way to become an owner. An owner needs no role, so the one from before is taken away. It needs the owner of the database: the role of the server may do neither.
 */
export async function inviteOwner(databaseUrl: string, entered: { readonly name: string; readonly phone: string }): Promise<OwnerInvitationResult> {
  const name = tidyText(entered.name);
  if (findTextProblem(entered.name, LONGEST_NAME) !== undefined) return { state: 'wrong-name' };
  const phone = readPhone(entered.phone);
  if (phone === undefined) return { state: 'wrong-phone' };
  const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: CONNECT_TIMEOUT_MS, query_timeout: QUERY_TIMEOUT_MS });
  await client.connect();
  try {
    return await drizzle(client, { casing: 'snake_case' }).transaction(async (transaction): Promise<OwnerInvitationResult> => {
      const { rows } = await transaction.execute(sql`select from pg_tables where schemaname = ${rms.schemaName} and tablename = ${getTableName(userAccess)}`);
      if (rows.length === 0) return { state: 'not-migrated' };
      await waitForPeople(transaction);
      const people = await readPeople(transaction);
      const [known, another] = people.filter((person) => tidyText(person.name) === name);
      if (another) return { state: 'several' };
      const holder = people.find((person) => person.phone === phone && person.id !== known?.id);
      if (holder) return { state: 'phone-taken', by: holder.name };

      const userId = known?.id ?? randomUUID();
      const values = { name: known?.name ?? name, position: known?.position ?? OWNER_POSITION, phone };
      const byCommand = true;
      if (!known) {
        await insertPerson(transaction, { id: userId, ...values });
        await transaction.insert(auditLog).values({ userId, action: 'user_added', content: { addedUserId: userId, ...values, byCommand, lines: [] } });
      } else {
        const plan = planPersonCorrection(people, { id: userId, wanted: values, seen: { name: known.name, position: known.position, phone: known.phone } });
        if (plan.state === 'planned') await transaction.insert(auditLog).values({ userId, action: 'user_changed', content: { ...plan.content, byCommand } });
        const role = planRole({ isOwner: false, role: known.role ?? null }, { wanted: null }, await readPlaces(transaction));
        if (role.state === 'planned') {
          await writeRole(transaction, userId, null);
          await transaction.insert(auditLog).values({ userId, action: 'role_changed', content: { userId, name: values.name, ...role.change, byCommand, lines: [] } });
        }
      }
      await transaction.insert(userAccess).values({ userId, phone, isOwner: true }).onConflictDoUpdate({ target: userAccess.userId, set: { phone, isOwner: true } });
      return { state: 'invited', isNew: !known, name: values.name, ...(await writeInvitation(transaction, { userId, name: values.name, authorId: undefined })) };
    });
  } finally {
    await client.end();
  }
}
