import { ACCESS_LEVELS, type AccessLevel, type GroupSection, levelOf, type Role, ROLES } from '@rms/domain';
import { z } from 'zod';

export const roleNameSchema = z.enum(Object.keys(ROLES) as [Role, ...Role[]]);

const placeSchema = z.object({ id: z.string(), name: z.string() });
const placesOfRoleSchema = z.object({
  wholeGroup: z.boolean(),
  /** With every venue in them, also those that open later. */
  cities: z.array(placeSchema),
  venues: z.array(placeSchema),
});

/** A role and where it was given for. */
export const placedRoleSchema = placesOfRoleSchema.extend({ role: roleNameSchema });
export type PlacedRole = z.infer<typeof placedRoleSchema>;

/** By section. A server that is newer than the page may name more of them. */
const levelsSchema = z.record(z.string(), z.enum(ACCESS_LEVELS));
const accessSchema = z.object({
  roles: z.array(placedRoleSchema).min(1),
  /** What the roles for the whole group give, also for what belongs to no venue. */
  everywhere: levelsSchema,
  /** Every venue that a role for some places works in, with everything that may be done there. In the others it is `everywhere`. */
  venues: z.array(z.object({ id: z.string(), levels: levelsSchema })),
});
/** From a server before there could be several roles. It does not tell which venues stand in the cities. */
const accessOfOneRoleSchema = z.object({ role: roleNameSchema, scope: placesOfRoleSchema });

/** Who is signed in, as the server tells it. */
export const personSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.string(),
  /** `+79001234567`. Null if nobody has written it down. */
  phone: z.string().nullable(),
  isOwner: z.boolean(),
  /** Null without a role. Not there if an earlier version of the page has remembered the person: then nobody has told it yet. */
  access: z.union([accessSchema, accessOfOneRoleSchema]).nullish(),
});
export type Person = z.infer<typeof personSchema>;

type Access = NonNullable<Person['access']>;
type LevelOf = (section: GroupSection) => AccessLevel;

/** What may be done and where, whatever form the server has told it in. */
export interface KnownAccess {
  /** In the order of the table of roles. */
  readonly roles: readonly PlacedRole[];
  /** What may be done in a venue, or null for what belongs to none. */
  readonly at: (place: string | null) => LevelOf;
  /** The same of every place that is told apart. */
  readonly places: readonly LevelOf[];
}

export function readAccess(access: Access): KnownAccess {
  if ('roles' in access) {
    const read = (levels: z.infer<typeof levelsSchema>): LevelOf => (section) => levels[section] ?? 'none';
    const everywhere = read(access.everywhere);
    const venues = new Map(access.venues.map(({ id, levels }) => [id, read(levels)]));
    return { roles: access.roles, at: (place) => (place === null ? everywhere : (venues.get(place) ?? everywhere)), places: [everywhere, ...venues.values()] };
  }
  const { role, scope } = access;
  const ofRole: LevelOf = (section) => levelOf(role, section);
  const nothing: LevelOf = () => 'none';
  // Of a venue that the page knows at all the server has told it because the role works there.
  return { roles: [{ role, ...scope }], at: (place) => (place === null && !scope.wholeGroup ? nothing : ofRole), places: [ofRole] };
}

/** The same text as long as nothing has changed in what a person may see. Names of places may change without that. */
export function accessKey({ id, access }: Pick<Person, 'id' | 'access'>): string {
  const ids = (places: readonly { readonly id: string }[]) => places.map((place) => place.id).toSorted();
  const roles = access && readAccess(access).roles.map(({ role, wholeGroup, cities, venues }) => [role, wholeGroup, ids(cities), ids(venues)]);
  // A city may have got a venue: then there is something new to see without another role.
  const venues = access && 'roles' in access ? ids(access.venues) : [];
  return JSON.stringify([id, roles ?? null, venues]);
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
