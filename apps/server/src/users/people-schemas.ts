import { findPasswordProblem, findTextProblem, LONGEST_NAME, readPhone, SHORTEST_PASSWORD, LONGEST_PASSWORD, tidyText } from '@rms/domain';
import { z } from 'zod';

import { apiErrorSchema } from '../api-errors.ts';
import { idSchema } from '../stock/document-body.ts';
import { ACCESS_STATES } from './user-store.ts';

const phoneSchema = z.string().describe('+79001234567');
const personSchema = z.object({ id: z.uuid(), name: z.string(), position: z.string() });
const knownPhoneSchema = phoneSchema.nullable().describe('+79001234567, or null if nobody has written it down');

export const signedInSchema = z
  .object({ user: personSchema.extend({ phone: knownPhoneSchema, isOwner: z.boolean().describe('May add people and give them links') }) })
  .meta({ id: 'SignedIn' });

export const usersSchema = z
  .object({
    users: z.array(
      personSchema.extend({
        // TEMPORARY, ticket 18, step C: always there. Until then an earlier test expects a server that knows nothing about signing in.
        phone: knownPhoneSchema.optional(),
        isOwner: z.boolean().optional(),
        access: z
          .enum(ACCESS_STATES)
          .optional()
          .describe('invited: no password yet, but a link that still works. active: has a password'),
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
const valuesSchema = z.object({ name: textSchema, position: textSchema, phone: enteredPhoneSchema });

export const newPersonSchema = valuesSchema
  .extend({ id: idSchema.describe('Made by the page. The same person sent again has the same id') })
  .meta({ id: 'NewPerson' });

export const correctedPersonSchema = valuesSchema
  .extend({
    // Exactly as the server has told it: names from before the rules of today are not changed on the way.
    seen: z.object({ name: z.string(), position: z.string(), phone: z.string().nullable() }).describe('What the owner has seen before they have typed'),
  })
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
