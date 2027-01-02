import { findTextProblem, formatPhone, GIVEN_ROLES, type GivenRole, LONGEST_NAME, readPhone, type TextProblem, tidyText } from '@rms/domain';
import { z } from 'zod';

const text = () => z.string().exactOptional();
/** A role as the server takes it: with the ids of its places. */
const roleSchema = z.object({ role: z.enum(GIVEN_ROLES), wholeGroup: z.boolean(), cityIds: z.array(z.string()), venueIds: z.array(z.string()) });
export type PersonRole = z.infer<typeof roleSchema>;
/** The same while somebody fills it in. */
const roleBlockSchema = roleSchema.extend({
  /** Its own among the blocks of the form, as long as they stand there. */
  key: z.int(),
  /** Null: nobody has chosen one yet. */
  role: z.enum(GIVEN_ROLES).nullable(),
});
export type RoleBlock = z.infer<typeof roleBlockSchema>;

/** What nobody has touched is not here, so a correction never takes back what somebody else has just corrected in another field. */
const typedSchema = z.object({
  name: text(),
  position: text(),
  phone: text(),
  /** All of them, in the order in which they were added. */
  roles: z.array(roleBlockSchema).exactOptional(),
});
export type TypedPerson = z.infer<typeof typedSchema>;
export type PersonField = Exclude<keyof TypedPerson, 'roles'>;

/** Exactly as the server has told it. */
const seenSchema = z.object({
  name: z.string(),
  position: z.string(),
  phone: z.string().nullable(),
  /** Not there for an owner: their role is not changed here. */
  roles: z.array(roleSchema).exactOptional(),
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
  roles: z.array(roleSchema).exactOptional(),
  seen: seenSchema.optional(),
});
export type PersonBody = z.infer<typeof personBodySchema>;

/** What stands in the fields. */
export type PersonValues = Required<TypedPerson>;

/** `person`: who is corrected. Where nobody has typed, they are shown as they are now. */
export function shownPerson(typed: TypedPerson, person: SeenPerson | undefined): PersonValues {
  const { name = '', position = '', phone = null, roles = [] } = person ?? {};
  return { name, position, phone: phone === null ? '' : formatPhone(phone), roles: roles.map((role, key) => ({ ...role, key })), ...typed };
}

/** One more block, in which nothing is chosen. Nowhere at first: everywhere would be too much to be given by not looking. */
export function withNewRole(roles: readonly RoleBlock[]): RoleBlock[] {
  const key = Math.max(-1, ...roles.map((one) => one.key)) + 1;
  return [...roles, { key, role: null, wholeGroup: false, cityIds: [], venueIds: [] }];
}

/** A role is given once, so what another block has is not offered. In the order of the table of roles. */
export function findFreeRoles(roles: readonly RoleBlock[], own?: GivenRole | null): GivenRole[] {
  return GIVEN_ROLES.filter((role) => role === own || !roles.some((one) => one.role === role));
}

/** What is wrong with a block. */
export interface RoleMistakes {
  readonly isRoleMissing: boolean;
  /** It works nowhere. */
  readonly isPlaceMissing: boolean;
}

export type PersonMistakes = Partial<Record<PersonField, TextProblem>> & {
  /** By the key of the block. Only if there is something wrong with one of them. */
  readonly roles?: ReadonlyMap<number, RoleMistakes>;
};

export function findPersonMistakes({ name, position, phone, roles = [] }: Omit<PersonValues, 'roles'> & Pick<TypedPerson, 'roles'>): PersonMistakes {
  const ofRoles = roles
    .map(({ key, role, wholeGroup, cityIds, venueIds }) => [key, { isRoleMissing: role === null, isPlaceMissing: !wholeGroup && cityIds.length + venueIds.length === 0 }] as const)
    .filter(([, { isRoleMissing, isPlaceMissing }]) => isRoleMissing || isPlaceMissing);
  const problems = {
    name: findTextProblem(name, LONGEST_NAME),
    position: findTextProblem(position, LONGEST_NAME),
    phone: phone.trim() === '' ? ('missing' as const) : readPhone(phone) === undefined ? ('unreadable' as const) : undefined,
    roles: ofRoles.length > 0 ? new Map(ofRoles) : undefined,
  };
  return Object.fromEntries(Object.entries(problems).filter(([, problem]) => problem !== undefined));
}

/** Only for values without mistakes. */
export function toPersonBody({ name, position, phone }: PersonValues): Pick<PersonBody, 'name' | 'position' | 'phone'> {
  return { name: tidyText(name), position: tidyText(position), phone: readPhone(phone) ?? phone };
}

/** Only for blocks without mistakes. With a role everywhere its places say nothing. */
export function toRolesBody(roles: readonly RoleBlock[]): PersonRole[] {
  return roles.flatMap(({ role, wholeGroup, cityIds, venueIds }) => (role === null ? [] : [{ role, wholeGroup, cityIds: wholeGroup ? [] : cityIds, venueIds: wholeGroup ? [] : venueIds }]));
}

/** In any order. */
function isSameRoles(some: readonly PersonRole[], others: readonly PersonRole[]): boolean {
  const tell = (roles: readonly PersonRole[]) => JSON.stringify(roles.map(({ role, wholeGroup, cityIds, venueIds }) => JSON.stringify([role, wholeGroup, cityIds.toSorted(), venueIds.toSorted()])).toSorted());
  return tell(some) === tell(others);
}

/** Whether the correction would change nothing of what the person has seen. */
export function isPersonUnchanged({ typed, seen }: EnteredPerson): boolean {
  if (!seen) return true;
  const { name, position, phone } = toPersonBody(shownPerson(typed, seen));
  const isEveryRoleChosen = typed.roles?.every(({ role }) => role !== null) ?? true;
  return name === seen.name && position === seen.position && phone === seen.phone && (typed.roles === undefined || (isEveryRoleChosen && isSameRoles(toRolesBody(typed.roles), seen.roles ?? [])));
}
