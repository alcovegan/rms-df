import { type Mapping, parseObjects } from './json.js';
import type { TrainingLine, TrainingReceipt, TrainingShift } from './training-till.js';

/** The clock of the training till and the default of TILL_TIME_ZONE. Moscow has had no summer time since 2014. */
const MOSCOW_OFFSET = '+03:00';
const MOSCOW_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
const FIRST_NUMBER = 501;
/** The training till gives the next number to a shift that a sale of now opens. That one must not belong to another scenario. */
const NUMBERS_BETWEEN = 10;

let nextNumber = FIRST_NUMBER;

/** RMS keeps what it has loaded, so every scenario works with shifts of its own. */
export function newShiftNumber(): number {
  nextNumber += NUMBERS_BETWEEN;
  return nextNumber;
}

/** Local time of the till as iiko prints it: without a zone. */
export function tillTime(shiftMs = 0): string {
  return new Date(Date.now() + MOSCOW_OFFSET_MS + shiftMs).toISOString().slice(0, 19);
}

/** Calendar day of the till, today or the given number of days away from it. */
export function tillDay(daysFromToday = 0): string {
  return tillTime(daysFromToday * DAY_MS).slice(0, 10);
}

export function nextDay(day: string): string {
  return new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10);
}

/** Milliseconds since the epoch of a local time of the till. */
export function momentOf(localTime: string, offset = MOSCOW_OFFSET): number {
  return Date.parse(`${localTime}${offset}`);
}

export function line(dishName: string, sum: string, quantity = '1'): TrainingLine {
  return { dishCode: `code ${dishName}`, dishName, quantity, sum };
}

export function receipt(number: number | null, ...lines: readonly TrainingLine[]): TrainingReceipt {
  return { number, lines };
}

/** A closed shift of yesterday with two receipts, 1 500,50 in total, unless told otherwise. */
export function trainingShift(changes: Partial<TrainingShift> = {}): TrainingShift {
  const day = changes.accountingDay ?? tillDay(-1);
  return {
    number: newShiftNumber(),
    accountingDay: day,
    openedAt: `${day}T10:00:00`,
    closedAt: `${day}T23:00:00`,
    receipts: [receipt(1, line('Борщ', '450.5')), receipt(2, line('Пицца', '1050'))],
    ...changes,
  };
}

/** The bare list that `GET /resto/api/v2/cashshifts/list` answers with. */
export function rowsOfList(text: string): Mapping[] {
  return parseObjects(text);
}

/** An exact number as text without zeros at the end: `84500.00` and `84500` are the same amount. */
export function plainAmount(text: string): string {
  if (!/^-?\d+(\.\d+)?$/.test(text)) throw new Error(`Expected an exact decimal number as text, got "${text}"`);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}
