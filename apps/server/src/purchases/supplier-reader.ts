import { agreedPricesFrom, decimal } from '@rms/domain';
import { asc, eq } from 'drizzle-orm';

import type { VenueDay } from '../calendar-day.ts';
import type { Database } from '../database/database.ts';
import { agreedPrices, stockItems, suppliers, type Unit } from '../database/schema.ts';
import { readToday } from './read-today.ts';

export interface ShownAgreedPrice {
  readonly id: string;
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: Unit;
  /** Roubles for a unit, exact. */
  readonly price: string;
  readonly validFrom: string;
  readonly validTo: string | null;
}

export interface SuppliersReport {
  /** The day in the venue, by the clock of the database. */
  readonly today: string;
  readonly suppliers: {
    readonly id: string;
    readonly name: string;
    /** By the name of the item: the one in force today and then those that begin later. What is over is left out. */
    readonly prices: ShownAgreedPrice[];
  }[];
}

export type ReadSuppliers = () => Promise<SuppliersReport>;

export interface SupplierReaderOptions extends Pick<Database, 'inSnapshot'> {
  readonly dayOf: VenueDay;
}

export function createSupplierReader({ inSnapshot, dayOf }: SupplierReaderOptions): ReadSuppliers {
  return () => inSnapshot(async (database) => {
    const today = await readToday(database, dayOf);
    const all = await database.select().from(suppliers).orderBy(asc(suppliers.name), asc(suppliers.id));
    const rows = await database
      .select({ agreed: agreedPrices, item: stockItems })
      .from(agreedPrices)
      .innerJoin(stockItems, eq(stockItems.id, agreedPrices.stockItemId))
      .orderBy(asc(stockItems.name), asc(stockItems.id));
    const bySupplier = Map.groupBy(rows, ({ agreed }) => agreed.supplierId);
    return {
      today,
      suppliers: all.map(({ id, name }) => {
        const byItem = Map.groupBy(bySupplier.get(id) ?? [], ({ item }) => item.id);
        const prices = [...byItem.values()].flatMap((own) => {
          const [first] = own;
          if (!first) return [];
          const { item } = first;
          return agreedPricesFrom(own.map(({ agreed }) => agreed), today).map((agreed) => ({
            id: agreed.id,
            stockItemId: item.id,
            name: item.name,
            unit: item.unit,
            price: decimal(agreed.price).toString(),
            validFrom: agreed.validFrom,
            validTo: agreed.validTo,
          }));
        });
        return { id, name, prices };
      }),
    };
  });
}
