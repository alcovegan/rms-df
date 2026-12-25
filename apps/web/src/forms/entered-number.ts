import { type Decimal, decimal, findNumberProblem, type NumberRule } from '@rms/domain';

/** A keypad of a phone has either a comma or a point, depending on its language. */
export function toNumberText(entered: string): string {
  return entered.trim().replace(',', '.');
}

/** A number of the server the way a person would type it. */
export function toEnteredText(number: string): string {
  return number.replace('.', ',');
}

/** Undefined while the number is missing or wrong. */
export function readEntered(entered: string, rule: NumberRule): Decimal | undefined {
  const text = toNumberText(entered);
  return findNumberProblem(text, rule) === undefined ? decimal(text) : undefined;
}
