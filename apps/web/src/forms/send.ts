import { z } from 'zod';

import { exactNumberSchema } from '../lib/exact-number.ts';
import { reportIdentityRefusal } from '../lib/identity-refusals.ts';
import { unitSchema } from '../stock/units.ts';

/** A phone gives up sooner than a person. The server itself waits for the database only a few seconds. */
const ANSWER_TIMEOUT_MS = 10_000;

/** Everything the server may say if it has not recorded something. */
const REFUSALS = [
  'recorded_differently',
  'not_first_stocktake',
  'before_first_stocktake',
  'no_opening_balance',
  'not_enough',
  'no_recipe',
  'recipe_changed',
  'recipe_in_circle',
  'changed_meanwhile',
  'not_goods',
  'agreed_price_changed',
  'order_of_another_warehouse',
  'name_taken',
  'umbrella_has_umbrella',
  'user_unknown',
  'user_changed',
  'owner_only',
  'owner_keeps_role',
  'not_allowed',
  'phone_taken',
  'phone_missing',
  'not_found',
  'invalid_request',
] as const;
export type Refusal = (typeof REFUSALS)[number];

const shortageSchema = z.object({
  stockItemId: z.string(),
  name: z.string(),
  unit: unitSchema,
  needed: exactNumberSchema,
  available: exactNumberSchema,
});
/** An ingredient of which there is not enough. */
export type Shortage = z.infer<typeof shortageSchema>;

export type Trouble = 'server-down' | 'database-down';

export interface Refused {
  readonly state: 'refused';
  readonly refusal: Refusal;
  readonly shortages?: readonly Shortage[] | undefined;
  /** Only of the refusal `name_taken`: whose name it is. */
  readonly field?: string | undefined;
}

export type SendingOutcome<Answer> =
  | ({ readonly state: 'recorded' } & Answer)
  /** The server has said that it is not recorded. */
  | Refused
  /** Nobody knows whether it is recorded. */
  | { readonly state: 'unknown'; readonly trouble: Trouble };

const refusalSchema = z.object({ error: z.enum(REFUSALS), shortages: z.array(shortageSchema).optional(), field: z.string().optional() });
const databaseDownSchema = z.object({ error: z.literal('database_unavailable') });

const FIRST_SERVER_FAILURE = 500;

export interface Sending<Answer> {
  /** `PUT` corrects something that is there. */
  readonly method?: 'POST' | 'PUT';
  readonly url: string;
  /** For whom the page acts. Somebody else may have signed in meanwhile in another tab, and then the server refuses it. */
  readonly userId: string;
  readonly body: unknown;
  readonly answer: z.ZodType<Answer>;
  readonly timeoutMs?: number | undefined;
}

/** Never rejects. Only a clear answer of our own server tells what has become of the thing that was sent. */
export async function sendToServer<Answer extends object>(
  request: typeof fetch,
  { method = 'POST', url, userId, body, answer: answerSchema, timeoutMs = ANSWER_TIMEOUT_MS }: Sending<Answer>,
): Promise<SendingOutcome<Answer>> {
  try {
    const response = await request(url, {
      method,
      headers: { 'content-type': 'application/json', 'x-rms-user': userId },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const answer: unknown = await response.json();
    if (response.ok) return { ...answerSchema.parse(answer), state: 'recorded' };
    if (response.status < FIRST_SERVER_FAILURE) {
      await reportIdentityRefusal(answer);
      const { error, shortages, field } = refusalSchema.parse(answer);
      return { state: 'refused', refusal: error, ...(shortages && { shortages }), ...(field !== undefined && { field }) };
    }
    return { state: 'unknown', trouble: databaseDownSchema.safeParse(answer).success ? 'database-down' : 'server-down' };
  } catch {
    // No answer at all, or one that is not ours, for example the page of a proxy.
    return { state: 'unknown', trouble: 'server-down' };
  }
}
