import { type Decimal, decimal, type MovementKind } from '@rms/domain';
import { and, asc, desc, eq, inArray, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { type AnsweredBalance, cookings, documentLines, documents, documentVersions, stockItems } from '../database/schema.ts';
import type { NamedItem } from './balances.ts';
import type { CountedLine } from './count-content.ts';
import type { DocumentLine, Purchase } from './document-content.ts';

export const FIRST_VERSION = 1;

interface VersionFacts {
  readonly id: string;
  readonly documentId: string;
  readonly version: number;
  readonly recordingOrder: number;
  readonly warehouseId: string;
  readonly authorId: string;
  readonly happenedAt: Date;
  /** The answer that its author has got. */
  readonly answeredStock: readonly AnsweredBalance[];
}

export interface PricedLine extends DocumentLine {
  readonly lineNumber: number;
}

/** A receipt or an opening balance. */
export interface PricedVersion extends VersionFacts {
  readonly kind: MovementKind;
  readonly purchase?: Purchase | undefined;
  readonly lines: readonly PricedLine[];
}

export interface CookingVersion extends VersionFacts {
  readonly kind: 'cooking';
  readonly preparationId: string;
  readonly quantity: Decimal;
  readonly recipeId: string;
  readonly answeredCost: string;
  /** What has been taken. */
  readonly lines: readonly Omit<PricedLine, 'price'>[];
}

export interface CountVersion extends VersionFacts {
  readonly kind: 'stock_count';
  readonly lines: readonly (CountedLine & { readonly lineNumber: number })[];
}

export type DocumentVersion = PricedVersion | CookingVersion | CountVersion;

/** Whether somebody has written prices into it: only those can be corrected. */
export function isPriced(version: DocumentVersion): version is PricedVersion {
  return version.kind !== 'cooking' && version.kind !== 'stock_count';
}

function readPrice({ price, documentVersionId }: typeof documentLines.$inferSelect): Decimal {
  if (price === null) throw new Error(`A line of the version ${documentVersionId} has no price`);
  return decimal(price);
}

function readPurchase({ purchaseOrderId, isOffAgreement }: typeof documentVersions.$inferSelect): Purchase | undefined {
  return purchaseOrderId !== null || isOffAgreement ? { orderId: purchaseOrderId } : undefined;
}

async function readVersion(database: NodePgDatabase, condition: SQL | undefined): Promise<DocumentVersion | undefined> {
  const [row] = await database
    .select({ document: documents, version: documentVersions, cooking: cookings })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .leftJoin(cookings, eq(cookings.documentVersionId, documentVersions.id))
    .where(condition)
    .orderBy(desc(documentVersions.version))
    .limit(1);
  if (!row) return undefined;
  const { document, version, cooking } = row;
  const lines = await database
    .select()
    .from(documentLines)
    .where(eq(documentLines.documentVersionId, version.id))
    .orderBy(asc(documentLines.lineNumber));
  const facts: VersionFacts = { ...version, recordingOrder: document.recordingOrder };
  const toLine = ({ lineNumber, stockItemId, quantity }: (typeof lines)[number]) => ({ lineNumber, stockItemId, quantity: decimal(quantity) });
  const { kind } = document;
  if (kind === 'stock_count') return { ...facts, kind, lines: lines.map(toLine) };
  if (kind !== 'cooking') {
    return { ...facts, kind, purchase: readPurchase(version), lines: lines.map((line) => ({ ...toLine(line), price: readPrice(line) })) };
  }
  if (!cooking) throw new Error(`The cooking ${document.id} has made nothing`);
  const { preparationId, quantity, recipeId, answeredCost } = cooking;
  return { ...facts, kind, preparationId, quantity: decimal(quantity), recipeId, answeredCost, lines: lines.map(toLine) };
}

/** The version in force. */
export function readLastVersion(database: NodePgDatabase, documentId: string): Promise<DocumentVersion | undefined> {
  return readVersion(database, eq(documentVersions.documentId, documentId));
}

export function readVersionNumber(database: NodePgDatabase, documentId: string, version: number): Promise<DocumentVersion | undefined> {
  return readVersion(database, and(eq(documentVersions.documentId, documentId), eq(documentVersions.version, version)));
}

/** By its own id: that of a correction is made by the phone. */
export function readVersionById(database: NodePgDatabase, id: string): Promise<DocumentVersion | undefined> {
  return readVersion(database, eq(documentVersions.id, id));
}

/** By name, as the stock is shown. */
export function readItems(database: NodePgDatabase, ids: readonly string[]): Promise<(typeof stockItems.$inferSelect)[]> {
  return database
    .select()
    .from(stockItems)
    .where(inArray(stockItems.id, [...ids]))
    .orderBy(asc(stockItems.name), asc(stockItems.id));
}

/** Finds the name for an id. */
export function nameItems(items: readonly NamedItem[]): (id: string) => NamedItem {
  const byId = new Map(items.map((item) => [item.id, item]));
  return (id) => {
    const item = byId.get(id);
    if (!item) throw new Error(`There is no name for the item ${id}`);
    return item;
  };
}
