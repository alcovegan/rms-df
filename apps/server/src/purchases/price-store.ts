import { decimal } from '@rms/domain';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import { agreedPrices, auditLog, suppliers } from '../database/schema.ts';
import { waitForDocument, waitForPricesOf } from '../database/turns.ts';
import { refuse, type Refused } from '../stock/document-store.ts';
import { readItems } from '../stock/document-versions.ts';
import { type AgreedPriceToRecord, isSameAgreedPrice } from './price-body.ts';

export type PriceRefusal =
  | 'recorded_differently'
  | 'not_found'
  /** The kitchen makes it. */
  | 'not_goods';

export type PriceOutcome = { readonly state: 'recorded' | 'repeated' } | Refused<PriceRefusal>;

/** Records an agreed price together with its entry of the audit log or nothing at all. The same one may be sent again. */
export type RecordAgreedPrice = (price: AgreedPriceToRecord) => Promise<PriceOutcome>;

export async function findSupplier(database: NodePgDatabase, id: string): Promise<typeof suppliers.$inferSelect | undefined> {
  const [supplier] = await database.select().from(suppliers).where(eq(suppliers.id, id));
  return supplier;
}

export function createPriceRecorder({ inShortTransaction }: Pick<Database, 'inShortTransaction'>): RecordAgreedPrice {
  return (agreed) =>
    inShortTransaction(async (transaction): Promise<PriceOutcome> => {
      const { id, supplierId, stockItemId, validFrom, validTo, authorId } = agreed;
      const price = agreed.price.toString();

      await waitForDocument(transaction, id);
      const [earlier] = await transaction.select().from(agreedPrices).where(eq(agreedPrices.id, id));
      if (earlier) return isSameAgreedPrice({ ...earlier, price: decimal(earlier.price) }, agreed) ? { state: 'repeated' } : refuse('recorded_differently');

      // Whoever orders right now does it either at the prices from before or after this one is there.
      await waitForPricesOf(transaction, supplierId);
      const supplier = await findSupplier(transaction, supplierId);
      const [item] = await readItems(transaction, [stockItemId]);
      if (!supplier || !item) return refuse('not_found');
      if (item.kind === 'preparation') return refuse('not_goods');

      await transaction.insert(agreedPrices).values({ id, supplierId, stockItemId, price, validFrom, validTo, authorId });
      await transaction.insert(auditLog).values({
        userId: authorId,
        action: 'agreed_price_recorded',
        content: {
          agreedPriceId: id,
          supplier: { id: supplierId, name: supplier.name },
          item: { stockItemId, name: item.name, unit: item.unit },
          price,
          validFrom,
          validTo,
          lines: [],
        },
      });
      return { state: 'recorded' };
    });
}
