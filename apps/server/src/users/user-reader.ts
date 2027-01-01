import { and, asc, eq, sql } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import { userAccess, userInvitations, userPasswords, users } from '../database/schema.ts';
import type { SignedInUser } from './identify-user.ts';

export const ACCESS_STATES = ['none', 'invited', 'active'] as const;

export interface ListedUser extends SignedInUser {
  /** `invited`: no password yet, but a link that still works. */
  readonly access: (typeof ACCESS_STATES)[number];
}

/** Everybody, by name. */
export type ReadUsers = () => Promise<ListedUser[]>;

export function createUserReader({ api }: Pick<Database, 'api'>): ReadUsers {
  const isInvited = sql`exists (select from ${userInvitations} where ${and(
    eq(userInvitations.userId, users.id),
    sql`${userInvitations.usedAt} is null and ${userInvitations.cancelledAt} is null and ${userInvitations.expiresAt} > clock_timestamp()`,
  )})`;
  return () =>
    api
      .select({
        id: users.id,
        name: users.name,
        position: users.position,
        phone: userAccess.phone,
        isOwner: sql<boolean>`coalesce(${userAccess.isOwner}, false)`,
        access: sql<ListedUser['access']>`case when ${userPasswords.userId} is not null then 'active' when ${isInvited} then 'invited' else 'none' end`,
      })
      .from(users)
      .leftJoin(userAccess, eq(userAccess.userId, users.id))
      .leftJoin(userPasswords, eq(userPasswords.userId, users.id))
      .orderBy(asc(users.name), asc(users.id));
}
