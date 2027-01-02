import { type MovementKind, type MovementRefusal, type RecordedMovement, recordMovements, type Shortage } from '@rms/domain';

import { mayUseWarehouse } from '../access/scope.ts';
import type { Database } from '../database/database.ts';
import { type AnsweredBalance, type DocumentAction, documents } from '../database/schema.ts';
import { waitForDocument, waitForWarehouse } from '../database/turns.ts';
import { describeRecorded, type NamedItem, type RecordedRow, toStoredBalances } from './balances.ts';
import { findCountsAfter } from './counted-after.ts';
import { type DocumentContent, isSameContent, type RecordedDocument } from './document-content.ts';
import { findOrderedFrom } from '../purchases/order-link.ts';
import type { View } from '../users/identify-user.ts';
import { FIRST_VERSION, isPriced, nameItems, readItems, readVersionNumber } from './document-versions.ts';
import { readWarehouse, writeChange } from './document-writer.ts';
import { type OnUselessState, readHistory } from './warehouse-states.ts';
import { readBalances } from './warehouse-writer.ts';

/** Until the database has given a document its place, it comes after all the others. */
export const LAST = Number.MAX_SAFE_INTEGER;

const ACTIONS: Readonly<Record<MovementKind, DocumentAction>> = {
  goods_receipt: 'goods_receipt_recorded',
  stocktake: 'stocktake_recorded',
};

export type DocumentRefusal =
  | MovementRefusal
  | 'recorded_differently'
  | 'happens_later'
  | 'not_found'
  /** A preparation in a receipt, or goods that somebody has cooked. */
  | 'wrong_kind_of_item'
  /** The goods would come into another warehouse than they were ordered for. */
  | 'order_of_another_warehouse';

/** An ingredient of which there is not enough, with exact numbers as text. */
export interface NamedShortage extends Pick<NamedItem, 'name' | 'unit'> {
  readonly stockItemId: string;
  readonly needed: string;
  readonly available: string;
}

export interface Refused<Reason> {
  readonly state: 'refused';
  readonly reason: Reason;
  /** Only for `not_enough`. */
  readonly shortages?: readonly NamedShortage[];
}

export type RecordingOutcome =
  /** `repeated`: it had been there already, and this is the answer that was given then. */
  { readonly state: 'recorded' | 'repeated'; /** Left out for whoever does not see the stock of this warehouse. */ readonly items?: readonly RecordedRow[] } | Refused<DocumentRefusal>;

/**
 * Records a document together with everything that follows from it, or nothing at all. If it rejects, nobody knows
 * whether the document is recorded. The same document may be sent again then.
 *
 * A warehouse where the author may not record is not found, and neither is an order where they do not see orders.
 */
export type RecordDocument = (document: RecordedDocument, author: Pick<View, 'scope' | 'seenIn'>) => Promise<RecordingOutcome>;

export function refuse<Reason>(reason: Reason): Refused<Reason> {
  return { state: 'refused', reason };
}

export function nameShortages(shortages: readonly Shortage[], itemOf: (id: string) => NamedItem): NamedShortage[] {
  return shortages.map(({ stockItemId, needed, available }) => {
    const { name, unit } = itemOf(stockItemId);
    return { stockItemId, name, unit, needed: needed.toString(), available: available.toString() };
  });
}

function toMovements({ kind, happenedAt, lines }: DocumentContent): RecordedMovement[] {
  return lines.map((line, index) => ({ ...line, kind, happenedAt, recordingOrder: LAST, lineNumber: index + 1 }));
}

export interface RecorderOptions extends Pick<Database, 'inShortTransaction'> {
  /** The numbers stay right without the state, but the document takes longer, and somebody should know why. */
  readonly onUselessState: OnUselessState;
}

/** For a receipt or a stocktake. */
export function createDocumentRecorder({ inShortTransaction, onUselessState }: RecorderOptions): RecordDocument {
  return (document, { scope, seenIn }) =>
    inShortTransaction(async (transaction): Promise<RecordingOutcome> => {
      const { id, kind, lines, warehouseId, authorId, happenedAt, purchase } = document;
      const itemIds = [...new Set(lines.map(({ stockItemId }) => stockItemId))];

      // Before anything is said about an earlier document with this id: only whoever may write there is told what became of it.
      if (!(await mayUseWarehouse(transaction, warehouseId, scope))) return refuse('not_found');
      const order = purchase?.orderId ? await findOrderedFrom(transaction, purchase.orderId, seenIn('purchase_orders')) : undefined;
      if (purchase?.orderId && !order) return refuse('not_found');
      const seesStock = await mayUseWarehouse(transaction, warehouseId, seenIn('stock'));
      await waitForDocument(transaction, id);
      const earlier = await readVersionNumber(transaction, id, FIRST_VERSION);
      if (earlier) {
        if (!isPriced(earlier) || !isSameContent(earlier, document)) return refuse('recorded_differently');
        return { state: 'repeated', ...(seesStock && { items: describeRecorded(await readItems(transaction, itemIds), earlier.answeredStock) }) };
      }

      await waitForWarehouse(transaction, warehouseId);
      const { isTooLate, warehouseName } = await readWarehouse(transaction, warehouseId, happenedAt);
      const items = await readItems(transaction, itemIds);
      if (warehouseName === null || items.length < itemIds.length) return refuse('not_found');
      if (order && order.warehouseId !== warehouseId) return refuse('order_of_another_warehouse');
      if (kind === 'goods_receipt' && items.some((item) => item.kind === 'preparation')) return refuse('wrong_kind_of_item');
      if (isTooLate) return refuse('happens_later');

      const history = await readHistory(transaction, warehouseId, happenedAt, onUselessState);
      const result = recordMovements(history.entries, toMovements(document), { start: history.start });
      if (result.refusal !== undefined) return refuse(result.refusal);

      // The state from which the history begins is not later than this document, so no count after it is left out.
      const countedAfter = kind === 'goods_receipt' ? findCountsAfter(itemIds, history.counts.keys(), happenedAt) : undefined;
      const answeredStock = toStoredBalances(result.balances).map((balance): AnsweredBalance => ({
        ...balance,
        ...(countedAfter && { countedAfter: countedAfter[balance.stockItemId] ?? null }),
      }));
      const itemOf = nameItems(items);
      await transaction.insert(documents).values({ id, kind });
      await writeChange(transaction, {
        version: { documentId: id, version: FIRST_VERSION, warehouseId, happenedAt, authorId, answeredStock, purchase, lines },
        warehouse: { ...result, balances: result.warehouse, history, stored: await readBalances(transaction, warehouseId) },
        action: ACTIONS[kind],
        audited: {
          warehouseName,
          ...(purchase && { purchase: order ? { supplierName: order.supplierName } : null }),
          lines: lines.map(({ stockItemId, quantity, price }) => {
            const { name, unit } = itemOf(stockItemId);
            return { stockItemId, name, unit, quantity: quantity.toString(), price: price.toString() };
          }),
        },
      });
      return { state: 'recorded', ...(seesStock && { items: describeRecorded(items, answeredStock) }) };
    });
}
