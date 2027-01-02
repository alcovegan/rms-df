import { and, asc, eq, sql } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import { userAccess, userInvitations, userPasswords, userRoles, users } from '../database/schema.ts';
import type { SignedInUser } from './identify-user.ts';
import { personSeenBy, type Reader, selectRole, type ShownRole, showRole, type StoredRole } from './stored-role.ts';

export const ACCESS_STATES = ['none', 'invited', 'active'] as const;

export interface ListedUser extends Omit<SignedInUser, 'role'> {
  /** `invited`: no password yet, but a link that still works. */
  readonly access: (typeof ACCESS_STATES)[number];
  /** The server always tells it. Null: none. */
  readonly role?: ShownRole | null;
}

/** Everybody whom the reader sees, by name, and of their places only those that the reader sees too. */
export type ReadUsers = (reader: Reader) => Promise<ListedUser[]>;

export function createUserReader({ api }: Pick<Database, 'api'>): ReadUsers {
  const isInvited = sql`exists (select from ${userInvitations} where ${and(
    eq(userInvitations.userId, users.id),
    sql`${userInvitations.usedAt} is null and ${userInvitations.cancelledAt} is null and ${userInvitations.expiresAt} > clock_timestamp()`,
  )})`;
  return async (reader) => {
    const { userId, scope } = reader;
    const rows = await api
      .select({
        id: users.id,
        name: users.name,
        position: users.position,
        phone: userAccess.phone,
        isOwner: sql<boolean>`coalesce(${userAccess.isOwner}, false)`,
        access: sql<ListedUser['access']>`case when ${userPasswords.userId} is not null then 'active' when ${isInvited} then 'invited' else 'none' end`,
        // One's own places are one's own, also a city in which no venue stands yet.
        role: sql<StoredRole | null>`case when ${users.id} = ${userId} then ${selectRole('group')} else ${selectRole(scope)} end`,
      })
      .from(users)
      .leftJoin(userAccess, eq(userAccess.userId, users.id))
      .leftJoin(userPasswords, eq(userPasswords.userId, users.id))
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .where(personSeenBy(users.id, reader))
      .orderBy(asc(users.name), asc(users.id));
    return rows.map((row) => ({ ...row, role: showRole(row) }));
  };
}
