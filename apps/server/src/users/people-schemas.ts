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
const accessSchema = z
  .object({ role: roleNameSchema, scope: scopeSchema, sections: z.record(z.enum(GROUP_SECTIONS), z.enum(ACCESS_LEVELS)) })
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
        role: scopeSchema.extend({ role: roleNameSchema }).nullable().optional().describe('Always there. Null: none. Whoever is no owner sees only the places that are theirs too'),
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
  .nullable()
  .meta({ id: 'GivenRole' })
  .describe('Null: no role. Otherwise the whole group or at least one city or venue');
const valuesSchema = z.object({
  name: textSchema,
  position: textSchema,
  phone: enteredPhoneSchema,
  role: roleSchema.optional().describe('Left out: a new person has none, and one who is there keeps theirs'),
});

export const newPersonSchema = valuesSchema
  .extend({ id: idSchema.describe('Made by the page. The same person sent again has the same id') })
  .meta({ id: 'NewPerson' });

export const correctedPersonSchema = valuesSchema
  .extend({
    // Exactly as the server has told it: names from before the rules of today are not changed on the way.
    seen: z.object({ name: z.string(), position: z.string(), phone: z.string().nullable(), role: roleSchema.optional() }).describe('What the owner has seen before they have typed'),
  })
  .refine(({ role, seen }) => role === undefined || seen.role !== undefined, { error: 'Whoever gives a role has seen the one from before', path: ['seen', 'role'] })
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
