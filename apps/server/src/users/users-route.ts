import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { addQuestion } from '../question-route.ts';
import type { User } from './identify-user.ts';

const usersSchema = z
  .object({ users: z.array(z.object({ id: z.uuid(), name: z.string(), position: z.string() })) })
  .meta({ id: 'Users' });

export interface UsersRouteOptions {
  readonly readUsers: () => Promise<User[]>;
}

export const usersRoute: FastifyPluginAsync<UsersRouteOptions> = async (app, { readUsers }) => {
  addQuestion(app, {
    url: '/api/users',
    summary: 'People who can record documents',
    access: { section: 'employees_and_roles', level: 'sees' },
    answer: usersSchema,
    read: async () => ({ users: await readUsers() }),
  });
};
