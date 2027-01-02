import { type RecordedCount, recordMovements, type Scope } from '@rms/domain';

import { mayUseWarehouse } from '../access/scope.ts';
import { type AnsweredBalance, documents, type FoundDifference } from '../database/schema.ts';
import { waitForDocument, waitForWarehouse } from '../database/turns.ts';
import { describeStock, type NamedItem, type StockRow, toStoredBalances } from './balances.ts';
import { type CountToRecord, isSameCount } from './count-content.ts';
import { toFoundDifference } from './count-differences.ts';
import { type DocumentRefusal, LAST, type RecorderOptions, refuse, type Refused } from './document-store.ts';
import { FIRST_VERSION, nameItems, readItems, readVersionNumber } from './document-versions.ts';
import { readWarehouse, writeChange } from './document-writer.ts';
import { readHistory } from './warehouse-states.ts';
import { readBalances } from './warehouse-writer.ts';

/** An item right after it was counted, and what the books had said. */
export interface CountedStock extends StockRow, FoundDifference {}

export type CountOutcome = { readonly state: 'recorded' | 'repeated'; readonly items: readonly CountedStock[] } | Refused<DocumentRefusal>;

/** Records a count together with everything that follows from it, or nothing at all, see `RecordDocument`. */
export type RecordCount = (count: CountToRecord, scope: Scope) => Promise<CountOutcome>;

function describeCounted(items: readonly NamedItem[], answered: readonly AnsweredBalance[]): CountedStock[] {
  const found = new Map(answered.map((balance) => [balance.stockItemId, balance.found]));
  return describeStock(items, answered).map((row) => {
    const difference = found.get(row.stockItemId);
    if (!difference) throw new Error(`Nobody has written down what the count of ${row.stockItemId} has found`);
    return { ...row, ...difference };
  });
}

export function createCountRecorder({ inShortTransaction, onUselessState }: RecorderOptions): RecordCount {
  return (count, scope) =>
    inShortTransaction(async (transaction): Promise<CountOutcome> => {
      const { id, warehouseId, authorId, happenedAt, lines } = count;
      const itemIds = lines.map(({ stockItemId }) => stockItemId);

      if (!(await mayUseWarehouse(transaction, warehouseId, scope))) return refuse('not_found');
      await waitForDocument(transaction, id);
      const earlier = await readVersionNumber(transaction, id, FIRST_VERSION);
      if (earlier) {
        if (earlier.kind !== 'stock_count' || !isSameCount(earlier, count)) return refuse('recorded_differently');
        return { state: 'repeated', items: describeCounted(await readItems(transaction, itemIds), earlier.answeredStock) };
      }

      await waitForWarehouse(transaction, warehouseId);
      const { isTooLate, warehouseName } = await readWarehouse(transaction, warehouseId, happenedAt);
      const items = await readItems(transaction, itemIds);
      if (warehouseName === null || items.length < itemIds.length) return refuse('not_found');
      if (isTooLate) return refuse('happens_later');

      const entries = lines.map((line, index): RecordedCount => ({ ...line, kind: 'stock_count', happenedAt, recordingOrder: LAST, lineNumber: index + 1 }));
      const history = await readHistory(transaction, warehouseId, happenedAt, onUselessState);
      const result = recordMovements(history.entries, entries, { start: history.start });
      if (result.refusal !== undefined) return refuse(result.refusal);

      const found = new Map(entries.flatMap((entry) => {
        const difference = result.counts.get(entry);
        return difference ? [[entry.stockItemId, toFoundDifference(difference)] as const] : [];
      }));
      const answeredStock = toStoredBalances(result.balances).map((balance): AnsweredBalance => {
        const difference = found.get(balance.stockItemId);
        return { ...balance, ...(difference && { found: difference }) };
      });
      const itemOf = nameItems(items);
      await transaction.insert(documents).values({ id, kind: 'stock_count' });
      await writeChange(transaction, {
        version: { documentId: id, version: FIRST_VERSION, warehouseId, happenedAt, authorId, answeredStock, lines },
        warehouse: {
          ...result,
          balances: result.warehouse,
          history: { ...history, counts: new Map([...history.counts, ...entries.map((entry) => [entry, id] as const)]) },
          stored: await readBalances(transaction, warehouseId),
        },
        action: 'stock_count_recorded',
        audited: {
          warehouseName,
          lines: lines.map(({ stockItemId, quantity }) => {
            const { name, unit } = itemOf(stockItemId);
            return { stockItemId, name, unit, quantity: quantity.toString(), ...found.get(stockItemId) };
          }),
        },
      });
      return { state: 'recorded', items: describeCounted(items, answeredStock) };
    });
}
