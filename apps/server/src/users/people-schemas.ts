import { ACCESS_LEVELS, findPasswordProblem, findTextProblem, GIVEN_ROLES, GROUP_SECTIONS, LONGEST_NAME, readPhone, type Role, ROLES, SHORTEST_PASSWORD, LONGEST_PASSWORD, tidyText } from '@rms/domain';
import { z } from 'zod';

import { apiErrorSchema } from '../api-errors.ts';
import { idSchema } from '../stock/document-body.ts';
import { ACCESS_STATES } from './user-reader.ts';

const phoneSchema = z.string().describe('+79001234567');
const personSchema = z.object({ id: z.uuid(), name: z.string(), position: z.string() });
const knownPhoneSchema = phoneSchema.nullable().describe('+79001234567, or null if nobody has written it down');

const placesSchema = z.array(z.object({ id: z.uuid(), name: z.string() })).readonly();
const scopeSchema = z.object({
  wholeGroup: z.boolean(),
  cities: placesSchema.describe('With every venue in them, also those that open later. By name. Empty for the whole group'),
  venues: placesSchema.describe('By name. Empty for the whole group'),
});
const roleNameSchema = z.enum(Object.keys(ROLES) as [Role, ...Role[]]);
const shownRolesSchema = z.array(scopeSchema.extend({ role: roleNameSchema })).describe('In the order of the table of roles. An owner has one, `owner`');
const levelsSchema = z.record(z.enum(GROUP_SECTIONS), z.enum(ACCESS_LEVELS));
const OF_BEFORE = 'Only for a page of the version before, and only with exactly one role. Goes away with the next version';
const accessSchema = z
  .object({
    roles: shownRolesSchema,
    everywhere: levelsSchema.describe('What the roles for the whole group give, also for what belongs to no venue'),
    venues: z
      .array(z.object({ id: z.uuid(), cityId: z.uuid(), levels: levelsSchema }))
      .describe('Every venue that a role for some places works in, with the highest level of each section there, `everywhere` included. In every other venue it is `everywhere`'),
    role: roleNameSchema.optional().describe(OF_BEFORE),
    scope: scopeSchema.optional().describe(OF_BEFORE),
    sections: levelsSchema.optional().describe(OF_BEFORE),
  })
  .nullable()
  .describe('What the person may do and where, as it is right now. Null: no role, so they see nothing but themself');

export const signedInSchema = z
  .object({ user: personSchema.extend({ phone: knownPhoneSchema, isOwner: z.boolean().describe('May add people and give them links'), access: accessSchema }) })
  .meta({ id: 'SignedIn' });

export const usersSchema = z
  .object({
    users: z.array(
      personSchema.extend({
        phone: knownPhoneSchema,
        isOwner: z.boolean(),
        access: z
          .enum(ACCESS_STATES)
          .describe('invited: no password yet, but a link that still works. active: has a password'),
        roles: shownRolesSchema.describe('In the order of the table of roles. Empty: none. An owner has one, `owner`. Whoever is no owner sees only the roles that work in their venues, and only these places of them'),
      }),
    ),
  })
  .meta({ id: 'Users' });

const enteredPhoneSchema = z
  .string()
  .transform((text, context) => {
    const phone = readPhone(text);
    if (phone !== undefined) return phone;
    context.addIssue({ code: 'custom', message: 'This is no phone number' });
    return z.NEVER;
  })
  .describe('In any spelling: +7 900 123-45-67, 8 (900) 1234567');
const textSchema = z
  .string()
  .refine((text) => findTextProblem(text, LONGEST_NAME) === undefined)
  .transform(tidyText)
  .describe(`1 to ${LONGEST_NAME} characters without control characters. Spaces around it are cut off, several in a row become one`);
const roleSchema = z
  .object({ role: z.enum(GIVEN_ROLES), wholeGroup: z.boolean(), cityIds: z.array(idSchema), venueIds: z.array(idSchema) })
  .refine(({ wholeGroup, cityIds, venueIds }) => wholeGroup === (cityIds.length + venueIds.length === 0), { error: 'Either the whole group or at least one place' })
  .meta({ id: 'GivenRole' })
  .describe('For the whole group or at least one city or venue');
const rolesSchema = z
  .array(roleSchema)
  .refine((roles) => new Set(roles.map(({ role }) => role)).size === roles.length, { error: 'A role is given once, with all of its places' })
  .describe('All of them. Empty: none');
/** A page of the version before would believe that it has changed something. */
const roleOfBeforeSchema = z.never().optional().describe('Not taken any more, see `roles`');
const valuesSchema = z.object({
  name: textSchema,
  position: textSchema,
  phone: enteredPhoneSchema,
  roles: rolesSchema.optional().describe('Left out: a new person has none, and one who is there keeps theirs'),
  role: roleOfBeforeSchema,
});

export const newPersonSchema = valuesSchema
  .extend({ id: idSchema.describe('Made by the page. The same person sent again has the same id') })
  .meta({ id: 'NewPerson' });

export const correctedPersonSchema = valuesSchema
  .extend({
    // Exactly as the server has told it: names from before the rules of today are not changed on the way.
    seen: z.object({ name: z.string(), position: z.string(), phone: z.string().nullable(), roles: rolesSchema.optional(), role: roleOfBeforeSchema }).describe('What the owner has seen before they have typed'),
  })
  .refine(({ roles, seen }) => roles === undefined || seen.roles !== undefined, { error: 'Whoever gives roles has seen those from before', path: ['seen', 'roles'] })
  .meta({ id: 'CorrectedPerson' })
  .transform(({ seen, ...wanted }) => ({ wanted, seen }));

export const recordedPersonSchema = z.object({ id: z.uuid() }).meta({ id: 'RecordedPerson' });

export const invitationSchema = z
  .object({ token: z.string().describe('The end of the link: /invite#<token>. Told only now'), expiresAt: z.iso.datetime() })
  .meta({ id: 'Invitation' });

const tokenSchema = z.string();
export const lookSchema = z.object({ token: tokenSchema });
export const invitedSchema = z.object({ name: z.string(), phone: phoneSchema }).meta({ id: 'InvitedPerson' });
export const acceptanceSchema = z.object({
  token: tokenSchema,
  password: z
    .string()
    .refine((password) => findPasswordProblem(password) === undefined)
    .describe(`${SHORTEST_PASSWORD} to ${LONGEST_PASSWORD} characters, and no other rule`),
});

/** Nothing here is called wrong: the answer is always the same. */
export const signInSchema = z.object({ phone: z.string().describe('In any spelling'), password: z.string() });

export const waitSchema = apiErrorSchema
  .extend({ retryAfterSeconds: z.int().min(1).describe('Until then the right password is refused as well') })
  .meta({ id: 'TooManyAttempts' });
