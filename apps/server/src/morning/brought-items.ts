import { decimal, type MovementKind } from '@rms/domain';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { cookings, documentLines, documents, documentVersions, stockItems, type Unit, users } from '../database/schema.ts';
import { FIRST_VERSION } from '../stock/document-versions.ts';

export const MOST_DOCUMENTS = 10;

/** An item that was sold out of a warehouse, and when for the last time on that day. */
export interface SoldItem {
  readonly warehouseId: string;
  readonly stockItemId: string;
  readonly lastSoldAt: Date;
}

export interface BroughtDocument {
  readonly id: string;
  readonly kind: MovementKind | 'cooking';
  readonly happenedAt: string;
  /** Who recorded it, also after somebody else has corrected it. */
  readonly userName: string;
  readonly quantity: string;
  /** Null for a cooking: nobody has written one. */
  readonly price: string | null;
  /** What has gone into a cooking. Empty for the others. */
  readonly ingredients: { readonly name: string; readonly unit: Unit; readonly quantity: string }[];
}

export interface BroughtItem {
  readonly documents: BroughtDocument[];
  readonly hasEarlierDocuments: boolean;
}

interface DocumentRow extends Record<string, unknown> {
  readonly stockItemId: string;
  readonly versionId: string;
  readonly id: string;
  readonly kind: BroughtDocument['kind'];
  readonly happenedAt: string;
  readonly userName: string;
  readonly quantity: string;
  readonly price: string | null;
}

/** The last documents of every item over all of its warehouses, one more than is shown: so it is known whether there are earlier ones. */
async function readRows(transaction: NodePgDatabase, sold: readonly SoldItem[], seesStock: boolean): Promise<DocumentRow[]> {
  const wanted = JSON.stringify(sold.map(({ warehouseId, stockItemId, lastSoldAt }) => ({ warehouse_id: warehouseId, stock_item_id: stockItemId, last_sold_at: lastSoldAt })));
  const { rows } = await transaction.execute<DocumentRow>(sql`
    with sold as (select * from json_to_recordset(${wanted}::json) as one(warehouse_id uuid, stock_item_id uuid, last_sold_at timestamptz)),
    brought as (
      select sold.*, ${documentLines.documentVersionId} as version_id, ${documentLines.lineNumber} as line_number, ${documentLines.quantity} as quantity, ${documentLines.price} as price, false as is_made
      from sold join ${documentLines} on ${documentLines.stockItemId} = sold.stock_item_id
      union all
      select sold.*, ${cookings.documentVersionId}, 1, ${cookings.quantity}, null, true
      from sold join ${cookings} on ${cookings.preparationId} = sold.stock_item_id
    ),
    numbered as (
      select brought.*, ${documents.id} as document_id, ${documents.kind} as kind, ${documentVersions.happenedAt} as happened_at,
        row_number() over (partition by brought.stock_item_id order by ${documentVersions.happenedAt} desc, ${documents.recordingOrder} desc, brought.line_number desc) as place
      from brought
        join ${documentVersions} on ${documentVersions.id} = brought.version_id
        join ${documents} on ${documents.id} = ${documentVersions.documentId}
      where ${documentVersions.warehouseId} = brought.warehouse_id and ${documentVersions.happenedAt} <= brought.last_sold_at
        -- What a cooking has taken and what somebody has counted are lines too, but they have brought nothing.
        and ${seesStock ? sql`(brought.is_made or ${documents.kind} in ('goods_receipt', 'stocktake'))` : sql`${documents.kind} = 'goods_receipt'`}
        and not exists (select from ${documentVersions} as newer where newer.document_id = ${documents.id} and newer.version > ${documentVersions.version})
    )
    select numbered.stock_item_id as "stockItemId", version_id as "versionId", numbered.document_id as id, kind,
      to_char(numbered.happened_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "happenedAt", ${users.name} as "userName", numbered.quantity::text as quantity, numbered.price::text as price
    from numbered
      join ${documentVersions} as original on original.document_id = numbered.document_id and original.version = ${FIRST_VERSION}
      join ${users} on ${users.id} = original.author_id
    where place <= ${MOST_DOCUMENTS + 1}
    order by numbered.stock_item_id, place`);
  return rows;
}

async function readIngredients(transaction: NodePgDatabase, versionIds: readonly string[]): Promise<ReadonlyMap<string, BroughtDocument['ingredients']>> {
  if (versionIds.length === 0) return new Map();
  const rows = await transaction
    .select({ versionId: documentLines.documentVersionId, name: stockItems.name, unit: stockItems.unit, quantity: documentLines.quantity })
    .from(documentLines)
    .innerJoin(stockItems, eq(stockItems.id, documentLines.stockItemId))
    .where(inArray(documentLines.documentVersionId, [...versionIds]))
    .orderBy(asc(documentLines.documentVersionId), asc(documentLines.lineNumber));
  return new Map([...Map.groupBy(rows, ({ versionId }) => versionId)].map(([id, own]) => [id, own.map(({ name, unit, quantity }) => ({ name, unit, quantity: decimal(quantity).toString() }))]));
}

/**
 * What has brought these items into their warehouses until they were sold for the last time, by the item, the newest first.
 * `seesStock`: otherwise it is as if there were only goods receipts. Cookings and opening balances belong to the stock.
 */
export async function readBroughtItems(transaction: NodePgDatabase, sold: readonly SoldItem[], seesStock: boolean): Promise<ReadonlyMap<string, BroughtItem>> {
  if (sold.length === 0) return new Map();
  const byItem = Map.groupBy(await readRows(transaction, sold, seesStock), ({ stockItemId }) => stockItemId);
  const shown = new Map([...byItem].map(([item, rows]) => [item, rows.slice(0, MOST_DOCUMENTS)]));
  const cooked = [...shown.values()].flat().filter(({ kind }) => kind === 'cooking');
  const ingredients = await readIngredients(transaction, cooked.map(({ versionId }) => versionId));
  return new Map(
    [...shown].map(([item, rows]) => [
      item,
      {
        documents: rows.map(({ id, kind, happenedAt, userName, quantity, price, versionId }) => ({
          id,
          kind,
          happenedAt,
          userName,
          quantity: decimal(quantity).toString(),
          price: price === null ? null : decimal(price).toString(),
          ingredients: ingredients.get(versionId) ?? [],
        })),
        hasEarlierDocuments: (byItem.get(item)?.length ?? 0) > rows.length,
      },
    ]),
  );
}
