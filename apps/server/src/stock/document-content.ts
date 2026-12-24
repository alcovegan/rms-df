import type { Decimal, MovementKind } from '@rms/domain';

export interface DocumentLine {
  readonly stockItemId: string;
  readonly quantity: Decimal;
  readonly price: Decimal;
}

/** What a document says, whoever keeps it. */
export interface DocumentContent {
  readonly kind: MovementKind;
  readonly warehouseId: string;
  readonly authorId: string;
  readonly happenedAt: Date;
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
    one.lines.length === other.lines.length &&
    one.lines.every((line, index) => isSameLine(line, other.lines[index]))
  );
}
