import { decimal, findNumberProblem, type NumberProblem, PRICE } from '@rms/domain';
import { z } from 'zod';

import { toNumberText } from '../forms/entered-number.ts';
import type { Choices } from '../stock/ask-stock.ts';
import type { PricedDocument, PricedLine } from './ask-document.ts';

/** Only what the person has typed: every other line follows the document, also after somebody else has corrected it. */
export const enteredCorrectionSchema = z.object({
  userId: z.string(),
  /** The version on the page when the first price was typed. Null before that. */
  version: z.int().nullable(),
  /** By the number of the line. */
  prices: z.record(z.string(), z.string()),
});
export type EnteredCorrection = z.infer<typeof enteredCorrectionSchema>;

export const correctionBodySchema = z.object({
  id: z.string(),
  version: z.int(),
  prices: z.array(z.object({ lineNumber: z.int(), price: z.string() })),
});
export type CorrectionBody = z.infer<typeof correctionBodySchema>;

/** `12.5` as «12,50»: kopecks only if there are any. */
export function priceText({ price }: Pick<PricedLine, 'price'>): string {
  const exact = decimal(price);
  const text = exact.toString();
  return text.includes('.') ? exact.toFixed(2).replace('.', ',') : text;
}

/** What stands in the field of a line. */
export function shownPrice({ prices }: EnteredCorrection, line: PricedLine): string {
  return prices[line.lineNumber] ?? priceText(line);
}

export interface CorrectionMistakes {
  readonly isUserMissing: boolean;
  /** By the number of the line. */
  readonly prices: ReadonlyMap<number, NumberProblem>;
  /** Every price is still the one of the document. */
  readonly isUnchanged: boolean;
  readonly count: number;
}

/** The lines whose price is right and another one than now. In another spelling it is the same. */
function findChanged(entered: EnteredCorrection, { lines }: PricedDocument): { lineNumber: number; price: string }[] {
  return lines.flatMap((line) => {
    const price = toNumberText(shownPrice(entered, line));
    const isWrong = findNumberProblem(price, PRICE) !== undefined;
    return isWrong || decimal(price).toString() === decimal(line.price).toString() ? [] : [{ lineNumber: line.lineNumber, price }];
  });
}

/** Everything that keeps the correction from being sent. */
export function findCorrectionMistakes(entered: EnteredCorrection, document: PricedDocument, { users }: Pick<Choices, 'users'>): CorrectionMistakes {
  const isUserMissing = !users.some(({ id }) => id === entered.userId);
  const prices = new Map(
    document.lines.flatMap((line) => {
      const problem = findNumberProblem(toNumberText(shownPrice(entered, line)), PRICE);
      return problem ? [[line.lineNumber, problem] as const] : [];
    }),
  );
  const isUnchanged = prices.size === 0 && findChanged(entered, document).length === 0;
  return { isUserMissing, prices, isUnchanged, count: Number(isUserMissing) + prices.size + Number(isUnchanged) };
}

/** Whether somebody else has corrected the document after the person has begun. */
export function isBegunEarlier({ version, prices }: EnteredCorrection, document: PricedDocument): boolean {
  return version !== null && version !== document.version && Object.keys(prices).length > 0;
}

/** Only for a correction without mistakes. */
export function toCorrectionBody(id: string, entered: EnteredCorrection, document: PricedDocument): CorrectionBody {
  return { id, version: document.version, prices: findChanged(entered, document) };
}
