import { and, asc, eq, sql } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import { userAccess, userInvitations, userPasswords, users } from '../database/schema.ts';
import type { FindUser, User } from './identify-user.ts';

export const ACCESS_STATES = ['none', 'invited', 'active'] as const;

export interface ListedUser extends User {
  readonly phone: string | null;
  readonly isOwner: boolean;
  /** `invited`: no password yet, but a link that still works. */
  readonly access: (typeof ACCESS_STATES)[number];
}

export interface UserStore {
  readonly readUsers: () => Promise<ListedUser[]>;
  /** TEMPORARY, ticket 18, step C: only for people who name themselves. */
  readonly findUser: FindUser;
}

export function createUserStore({ api }: Pick<Database, 'api'>): UserStore {
  const isInvited = sql`exists (select from ${userInvitations} where ${and(
    eq(userInvitations.userId, users.id),
    sql`${userInvitations.usedAt} is null and ${userInvitations.cancelledAt} is null and ${userInvitations.expiresAt} > clock_timestamp()`,
  )})`;
  return {
    readUsers: () =>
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
        .orderBy(asc(users.name), asc(users.id)),
    async findUser(id) {
      const [user] = await api.select().from(users).where(eq(users.id, id));
      return user;
    },
  };
}
