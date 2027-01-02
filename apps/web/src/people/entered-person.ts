import { findTextProblem, formatPhone, GIVEN_ROLES, LONGEST_NAME, readPhone, type TextProblem, tidyText } from '@rms/domain';
import { z } from 'zod';

const text = () => z.string().exactOptional();
/** What nobody has touched is not here, so a correction never takes back what somebody else has just corrected in another field. */
/** A role as the server takes it: with the ids of its places. */
const roleSchema = z.object({ role: z.enum(GIVEN_ROLES), wholeGroup: z.boolean(), cityIds: z.array(z.string()), venueIds: z.array(z.string()) });
export type PersonRole = z.infer<typeof roleSchema>;
const typedSchema = z.object({
  name: text(),
  position: text(),
  phone: text(),
  /** Null: without a role. */
  role: roleSchema.nullable().exactOptional(),
});
export type TypedPerson = z.infer<typeof typedSchema>;
export type PersonField = Exclude<keyof TypedPerson, 'role'>;

/** Exactly as the server has told it. */
const seenSchema = z.object({
  name: z.string(),
  position: z.string(),
  phone: z.string().nullable(),
  /** Not there for an owner: their role is not changed here. */
  role: roleSchema.nullable().exactOptional(),
});
export type SeenPerson = z.infer<typeof seenSchema>;

export const enteredPersonSchema = z.object({
  /** Who writes it down. */
  userId: z.string(),
  typed: typedSchema,
  /** Only of a correction: what stood there when somebody began to type. */
  seen: seenSchema.nullable(),
});
export type EnteredPerson = z.infer<typeof enteredPersonSchema>;

export const personBodySchema = z.object({
  /** Not in a correction. */
  id: z.string().optional(),
  name: z.string(),
  position: z.string(),
  phone: z.string(),
  /** Only if somebody has touched it: then nothing is said about what they have not looked at. */
  role: roleSchema.nullable().exactOptional(),
  seen: seenSchema.optional(),
});
export type PersonBody = z.infer<typeof personBodySchema>;

/** What stands in the fields. */
export type PersonValues = Required<Omit<TypedPerson, 'role'>> & Pick<TypedPerson, 'role'>;

/** `person`: who is corrected. Where nobody has typed, they are shown as they are now. */
export function shownPerson(typed: TypedPerson, person: SeenPerson | undefined): PersonValues {
  const { name = '', position = '', phone = null, role = null } = person ?? {};
  return { name, position, phone: phone === null ? '' : formatPhone(phone), role, ...typed };
}

export type PersonMistakes = Partial<Record<PersonField, TextProblem>> & { /** A role that works nowhere. */ readonly place?: 'missing' };

export function findPersonMistakes({ name, position, phone, role }: PersonValues): PersonMistakes {
  const problems = {
    name: findTextProblem(name, LONGEST_NAME),
    position: findTextProblem(position, LONGEST_NAME),
    phone: phone.trim() === '' ? ('missing' as const) : readPhone(phone) === undefined ? ('unreadable' as const) : undefined,
    place: role && !role.wholeGroup && role.cityIds.length + role.venueIds.length === 0 ? ('missing' as const) : undefined,
  };
  return Object.fromEntries(Object.entries(problems).filter(([, problem]) => problem !== undefined));
}

/** Only for values without mistakes. */
export function toPersonBody({ name, position, phone }: PersonValues): Pick<PersonBody, 'name' | 'position' | 'phone'> {
  return { name: tidyText(name), position: tidyText(position), phone: readPhone(phone) ?? phone };
}

/** With a role everywhere its places say nothing. */
export function toRoleBody(role: PersonRole | null): PersonRole | null {
  return role?.wholeGroup ? { ...role, cityIds: [], venueIds: [] } : role;
}

function isSameRole(one: PersonRole | null, other: PersonRole | null): boolean {
  const tell = (role: PersonRole | null) => role && [role.role, role.wholeGroup, role.cityIds.toSorted(), role.venueIds.toSorted()];
  return JSON.stringify(tell(toRoleBody(one))) === JSON.stringify(tell(toRoleBody(other)));
}

/** Whether the correction would change nothing of what the person has seen. */
export function isPersonUnchanged({ typed, seen }: EnteredPerson): boolean {
  if (!seen) return true;
  const { name, position, phone } = toPersonBody(shownPerson(typed, seen));
  return name === seen.name && position === seen.position && phone === seen.phone && (typed.role === undefined || isSameRole(typed.role, seen.role ?? null));
}
