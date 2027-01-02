import { type Grant, ROLES, type Role } from '@rms/domain';
import { z } from 'zod';

export const roleNameSchema = z.enum(Object.keys(ROLES) as [Role, ...Role[]]);

const placeSchema = z.object({ id: z.string(), name: z.string() });

/** What the role of a person is and where it works. */
const accessSchema = z.object({
  role: roleNameSchema,
  /** `venues`: all of them, also those that are there because of their city. */
  scope: z.object({ wholeGroup: z.boolean(), cities: z.array(placeSchema), venues: z.array(placeSchema) }),
});

/** Who is signed in, as the server tells it. */
export const personSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.string(),
  /** `+79001234567`. Null if nobody has written it down. */
  phone: z.string().nullable(),
  isOwner: z.boolean(),
  /** Null without a role. Not there if an earlier version of the page has remembered the person: then nobody has told it yet. */
  access: accessSchema.nullish(),
});
export type Person = z.infer<typeof personSchema>;

/** In the words of the rules about roles. Undefined without a role. */
export function grantOf({ access }: Pick<Person, 'access'>): Grant | undefined {
  return access ? { role: access.role, scope: access.scope.wholeGroup ? 'group' : new Set(access.scope.venues.map(({ id }) => id)) } : undefined;
}

/** The same text as long as nothing has changed in what a person may see. Names of places may change without that. */
export function accessKey({ id, access }: Pick<Person, 'id' | 'access'>): string {
  const ids = (places: readonly { readonly id: string }[]) => places.map((place) => place.id).toSorted();
  const known = access && [access.role, access.scope.wholeGroup, ids(access.scope.cities), ids(access.scope.venues)];
  return JSON.stringify([id, known ?? null]);
}

const MOST_INITIALS = 2;

/** «АВ» for «Анна Волкова». */
export function initialsOf(name: string): string {
  return name
    .split(/[\s-]+/u)
    .map((word) => Array.from(word)[0] ?? '')
    .filter((letter) => /[\p{L}\p{N}]/u.test(letter))
    .slice(0, MOST_INITIALS)
    .join('')
    .toUpperCase();
}
