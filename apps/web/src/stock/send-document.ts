import { z } from 'zod';

import { type StockRow, stockRowSchema } from './ask-stock.ts';
import { documentBodySchema, type DocumentKind } from './entered-document.ts';

/** A phone gives up sooner than a person. The server itself waits for the database only a few seconds. */
const ANSWER_TIMEOUT_MS = 10_000;

const ADDRESSES: Readonly<Record<DocumentKind, string>> = {
  goods_receipt: '/api/goods-receipts',
  stocktake: '/api/stocktakes',
};

/** Exactly what has been sent. It is repeated without a change until the server has clearly answered. */
export const sentDocumentSchema = z.object({ userId: z.string(), body: documentBodySchema });
export type SentDocument = z.infer<typeof sentDocumentSchema>;

const REFUSALS = [
  'recorded_differently',
  'not_first_stocktake',
  'before_first_stocktake',
  'user_unknown',
  'not_found',
  'invalid_request',
] as const;
export type Refusal = (typeof REFUSALS)[number];

export type Trouble = 'server-down' | 'database-down';

export type SendingOutcome =
  | { readonly state: 'recorded'; readonly items: readonly StockRow[] }
  /** The server has said that the document is not recorded. */
  | { readonly state: 'refused'; readonly refusal: Refusal }
  /** Nobody knows whether it is recorded. */
  | { readonly state: 'unknown'; readonly trouble: Trouble };

const recordedSchema = z.object({ items: z.array(stockRowSchema) });
const refusalSchema = z.object({ error: z.enum(REFUSALS) });
const databaseDownSchema = z.object({ error: z.literal('database_unavailable') });

const FIRST_SERVER_FAILURE = 500;

/** Never rejects. Only a clear answer of our own server tells what has become of the document. */
export async function sendDocument(
  request: typeof fetch,
  kind: DocumentKind,
  { userId, body }: SentDocument,
  { timeoutMs = ANSWER_TIMEOUT_MS }: { readonly timeoutMs?: number } = {},
): Promise<SendingOutcome> {
  try {
    const response = await request(ADDRESSES[kind], {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-rms-user': userId },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const answer: unknown = await response.json();
    if (response.ok) return { state: 'recorded', items: recordedSchema.parse(answer).items };
    if (response.status < FIRST_SERVER_FAILURE) return { state: 'refused', refusal: refusalSchema.parse(answer).error };
    return { state: 'unknown', trouble: databaseDownSchema.safeParse(answer).success ? 'database-down' : 'server-down' };
  } catch {
    // No answer at all, or one that is not ours, for example the page of a proxy.
    return { state: 'unknown', trouble: 'server-down' };
  }
}
