import { asc, eq } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import { users } from '../database/schema.ts';
import type { FindUser, User } from './identify-user.ts';

export interface UserStore {
  readonly readUsers: () => Promise<User[]>;
  readonly findUser: FindUser;
}

export function createUserStore({ api }: Pick<Database, 'api'>): UserStore {
  return {
    readUsers: () => api.select().from(users).orderBy(asc(users.name), asc(users.id)),
    async findUser(id) {
      const [user] = await api.select().from(users).where(eq(users.id, id));
      return user;
    },
  };
}
