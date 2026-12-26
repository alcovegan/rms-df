import type { DocumentKind } from '@rms/domain';
import { and, eq } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import { documentVersions, type Unit, users, warehouses } from '../database/schema.ts';
import { FIRST_VERSION, isPriced, nameItems, readItems, readLastVersion } from './document-versions.ts';

interface ShownAmount {
  readonly name: string;
  readonly unit: Unit;
  readonly quantity: string;
}

/** A document as it is in force. */
export interface ShownDocument {
  readonly id: string;
  readonly kind: DocumentKind;
  readonly version: number;
  readonly warehouseName: string;
  /** ISO 8601 in UTC. */
  readonly happenedAt: string;
  /** Who recorded it, also after somebody else has corrected it. */
  readonly userName: string;
  /** Only of a cooking. */
  readonly preparation?: ShownAmount;
  /** Without prices for a cooking and for a count. */
  readonly lines: (ShownAmount & { readonly lineNumber: number; readonly price?: string })[];
}

/** Undefined if there is no such document. */
export type ReadDocument = (id: string) => Promise<ShownDocument | undefined>;

export function createDocumentReader({ api }: Pick<Database, 'api'>): ReadDocument {
  return async (id) => {
    // Without a transaction: a version never changes.
    const version = await readLastVersion(api, id);
    if (!version) return undefined;
    const made = version.kind === 'cooking' ? version : undefined;
    const itemIds = version.lines.map(({ stockItemId }) => stockItemId);
    const [items, [recorded]] = await Promise.all([
      readItems(api, made ? [made.preparationId, ...itemIds] : itemIds),
      api
        .select({ userName: users.name, warehouseName: warehouses.name })
        .from(documentVersions)
        .innerJoin(users, eq(users.id, documentVersions.authorId))
        .innerJoin(warehouses, eq(warehouses.id, documentVersions.warehouseId))
        .where(and(eq(documentVersions.documentId, id), eq(documentVersions.version, FIRST_VERSION))),
    ]);
    if (!recorded) throw new Error(`The document ${id} has no first version`);
    const itemOf = nameItems(items);
    const show = (stockItemId: string, quantity: { toString(): string }): ShownAmount => {
      const { name, unit } = itemOf(stockItemId);
      return { name, unit, quantity: quantity.toString() };
    };
    const facts = { id, kind: version.kind, version: version.version, happenedAt: version.happenedAt.toISOString(), ...recorded };
    if (isPriced(version)) {
      const lines = version.lines.map(({ lineNumber, stockItemId, quantity, price }) => ({
        lineNumber,
        ...show(stockItemId, quantity),
        price: price.toString(),
      }));
      return { ...facts, lines };
    }
    return {
      ...facts,
      ...(made && { preparation: show(made.preparationId, made.quantity) }),
      lines: version.lines.map(({ lineNumber, stockItemId, quantity }) => ({ lineNumber, ...show(stockItemId, quantity) })),
    };
  };
}
