import { COUNTED_QUANTITY, findNumberProblem, type NumberProblem } from '@rms/domain';
import { z } from 'zod';

import { toNumberText } from '../forms/entered-number.ts';
import type { SheetItem } from './ask-count.ts';

/** As the server takes it. */
export const MOST_LINES = 200;

/**
 * What a person has chosen and typed, right or wrong. Every warehouse has quantities of its own: what was typed for one
 * shelf never gets onto another one.
 */
export const enteredCountSchema = z.object({
  userId: z.string(),
  warehouseId: z.string(),
  /** By the warehouse and then by the item. An empty field is not there. */
  quantities: z.record(z.string(), z.record(z.string(), z.string())),
  /** By the warehouse: the last count that was only a part of what had been typed there. The rest waits for the next one. */
  parts: z.record(z.string(), z.string()),
});
export type EnteredCount = z.infer<typeof enteredCountSchema>;

export const countBodySchema = z.object({
  id: z.string(),
  warehouseId: z.string(),
  happenedAt: z.string(),
  lines: z.array(z.object({ stockItemId: z.string(), quantity: z.string() })),
});
export type CountBody = z.infer<typeof countBodySchema>;

/** Exactly what has been sent. It is repeated without a change until the server has clearly answered. */
export const sentCountSchema = z.object({
  userId: z.string(),
  /** For the result: the answer names only the items. */
  userName: z.string(),
  warehouseName: z.string(),
  isPart: z.boolean(),
  body: countBodySchema,
});
export type SentCount = z.infer<typeof sentCountSchema>;

export function quantitiesOf({ quantities, warehouseId }: EnteredCount): Readonly<Record<string, string>> {
  return quantities[warehouseId] ?? {};
}

function isTyped(text: string | undefined): text is string {
  return text !== undefined && text.trim() !== '';
}

/** What was counted, in the order of the sheet. An empty field was not counted, and 0 means that there is nothing. */
export function findCounted(entered: EnteredCount, sheet: readonly SheetItem[]): SheetItem[] {
  const quantities = quantitiesOf(entered);
  return sheet.filter(({ stockItemId }) => isTyped(quantities[stockItemId]));
}

/** What goes at once if more was counted. The rest stays typed: nobody has to empty a field. */
export function firstPart(counted: readonly SheetItem[]): readonly SheetItem[] {
  return counted.slice(0, MOST_LINES);
}

/** Never says that a number is unusual: that would tell what the books say. */
export function findQuantityMistake(text: string | undefined): NumberProblem | undefined {
  return isTyped(text) ? findNumberProblem(toNumberText(text), COUNTED_QUANTITY) : undefined;
}

/** Only among these items: a mistake in what is not sent yet stays in its field and stops nothing. */
export function hasMistakes(entered: EnteredCount, items: readonly SheetItem[]): boolean {
  const quantities = quantitiesOf(entered);
  return items.some(({ stockItemId }) => findQuantityMistake(quantities[stockItemId]) !== undefined);
}

export function withQuantity(entered: EnteredCount, stockItemId: string, text: string): EnteredCount {
  const others = without(quantitiesOf(entered), stockItemId);
  return withQuantities(entered, text === '' ? others : { ...others, [stockItemId]: text });
}

function without<T>(all: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const { [key]: _gone, ...others } = all;
  return others;
}

function withQuantities(entered: EnteredCount, next: Readonly<Record<string, string>>): EnteredCount {
  const { warehouseId, quantities } = entered;
  const others = without(quantities, warehouseId);
  return { ...entered, quantities: Object.keys(next).length === 0 ? others : { ...others, [warehouseId]: next } };
}

/** The person and the warehouse stay, and so does what was typed for the other warehouses. */
export function withoutQuantities(entered: EnteredCount): EnteredCount {
  return { ...withQuantities(entered, {}), parts: without(entered.parts, entered.warehouseId) };
}

/** After a part of it is recorded: what was not sent waits for the next count. */
export function withoutSent(entered: EnteredCount, { isPart, body }: SentCount): EnteredCount {
  if (!isPart) return withoutQuantities(entered);
  const sent = new Set(body.lines.map(({ stockItemId }) => stockItemId));
  const rest = Object.fromEntries(Object.entries(quantitiesOf(entered)).filter(([stockItemId]) => !sent.has(stockItemId)));
  return { ...withQuantities(entered, rest), parts: { ...entered.parts, [entered.warehouseId]: body.id } };
}

export interface CountRest {
  readonly warehouseId: string;
  readonly size: number;
}

/** What still waits after this count was recorded as a part. */
export function findRest({ parts, quantities }: EnteredCount, countId: string): CountRest | undefined {
  const [warehouseId] = Object.entries(parts).find(([, partId]) => partId === countId) ?? [];
  const size = Object.keys(quantities[warehouseId ?? ''] ?? {}).length;
  return warehouseId !== undefined && size > 0 ? { warehouseId, size } : undefined;
}

/** Only for quantities without mistakes. */
export function toCountBody(id: string, happenedAt: string, entered: EnteredCount, counted: readonly SheetItem[]): CountBody {
  const quantities = quantitiesOf(entered);
  return {
    id,
    warehouseId: entered.warehouseId,
    happenedAt,
    lines: counted.map(({ stockItemId }) => ({ stockItemId, quantity: toNumberText(quantities[stockItemId] ?? '') })),
  };
}
