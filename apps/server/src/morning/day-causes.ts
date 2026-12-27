import { type Decimal, decimal, findCauses, lastPriceOf, mayBeCause, sumOf, type TakenItem } from '@rms/domain';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { addDays, type DayStart } from '../calendar-day.ts';
import { costedSales } from '../database/schema.ts';
import { nameItems, readItems } from '../stock/document-versions.ts';
import { readBalancesBefore } from '../stock/warehouse-states.ts';
import { describeCause, type ShownCause } from './day-figures.ts';

/** A price is compared with the one at the end of the day so many days before. */
const DAYS_OF_COMPARISON = 28;

/** Out of one warehouse, by all sales of a day whose cost is known. */
interface TakenOnDay {
  readonly warehouseId: string;
  readonly stockItemId: string;
  readonly quantity: Decimal;
  readonly cost: Decimal;
}

/** The database adds up: there may be tens of thousands of sales on one day of a large group. */
async function readTaken(transaction: NodePgDatabase, shiftIds: readonly string[]): Promise<TakenOnDay[]> {
  if (shiftIds.length === 0) return [];
  const ids = sql.join(shiftIds.map((id) => sql`${id}::uuid`), sql`, `);
  const { rows } = await transaction.execute<{ warehouseId: string; stockItemId: string; quantity: string; cost: string }>(sql`
    select ${costedSales.warehouseId} as "warehouseId", amount.taken ->> 'stockItemId' as "stockItemId",
      sum((amount.taken ->> 'quantity')::numeric)::text as quantity, sum(amount.cost::numeric)::text as cost
    from ${costedSales},
      rows from (json_array_elements(${costedSales.taken}), json_array_elements_text(${costedSales.costs})) as amount(taken, cost)
    where ${costedSales.shiftId} in (${ids}) and ${costedSales.cost} is not null
    group by 1, 2`);
  return rows.map(({ quantity, cost, ...row }) => ({ ...row, quantity: decimal(quantity), cost: decimal(cost) }));
}

export interface OverspentDay {
  /** All shifts of the venue on the day, every one of them calculated. */
  readonly shiftIds: readonly string[];
  readonly overspend: Decimal;
}

/** Which items have become dearer since 28 days before `day`, for every venue that has overspent. */
export async function readCauses(transaction: NodePgDatabase, day: string, startOf: DayStart, venues: ReadonlyMap<string, OverspentDay>): Promise<ReadonlyMap<string, ShownCause[]>> {
  const cut = startOf(addDays(day, 1 - DAYS_OF_COMPARISON));
  const found = new Map<string, ReturnType<typeof findCauses>>();
  for (const [venueId, { shiftIds, overspend }] of venues) {
    const taken = await readTaken(transaction, shiftIds);
    // The history of a warehouse is only read if something can come of it.
    const large = [...Map.groupBy(taken, ({ stockItemId }) => stockItemId).values()].filter((own) => mayBeCause(sumOf(own.map(({ cost }) => cost)), overspend)).flat();
    const items: TakenItem[] = [];
    for (const [warehouseId, own] of Map.groupBy(large, (one) => one.warehouseId)) {
      const balances = await readBalancesBefore(transaction, warehouseId, cut);
      for (const { stockItemId, quantity, cost } of own) {
        const balance = balances.get(stockItemId);
        items.push({ stockItemId, quantity, cost, earlierPrice: balance && lastPriceOf(balance) });
      }
    }
    found.set(venueId, findCauses(overspend, items));
  }
  const itemIds = [...new Set([...found.values()].flat().map(({ stockItemId }) => stockItemId))];
  const itemOf = nameItems(itemIds.length === 0 ? [] : await readItems(transaction, itemIds));
  return new Map(
    [...found].map(([venueId, causes]) => [
      venueId,
      causes.map((cause) => {
        const { name, unit, kind = 'goods' } = itemOf(cause.stockItemId);
        return describeCause(cause, { stockItemId: cause.stockItemId, name, unit, kind });
      }),
    ]),
  );
}
