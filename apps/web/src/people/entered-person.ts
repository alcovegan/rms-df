import { findTextProblem, formatPhone, LONGEST_NAME, readPhone, type TextProblem, tidyText } from '@rms/domain';
import { z } from 'zod';

const text = () => z.string().exactOptional();
/** What nobody has touched is not here, so a correction never takes back what somebody else has just corrected in another field. */
const typedSchema = z.object({ name: text(), position: text(), phone: text() });
export type TypedPerson = z.infer<typeof typedSchema>;
export type PersonField = keyof TypedPerson;

/** Exactly as the server has told it. */
const seenSchema = z.object({ name: z.string(), position: z.string(), phone: z.string().nullable() });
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
  seen: seenSchema.optional(),
});
export type PersonBody = z.infer<typeof personBodySchema>;

/** What stands in the fields. */
export type PersonValues = Required<TypedPerson>;

/** `person`: who is corrected. Where nobody has typed, they are shown as they are now. */
export function shownPerson(typed: TypedPerson, person: SeenPerson | undefined): PersonValues {
  const { name = '', position = '', phone = null } = person ?? {};
  return { name, position, phone: phone === null ? '' : formatPhone(phone), ...typed };
}

export type PersonMistakes = Partial<Record<PersonField, TextProblem>>;

export function findPersonMistakes({ name, position, phone }: PersonValues): PersonMistakes {
  const problems = {
    name: findTextProblem(name, LONGEST_NAME),
    position: findTextProblem(position, LONGEST_NAME),
    phone: phone.trim() === '' ? ('missing' as const) : readPhone(phone) === undefined ? ('unreadable' as const) : undefined,
  };
  return Object.fromEntries(Object.entries(problems).filter(([, problem]) => problem !== undefined));
}

/** Only for values without mistakes. */
export function toPersonBody({ name, position, phone }: PersonValues): Omit<PersonBody, 'id' | 'seen'> {
  return { name: tidyText(name), position: tidyText(position), phone: readPhone(phone) ?? phone };
}

/** Whether the correction would change nothing of what the person has seen. */
export function isPersonUnchanged({ typed, seen }: EnteredPerson): boolean {
  if (!seen) return true;
  const { name, position, phone } = toPersonBody(shownPerson(typed, seen));
  return name === seen.name && position === seen.position && phone === seen.phone;
}
