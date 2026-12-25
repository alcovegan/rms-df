import type { Decimal, MovementKind } from '@rms/domain';

export interface DocumentLine {
  readonly stockItemId: string;
  readonly quantity: Decimal;
  readonly price: Decimal;
}

/** What the author of a receipt has said about an order. */
export interface Purchase {
  /** Null: there is none, so it is an off-agreement purchase. */
  readonly orderId: string | null;
}

/** What a receipt or a stocktake says, whoever keeps it. */
export interface DocumentContent {
  readonly kind: MovementKind;
  readonly warehouseId: string;
  readonly authorId: string;
  readonly happenedAt: Date;
  /** Only of a receipt. Left out if nobody was asked: in a receipt from before the orders. */
  readonly purchase?: Purchase | undefined;
  /** In the order in which the author has written them. */
  readonly lines: readonly DocumentLine[];
}

export interface RecordedDocument extends DocumentContent {
  readonly id: string;
}

function isSameLine(one: DocumentLine, other: DocumentLine | undefined): boolean {
  return (
    one.stockItemId === other?.stockItemId &&
    one.quantity.toString() === other.quantity.toString() &&
    one.price.toString() === other.price.toString()
  );
}

/** Whether a document is the same one sent again. Values count, not how they are written: 9.5 and 9.50 are the same. */
export function isSameContent(one: DocumentContent, other: DocumentContent): boolean {
  return (
    one.kind === other.kind &&
    one.warehouseId === other.warehouseId &&
    one.authorId === other.authorId &&
    one.happenedAt.getTime() === other.happenedAt.getTime() &&
    // A phone that was not asked about an order does not name one either: its receipt sent again is the same one.
    (one.purchase?.orderId ?? null) === (other.purchase?.orderId ?? null) &&
    one.lines.length === other.lines.length &&
    one.lines.every((line, index) => isSameLine(line, other.lines[index]))
  );
}

/** What a person says about a cooking. What it takes follows from the recipe. */
export interface CookingContent {
  readonly warehouseId: string;
  readonly authorId: string;
  readonly happenedAt: Date;
  readonly preparationId: string;
  /** What has really come out. */
  readonly quantity: Decimal;
  /** The one that the author has seen. */
  readonly recipeId: string;
}

export interface CookingToRecord extends CookingContent {
  readonly id: string;
}

export function isSameCooking(one: CookingContent, other: CookingContent): boolean {
  return (
    one.warehouseId === other.warehouseId &&
    one.authorId === other.authorId &&
    one.happenedAt.getTime() === other.happenedAt.getTime() &&
    one.preparationId === other.preparationId &&
    one.quantity.toString() === other.quantity.toString() &&
    one.recipeId === other.recipeId
  );
}

/** New prices for some lines of a receipt or a stocktake. */
export interface PriceCorrection {
  readonly id: string;
  readonly documentId: string;
  readonly kind: MovementKind;
  readonly authorId: string;
  /** The version that the author has seen. */
  readonly version: number;
  /** By the number of the line. */
  readonly prices: ReadonlyMap<number, Decimal>;
}

export interface NumberedPrice {
  readonly lineNumber: number;
  readonly price: Decimal;
}

/** The prices that are really different: written in another way they are the same. Undefined if there is no such line. */
export function findNewPrices(lines: readonly NumberedPrice[], prices: ReadonlyMap<number, Decimal>): Map<number, Decimal> | undefined {
  const current = new Map(lines.map(({ lineNumber, price }) => [lineNumber, price.toString()]));
  if ([...prices.keys()].some((lineNumber) => !current.has(lineNumber))) return undefined;
  return new Map([...prices].filter(([lineNumber, price]) => price.toString() !== current.get(lineNumber)));
}

/** Whether these prices turn the lines of one version into the lines of the next one. */
export function leadsTo(before: readonly NumberedPrice[], prices: ReadonlyMap<number, Decimal>, after: readonly NumberedPrice[]): boolean {
  const changed = findNewPrices(before, prices);
  return (
    changed !== undefined &&
    before.length === after.length &&
    after.every(({ lineNumber, price }) => {
      const expected = changed.get(lineNumber) ?? before.find((line) => line.lineNumber === lineNumber)?.price;
      return expected?.toString() === price.toString();
    })
  );
}
