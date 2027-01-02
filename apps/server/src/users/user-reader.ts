import { and, asc, eq, sql } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import { userAccess, userInvitations, userPasswords, users } from '../database/schema.ts';
import type { SignedInUser } from './identify-user.ts';
import { personSeenBy, type Reader, selectRoles, type ShownRole, showRoles, type StoredRole } from './stored-role.ts';

export const ACCESS_STATES = ['none', 'invited', 'active'] as const;

export interface ListedUser extends Omit<SignedInUser, 'roles'> {
  /** `invited`: no password yet, but a link that still works. */
  readonly access: (typeof ACCESS_STATES)[number];
  /** In the order of the table of roles. Empty: none. */
  readonly roles: ShownRole[];
}

/** Everybody whom the reader sees, by name, and of their roles only those that work where the reader sees them, with these places alone. */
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
        // One's own roles are one's own, also in a city in which no venue stands yet.
        roles: sql<StoredRole[]>`case when ${users.id} = ${userId} then ${selectRoles(users.id, 'group')} else ${selectRoles(users.id, scope)} end`,
      })
      .from(users)
      .leftJoin(userAccess, eq(userAccess.userId, users.id))
      .leftJoin(userPasswords, eq(userPasswords.userId, users.id))
      .where(personSeenBy(users.id, reader))
      .orderBy(asc(users.name), asc(users.id));
    return rows.map((row) => ({ ...row, roles: showRoles(row) }));
  };
}
