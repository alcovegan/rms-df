import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { createMemory } from '../lib/use-question.ts';
import { roleNameSchema } from '../session/person.ts';
import type { SeenPerson } from './entered-person.ts';

const placeSchema = z.object({ id: z.string(), name: z.string() });

const employeeSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.string(),
  phone: z.string().nullable(),
  isOwner: z.boolean(),
  /** Null without one. Places that are closed to whoever asks are not in it. */
  role: z
    .object({
      role: roleNameSchema,
      wholeGroup: z.boolean(),
      /** Together with every venue that opens there later. */
      cities: z.array(placeSchema),
      venues: z.array(placeSchema),
    })
    .nullable()
    .default(null),
  /** `invited`: no password yet, but a link that still works. */
  access: z.enum(['none', 'invited', 'active']),
});
export type Employee = z.infer<typeof employeeSchema>;

const employeesSchema = z.object({ users: z.array(employeeSchema) });
/** By name. */
export type Employees = z.infer<typeof employeesSchema>;

/** As the form of a person goes by it. */
export function toSeenPerson({ name, position, phone, role }: Employee): SeenPerson {
  // No page changes the role of an owner, so the form says nothing about it.
  if (role?.role === 'owner') return { name, position, phone };
  const ids = (places: readonly { readonly id: string }[]) => places.map(({ id }) => id);
  return { name, position, phone, role: role && { role: role.role, wholeGroup: role.wholeGroup, cityIds: ids(role.cities), venueIds: ids(role.venues) } };
}

/** The list and its forms use the same answer. */
export const employeesMemory = createMemory<Employees>();

export function askEmployees(request: typeof fetch): Promise<ServerAnswer<Employees>> {
  return askServer(request, '/api/users', employeesSchema);
}
