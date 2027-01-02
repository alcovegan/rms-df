import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { createMemory } from '../lib/use-question.ts';
import { placedRoleSchema } from '../session/person.ts';
import type { SeenPerson } from './entered-person.ts';

const employeeSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.string(),
  phone: z.string().nullable(),
  isOwner: z.boolean(),
  /** In the order of the table of roles. What works only where whoever asks sees nobody is not in it. */
  roles: z.array(placedRoleSchema).default([]),
  /** `invited`: no password yet, but a link that still works. */
  access: z.enum(['none', 'invited', 'active']),
});
export type Employee = z.infer<typeof employeeSchema>;

const employeesSchema = z.object({ users: z.array(employeeSchema) });
/** By name. */
export type Employees = z.infer<typeof employeesSchema>;

/** As the form of a person goes by it. */
export function toSeenPerson({ name, position, phone, isOwner, roles }: Employee): SeenPerson {
  // No page changes the role of an owner, so the form says nothing about it.
  if (isOwner) return { name, position, phone };
  const ids = (places: readonly { readonly id: string }[]) => places.map(({ id }) => id);
  return { name, position, phone, roles: roles.flatMap(({ role, wholeGroup, cities, venues }) => (role === 'owner' ? [] : [{ role, wholeGroup, cityIds: ids(cities), venueIds: ids(venues) }])) };
}

/** The list and its forms use the same answer. */
export const employeesMemory = createMemory<Employees>();

export function askEmployees(request: typeof fetch): Promise<ServerAnswer<Employees>> {
  return askServer(request, '/api/users', employeesSchema);
}
