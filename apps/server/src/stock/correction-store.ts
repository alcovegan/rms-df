import { calculateWarehouse, withPrices } from '@rms/domain';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { waitForDocument, waitForWarehouse } from '../database/turns.ts';
import { type CorrectedRow, describeCorrection, findCorrected } from './balances.ts';
import { findNewPrices, leadsTo, type PriceCorrection } from './document-content.ts';
import { type RecorderOptions, refuse, type Refused } from './document-store.ts';
import { FIRST_VERSION, nameItems, readItems, readLastVersion, readVersionById, readVersionNumber } from './document-versions.ts';
import { readWarehouse, writeChange } from './document-writer.ts';
import { readHistory } from './warehouse-states.ts';
import { readBalances } from './warehouse-writer.ts';

export type CorrectionRefusal =
  | 'recorded_differently'
  /** No such document, or it is of another kind. */
  | 'not_found'
  /** Somebody has corrected it since the author has looked at it. */
  | 'changed_meanwhile'
  /** A line that is not there, or every price stays as it was. */
  | 'nothing_to_correct';

export type CorrectionOutcome =
  /** Everything whose cost has changed. */
  { readonly state: 'recorded' | 'repeated'; readonly items: readonly CorrectedRow[] } | Refused<CorrectionRefusal>;

/** Records a new version of a document and everything that follows from it, or nothing at all, see `RecordDocument`. */
export type CorrectPrices = (correction: PriceCorrection) => Promise<CorrectionOutcome>;

/** The answer to a correction that has been recorded before. Undefined if its id is still free. */
async function findRepeated(transaction: NodePgDatabase, correction: PriceCorrection): Promise<CorrectionOutcome | undefined> {
  const { id, documentId, kind, authorId, version, prices } = correction;
  const earlier = await readVersionById(transaction, id);
  if (!earlier) return undefined;
  const isAboutTheSame =
    earlier.kind === kind && earlier.documentId === documentId && earlier.authorId === authorId && earlier.version === version + 1;
  const corrected = isAboutTheSame ? await readVersionNumber(transaction, documentId, version) : undefined;
  if (!corrected || corrected.kind === 'cooking' || earlier.kind === 'cooking' || !leadsTo(corrected.lines, prices, earlier.lines)) {
    return refuse('recorded_differently');
  }
  const items = await readItems(transaction, earlier.answeredStock.map(({ stockItemId }) => stockItemId));
  return { state: 'repeated', items: describeCorrection(items, earlier.answeredStock) };
}

export function createPriceCorrector({ inShortTransaction, onUselessState }: RecorderOptions): CorrectPrices {
  return (correction) =>
    inShortTransaction(async (transaction): Promise<CorrectionOutcome> => {
      const { id, documentId, kind, authorId, version, prices } = correction;

      await waitForDocument(transaction, id);
      const repeated = await findRepeated(transaction, correction);
      if (repeated) return repeated;

      // The warehouse of a document never changes, so the first version tells for which turn to wait. Only then nobody
      // else adds a version.
      const first = await readVersionNumber(transaction, documentId, FIRST_VERSION);
      if (first?.kind !== kind) return refuse('not_found');
      await waitForWarehouse(transaction, first.warehouseId);
      const last = await readLastVersion(transaction, documentId);
      if (!last || last.kind === 'cooking') throw new Error(`The document ${documentId} has lost its versions`);
      if (last.version !== version) return refuse('changed_meanwhile');
      const changed = findNewPrices(last.lines, prices);
      if (!changed || changed.size === 0) return refuse('nothing_to_correct');

      const { warehouseId, happenedAt, recordingOrder, purchase } = last;
      const { warehouseName } = await readWarehouse(transaction, warehouseId, happenedAt);
      if (warehouseName === null) throw new Error(`The document ${documentId} has no warehouse`);
      const history = await readHistory(transaction, warehouseId, happenedAt, onUselessState);
      const calculated = calculateWarehouse(withPrices(history.entries, recordingOrder, changed), { start: history.start });
      const stored = await readBalances(transaction, warehouseId);
      const answeredStock = findCorrected(stored, calculated.balances);
      const itemIds = [...last.lines, ...answeredStock].map(({ stockItemId }) => stockItemId);
      const items = await readItems(transaction, [...new Set(itemIds)]);
      const itemOf = nameItems(items);

      await writeChange(transaction, {
        version: {
          id,
          documentId,
          version: version + 1,
          warehouseId,
          happenedAt,
          authorId,
          answeredStock,
          purchase,
          lines: last.lines.map((line) => ({ ...line, price: changed.get(line.lineNumber) ?? line.price })),
        },
        warehouse: { ...calculated, history, stored },
        action: 'price_corrected',
        audited: {
          warehouseName,
          lines: last.lines.flatMap(({ lineNumber, stockItemId, quantity, price: previousPrice }) => {
            const price = changed.get(lineNumber);
            if (!price) return [];
            const { name, unit } = itemOf(stockItemId);
            return [
              { stockItemId, name, unit, quantity: quantity.toString(), price: price.toString(), previousPrice: previousPrice.toString() },
            ];
          }),
        },
      });
      return { state: 'recorded', items: describeCorrection(items, answeredStock) };
    });
}
