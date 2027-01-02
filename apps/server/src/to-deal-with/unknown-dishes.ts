import { decimal, type Scope, sumOf } from '@rms/domain';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { orEverything, pointOfSaleInScope } from '../access/scope.ts';
import { cities, dishMatches, pointsOfSale, saleLines, shiftVersions, venues, warehouses } from '../database/schema.ts';
import { cityNameFor } from '../structure/places.ts';

export interface UnknownDish {
  /** Empty if the till has told none. */
  readonly dishCode: string;
  readonly dishName: string;
  readonly quantity: string;
  readonly sum: string;
}

/** What one point of sale has sold that nobody has matched with a dish of RMS. */
export interface UnknownDishes {
  /** Null if RMS does not know the till either. Only the whole group is told of such a one. */
  readonly pointOfSaleName: string | null;
  readonly venueId: string | null;
  readonly venueName: string | null;
  /** Null also if all that the person sees is in one city: then it tells nothing. */
  readonly cityName: string | null;
  /** The largest revenue first. */
  readonly dishes: UnknownDish[];
  readonly sum: string;
  /** The last accounting day with such a sale. */
  readonly lastDay: string;
}

export interface DishRow extends Pick<UnknownDish, 'quantity' | 'sum'>, Pick<UnknownDishes, 'pointOfSaleName' | 'venueId' | 'venueName' | 'cityName' | 'lastDay'> {
  readonly pointOfSaleId: string | null;
  readonly dishCode: string | null;
  readonly dishName: string | null;
}

/**
 * Read from the shifts in force and not from their costs: those come a little later, and only the lines know the names. A dish
 * is unknown by the same rule there, `sales/shift-sales.ts`. Sales and their returns may leave nothing of a dish.
 *
 * Added up first and named afterwards: grouped by the names and ids of till and venue as well, so many lines are sorted on the disk.
 */
async function readRows(transaction: NodePgDatabase, firstDay: string, scope: Scope): Promise<DishRow[]> {
  const { rows } = await transaction.execute<DishRow & Record<string, unknown>>(sql`
    with sold as materialized (
      select ${shiftVersions.pointOfSaleId} as point_of_sale_id, ${saleLines.dishCode} as dish_code, ${saleLines.dishName} as dish_name,
        sum(${saleLines.quantity}) as quantity, sum(${saleLines.sum}) as revenue, max(${shiftVersions.accountingDay}) as last_day
      from ${shiftVersions}
        join ${saleLines} on ${saleLines.shiftVersionId} = ${shiftVersions.id}
      where ${shiftVersions.accountingDay} >= ${firstDay}
        and ${orEverything(pointOfSaleInScope(shiftVersions.pointOfSaleId, scope))}
        and not exists (select from ${shiftVersions} as newer where newer.shift_id = ${shiftVersions.shiftId} and newer.version > ${shiftVersions.version})
        and not exists (select from ${dishMatches} where ${dishMatches.tillDishCode} = ${saleLines.dishCode})
      group by 1, 2, 3
      having sum(${saleLines.quantity}) <> 0 or sum(${saleLines.sum}) <> 0
    )
    select sold.point_of_sale_id as "pointOfSaleId", ${pointsOfSale.name} as "pointOfSaleName", ${venues.id} as "venueId", ${venues.name} as "venueName", ${cityNameFor(scope)} as "cityName",
      sold.dish_code as "dishCode", sold.dish_name as "dishName", sold.quantity::text as quantity, sold.revenue::text as sum, sold.last_day::text as "lastDay"
    from sold
      left join ${pointsOfSale} on ${pointsOfSale.id} = sold.point_of_sale_id
      left join ${warehouses} on ${warehouses.id} = ${pointsOfSale.warehouseId}
      left join ${venues} on ${venues.id} = ${warehouses.venueId}
      left join ${cities} on ${cities.id} = ${venues.cityId}
    order by sold.revenue desc, sold.dish_name, sold.dish_code`);
  return rows;
}

/** One for each point of sale, also for each of those that RMS does not know. The dishes stay in their order. */
export function groupByTill(rows: readonly DishRow[]): UnknownDishes[] {
  return [...Map.groupBy(rows, ({ pointOfSaleId }) => pointOfSaleId).values()].flatMap((own) => {
    const [first] = own;
    if (!first) return [];
    const { pointOfSaleName, venueId, venueName, cityName } = first;
    return [
      {
        pointOfSaleName,
        venueId,
        venueName,
        cityName,
        dishes: own.map(({ dishCode, dishName, quantity, sum }) => ({ dishCode: dishCode ?? '', dishName: dishName ?? '', quantity: decimal(quantity).toString(), sum: decimal(sum).toString() })),
        sum: sumOf(own.map(({ sum }) => decimal(sum))).toString(),
        lastDay: own.reduce((latest, { lastDay }) => (lastDay > latest ? lastDay : latest), first.lastDay),
      },
    ];
  });
}

/** In no order. */
export async function readUnknownDishes(transaction: NodePgDatabase, firstDay: string, scope: Scope): Promise<UnknownDishes[]> {
  return groupByTill(await readRows(transaction, firstDay, scope));
}
