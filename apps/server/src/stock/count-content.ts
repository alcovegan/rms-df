import type { Decimal } from '@rms/domain';

export interface CountedLine {
  readonly stockItemId: string;
  readonly quantity: Decimal;
}

/** What somebody has counted in a warehouse. What the books say about it is not a part of it. */
export interface CountContent {
  readonly warehouseId: string;
  readonly authorId: string;
  readonly happenedAt: Date;
  /** Every item once, in the order in which the author has written them. */
  readonly lines: readonly CountedLine[];
}

export interface CountToRecord extends CountContent {
  readonly id: string;
}

/** Whether a count is the same one sent again. Values count, not how they are written: 3.2 and 3.20 are the same. */
export function isSameCount(one: CountContent, other: CountContent): boolean {
  return (
    one.warehouseId === other.warehouseId &&
    one.authorId === other.authorId &&
    one.happenedAt.getTime() === other.happenedAt.getTime() &&
    one.lines.length === other.lines.length &&
    one.lines.every(({ stockItemId, quantity }, index) => {
      const line = other.lines[index];
      return stockItemId === line?.stockItemId && quantity.toString() === line.quantity.toString();
    })
  );
}
