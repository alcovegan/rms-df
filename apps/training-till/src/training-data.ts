import { isAmountText, parseAmount } from './amount.ts';
import { isDay, isLocalTime } from './days.ts';
import { Refusal } from './refusal.ts';
import { idOf, type Line, type Receipt, type Shift } from './shifts.ts';
import { type Fields, isFields } from './unknown-data.ts';

export interface TillSettings {
  /** How many tokens may live at the same time. */
  readonly licensePlaces: number;
  readonly tokenLifetimeSeconds: number;
  /** How long the till thinks over every request for data. */
  readonly responseDelayMs: number;
  /** How much later than the shift itself its sales arrive. */
  readonly salesDelaySeconds: number;
}

export const DEFAULT_SETTINGS: TillSettings = {
  licensePlaces: 1,
  tokenLifetimeSeconds: 3_600,
  responseDelayMs: 0,
  salesDelaySeconds: 0,
};

function read<T>(source: Fields, name: string, isRight: (value: unknown) => value is T): T {
  const value = source[name];
  if (!isRight(value)) throw new Refusal(400, `Wrong "${name}": ${JSON.stringify(value) ?? 'nothing'}`);
  return value;
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isWhole = (value: unknown): value is number => Number.isSafeInteger(value);
const isObjectList = (value: unknown): value is readonly Fields[] => Array.isArray(value) && value.every(isFields);
const isNullOr =
  <T>(isRight: (value: unknown) => value is T) =>
  (value: unknown): value is T | null =>
    value === null || isRight(value);

function readLine(source: Fields): Line {
  return {
    dishCode: read(source, 'dishCode', isText),
    dishName: read(source, 'dishName', isText),
    quantity: parseAmount(read(source, 'quantity', isAmountText)),
    sum: parseAmount(read(source, 'sum', isAmountText)),
  };
}

function readReceipt(source: Fields): Receipt {
  return {
    number: read(source, 'number', isNullOr(isWhole)),
    lines: read(source, 'lines', isObjectList).map(readLine),
  };
}

function readShift(source: Fields): Shift {
  return {
    number: read(source, 'number', isWhole),
    accountingDay: read(source, 'accountingDay', isDay),
    openedAt: read(source, 'openedAt', isLocalTime),
    closedAt: read(source, 'closedAt', isNullOr(isLocalTime)),
    receipts: read(source, 'receipts', isObjectList).map(readReceipt),
  };
}

function toFields(body: unknown): Fields {
  if (!isFields(body)) throw new Refusal(400, 'Expected an object');
  return body;
}

export function readShifts(body: unknown): readonly Shift[] {
  const shifts = read(toFields(body), 'shifts', isObjectList).map(readShift);
  if (new Set(shifts.map(idOf)).size < shifts.length) {
    throw new Refusal(400, 'Two shifts have the same number on the same accounting day');
  }
  return shifts;
}

/** Settings that are not named stay as they are. */
export function readSettings(body: unknown, current: TillSettings): TillSettings {
  const changes = toFields(body);
  for (const [name, value] of Object.entries(changes)) {
    const isKnown = Object.hasOwn(DEFAULT_SETTINGS, name);
    if (!isKnown || typeof value !== 'number' || value < 0) {
      throw new Refusal(400, `Wrong setting "${name}": ${JSON.stringify(value)}`);
    }
  }
  return { ...current, ...changes };
}
