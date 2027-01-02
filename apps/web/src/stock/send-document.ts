import { z } from 'zod';

import { type SendingOutcome as Outcome, sendToServer } from '../forms/send.ts';
import { type RecordedRow, recordedRowSchema } from './ask-stock.ts';
import { documentBodySchema, type DocumentKind } from './entered-document.ts';

export type { Refusal, Trouble } from '../forms/send.ts';

const ADDRESSES: Readonly<Record<DocumentKind, string>> = {
  goods_receipt: '/api/goods-receipts',
  stocktake: '/api/stocktakes',
};

/** Exactly what has been sent. It is repeated without a change until the server has clearly answered. */
export const sentDocumentSchema = z.object({ userId: z.string(), body: documentBodySchema });
export type SentDocument = z.infer<typeof sentDocumentSchema>;

/** What has become of the items of the document. */
export interface RecordedItems {
  /** Not there for somebody who does not see the stock. */
  readonly items?: readonly RecordedRow[] | undefined;
}
export type SendingOutcome = Outcome<RecordedItems>;

/** Whoever does not see the stock hears only which document is recorded. An answer without either is not one of our server. */
export const recordedWithoutStockSchema = z.object({ id: z.string() }).transform(() => ({}));
const recordedSchema: z.ZodType<RecordedItems> = z.union([z.object({ items: z.array(recordedRowSchema) }), recordedWithoutStockSchema]);

/** Never rejects. */
export function sendDocument(
  request: typeof fetch,
  kind: DocumentKind,
  { userId, body }: SentDocument,
  { timeoutMs }: { readonly timeoutMs?: number } = {},
): Promise<SendingOutcome> {
  return sendToServer<RecordedItems>(request, { url: ADDRESSES[kind], userId, body, answer: recordedSchema, timeoutMs });
}
