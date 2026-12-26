import type { CountDifference, RecordedCount, WarehouseCalculation } from '@rms/domain';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { type FoundDifference, stockCountDifferences } from '../database/schema.ts';

/** One statement of PostgreSQL takes 65 535 values, a difference has five of them. */
const DIFFERENCES_PER_INSERT = 10_000;

export function toFoundDifference({ bookQuantity, quantityDifference, costDifference }: CountDifference): FoundDifference {
  return { bookQuantity: bookQuantity.toString(), quantityDifference: quantityDifference.toString(), costDifference: costDifference.toString() };
}

/** Writes what the counts have found, as far as it is not there already. `documentOf`: the count that a line belongs to. */
export async function writeCountDifferences(
  transaction: NodePgDatabase,
  documentOf: ReadonlyMap<RecordedCount, string>,
  calculated: WarehouseCalculation['counts'],
): Promise<void> {
  const rows = [...calculated].map(([line, difference]) => {
    const documentId = documentOf.get(line);
    if (documentId === undefined) throw new Error('A count was calculated that is not in the warehouse');
    return { documentId, lineNumber: line.lineNumber, ...toFoundDifference(difference) };
  });
  const { bookQuantity, quantityDifference, costDifference } = stockCountDifferences;
  for (let start = 0; start < rows.length; start += DIFFERENCES_PER_INSERT) {
    await transaction
      .insert(stockCountDifferences)
      .values(rows.slice(start, start + DIFFERENCES_PER_INSERT))
      .onConflictDoUpdate({
        target: [stockCountDifferences.documentId, stockCountDifferences.lineNumber],
        set: {
          bookQuantity: sql`excluded.book_quantity`,
          quantityDifference: sql`excluded.quantity_difference`,
          costDifference: sql`excluded.cost_difference`,
        },
        setWhere: sql`(${bookQuantity}, ${quantityDifference}, ${costDifference}) is distinct from (excluded.book_quantity, excluded.quantity_difference, excluded.cost_difference)`,
      });
  }
}
