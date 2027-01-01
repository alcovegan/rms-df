import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import type { Memory } from '../lib/use-question.ts';

const employeeSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.string(),
  phone: z.string().nullable(),
  isOwner: z.boolean(),
  /** `invited`: no password yet, but a link that still works. */
  access: z.enum(['none', 'invited', 'active']),
});
export type Employee = z.infer<typeof employeeSchema>;

const employeesSchema = z.object({ users: z.array(employeeSchema) });
/** By name. */
export type Employees = z.infer<typeof employeesSchema>;

/** The list and its forms use the same answer. */
export const employeesMemory: Memory<Employees> = { data: undefined };

export function askEmployees(request: typeof fetch): Promise<ServerAnswer<Employees>> {
  return askServer(request, '/api/users', employeesSchema);
}
