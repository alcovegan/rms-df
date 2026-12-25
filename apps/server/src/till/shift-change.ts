import { completeWith, hasSameContent, type ShiftContent, tellsMore } from './shift-content.ts';
import type { TillShift } from './till.ts';

export interface StoredVersion {
  /** 1, 2, 3 and so on within the shift. */
  readonly version: number;
  readonly content: ShiftContent;
}

/**
 * `fill`: the till has only told something about the same shift that it had not told before, so its version gets it.
 * `refuse`: what RMS has stays, and the till has to be asked again.
 */
export type ShiftChange = 'none' | 'add' | 'rewrite' | 'fill' | 'refuse';

const hasSales = ({ saleLines }: ShiftContent): boolean => saleLines.length > 0;

/**
 * While a shift is going on, new sales are not a correction, so its only version grows. That version is frozen from the
 * moment the shift was seen closed: every later change is a correction and gets a version of its own (docs/adr/0005).
 */
export function chooseChange(stored: StoredVersion | undefined, loaded: TillShift): ShiftChange {
  if (!stored) return 'add';
  const { version, content } = stored;
  const isDeclaredEmpty = loaded.declaredTotal?.toString() === '0';
  if (hasSales(content) && !hasSales(loaded) && !isDeclaredEmpty) return 'refuse';
  if (hasSameContent(content, loaded)) return tellsMore(content, loaded) ? 'fill' : 'none';
  return version === 1 && content.closedAt === null ? 'rewrite' : 'add';
}

export interface PlannedChange {
  readonly change: ShiftChange;
  /** What is written then. */
  readonly shift: TillShift;
}

/** A till that says less than before must not make RMS forget anything, whatever else has changed in the shift. */
export function planChange(stored: StoredVersion | undefined, loaded: TillShift): PlannedChange {
  const shift = stored ? completeWith(loaded, stored.content) : loaded;
  return { change: chooseChange(stored, shift), shift };
}
