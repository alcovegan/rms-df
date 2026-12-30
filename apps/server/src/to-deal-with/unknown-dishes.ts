import { decimal, sumOf } from '@rms/domain';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { dishMatches, pointsOfSale, saleLines, shiftVersions, venues, warehouses } from '../database/schema.ts';

export interface UnknownDish {
  /** Null if the till has told none. */
  readonly dishCode: string | null;
  readonly dishName: string | null;
  readonly quantity: string;
  readonly sum: string;
}

/** What one point of sale has sold that nobody has matched with a dish of RMS. */
export interface UnknownDishes {
  /** Null if RMS does not know the till either. */
  readonly pointOfSaleName: string | null;
  readonly venueId: string | null;
  readonly venueName: string | null;
  /** The largest revenue first. */
  readonly dishes: UnknownDish[];
  readonly sum: string;
  /** The last accounting day with such a sale. */
  readonly lastDay: string;
}

interface DishRow extends Record<string, unknown>, UnknownDish, Pick<UnknownDishes, 'pointOfSaleName' | 'venueId' | 'venueName' | 'lastDay'> {
  readonly pointOfSaleId: string | null;
}

/**
 * Read from the shifts in force and not from their costs: those come a little later, and only the lines know the names. A dish
 * is unknown by the same rule there, `sales/shift-sales.ts`. Sales and their returns may leave nothing of a dish.
 */
async function readRows(transaction: NodePgDatabase, firstDay: string): Promise<DishRow[]> {
  const { rows } = await transaction.execute<DishRow>(sql`
    select ${shiftVersions.pointOfSaleId} as "pointOfSaleId", ${pointsOfSale.name} as "pointOfSaleName", ${venues.id} as "venueId", ${venues.name} as "venueName",
      ${saleLines.dishCode} as "dishCode", ${saleLines.dishName} as "dishName", sum(${saleLines.quantity})::text as quantity, sum(${saleLines.sum})::text as sum, max(${shiftVersions.accountingDay})::text as "lastDay"
    from ${shiftVersions}
      join ${saleLines} on ${saleLines.shiftVersionId} = ${shiftVersions.id}
      left join ${pointsOfSale} on ${pointsOfSale.id} = ${shiftVersions.pointOfSaleId}
      left join ${warehouses} on ${warehouses.id} = ${pointsOfSale.warehouseId}
      left join ${venues} on ${venues.id} = ${warehouses.venueId}
    where ${shiftVersions.accountingDay} >= ${firstDay}
      and not exists (select from ${shiftVersions} as newer where newer.shift_id = ${shiftVersions.shiftId} and newer.version > ${shiftVersions.version})
      and not exists (select from ${dishMatches} where ${dishMatches.tillDishCode} = ${saleLines.dishCode})
    group by ${shiftVersions.pointOfSaleId}, ${pointsOfSale.id}, ${venues.id}, ${saleLines.dishCode}, ${saleLines.dishName}
    having sum(${saleLines.quantity}) <> 0 or sum(${saleLines.sum}) <> 0
    order by sum(${saleLines.sum}) desc, ${saleLines.dishName}, ${saleLines.dishCode}`);
  return rows;
}

/** One row for each point of sale, in no order. */
export async function readUnknownDishes(transaction: NodePgDatabase, firstDay: string): Promise<UnknownDishes[]> {
  const rows = await readRows(transaction, firstDay);
  return [...Map.groupBy(rows, ({ pointOfSaleId }) => pointOfSaleId).values()].flatMap((own) => {
    const [first] = own;
    if (!first) return [];
    const { pointOfSaleName, venueId, venueName } = first;
    return [
      {
        pointOfSaleName,
        venueId,
        venueName,
        dishes: own.map(({ dishCode, dishName, quantity, sum }) => ({ dishCode, dishName, quantity: decimal(quantity).toString(), sum: decimal(sum).toString() })),
        sum: sumOf(own.map(({ sum }) => decimal(sum))).toString(),
        lastDay: own.reduce((latest, { lastDay }) => (lastDay > latest ? lastDay : latest), first.lastDay),
      },
    ];
  });
}
