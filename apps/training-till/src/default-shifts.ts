import { type Amount, parseAmount } from './amount.ts';
import { addDays, dayOfTill } from './days.ts';
import type { Line, Receipt, Shift } from './shifts.ts';

const SHIFT_NUMBER = 241;

/** Scenarios begin with an empty till and put there what they need. */
const NO_SHIFTS = 'none';
/** A till in every venue of a network. */
const NETWORK = 'network';

export interface Dish {
  readonly code: string;
  readonly name: string;
  readonly price: number;
}

const CAESAR: Dish = { code: '00012', name: 'Салат «Цезарь»', price: 450 };
const BORSCHT: Dish = { code: '00015', name: 'Борщ', price: 380 };
const PASTA: Dish = { code: '00027', name: 'Паста карбонара', price: 520 };
const STEAK: Dish = { code: '00031', name: 'Стейк рибай', price: 1890 };
const CHEESECAKE: Dish = { code: '00044', name: 'Чизкейк', price: 340 };
const CAPPUCCINO: Dish = { code: '00102', name: 'Капучино', price: 230 };
const TEA: Dish = { code: '00105', name: 'Чай', price: 180 };

/** What the till sells: `GET /training/menu`. */
export const MENU: readonly Dish[] = [CAESAR, BORSCHT, PASTA, STEAK, CHEESECAKE, CAPPUCCINO, TEA];

function amountOf(value: number): Amount {
  return parseAmount(String(value));
}

function sell(dish: Dish, count = 1): Line {
  return { dishCode: dish.code, dishName: dish.name, quantity: amountOf(count), sum: amountOf(dish.price * count) };
}

/** A discount or a portion by weight: the sum does not follow from the price. */
function sellFor(dish: Dish, quantity: string, sum: string): Line {
  return { dishCode: dish.code, dishName: dish.name, quantity: parseAmount(quantity), sum: parseAmount(sum) };
}

const RECEIPTS: readonly Receipt[] = [
  { number: 1, lines: [sell(CAPPUCCINO), sell(CHEESECAKE)] },
  { number: 2, lines: [sell(BORSCHT), sell(TEA)] },
  { number: 3, lines: [sell(CAESAR, 2), sell(PASTA), sell(TEA, 2)] },
  { number: 4, lines: [sellFor(PASTA, '1', '468')] },
  { number: null, lines: [sell(CAPPUCCINO)] },
  { number: 5, lines: [sell(BORSCHT, 2), sell(CAESAR)] },
  { number: 6, lines: [sellFor(STEAK, '0.35', '1984.5'), sell(TEA)] },
  { number: 7, lines: [sell(CAESAR), sell(CAPPUCCINO)] },
  { number: null, lines: [sell(CAPPUCCINO), sell(CHEESECAKE)] },
  { number: 8, lines: [sell(PASTA, 2), sell(CHEESECAKE, 2), sell(CAPPUCCINO, 2)] },
  { number: 9, lines: [sell(STEAK), sell(CAESAR), sell(TEA)] },
  { number: 10, lines: [sell(CAESAR, 2), sell(BORSCHT)] },
];

interface ShiftOfYesterday extends Pick<Shift, 'number' | 'pointOfSale' | 'receipts'> {
  /** Times of the day. */
  readonly opened: string;
  readonly closed: string;
}

/** Without a point of sale: it is the usual one of the till. */
const USUAL_SHIFT: ShiftOfYesterday = { number: SHIFT_NUMBER, opened: '09:52:14.38', closed: '23:07:41.905', receipts: RECEIPTS };

/** The other venues of the network. This till only knows the ids of their points of sale, as a real one does. */
const OTHER_SHIFTS: readonly ShiftOfYesterday[] = [
  {
    number: 242,
    pointOfSale: '019b7000-0000-7000-8000-000000010602',
    opened: '10:01:03.112',
    closed: '23:30:20.5',
    receipts: [
      { number: 1, lines: [sell(CAESAR, 3), sell(TEA, 3)] },
      { number: 2, lines: [sell(PASTA, 2), sell(CAPPUCCINO, 2)] },
      { number: 3, lines: [sell(STEAK, 2), sell(CAESAR, 2)] },
      { number: 4, lines: [sellFor(CAESAR, '4', '1620'), sell(CHEESECAKE)] },
      { number: 5, lines: [sell(BORSCHT, 3)] },
      { number: 6, lines: [sell(PASTA), sell(CAESAR, 2), sell(TEA)] },
    ],
  },
  {
    number: 243,
    pointOfSale: '019b7000-0000-7000-8000-000000010603',
    opened: '08:00:47.9',
    closed: '21:02:11.04',
    receipts: [
      { number: 1, lines: [sell(CAPPUCCINO, 2), sell(CHEESECAKE)] },
      { number: 2, lines: [sell(CAPPUCCINO)] },
      { number: 3, lines: [sell(TEA), sell(CHEESECAKE, 2)] },
      { number: 4, lines: [sell(CAESAR), sell(CAPPUCCINO)] },
    ],
  },
  {
    number: 244,
    pointOfSale: '019b7000-0000-7000-8000-000000010604',
    opened: '08:30:00.25',
    closed: '20:04:55.7',
    receipts: [
      { number: 1, lines: [sell(TEA, 2)] },
      { number: 2, lines: [sell(BORSCHT), sell(TEA)] },
      { number: 3, lines: [sell(CAESAR, 2), sell(TEA, 2)] },
    ],
  },
  {
    number: 245,
    pointOfSale: '019b7000-0000-7000-8000-000000010605',
    opened: '09:45:30.6',
    closed: '22:58:09.33',
    receipts: [
      { number: 1, lines: [sell(BORSCHT, 2), sell(CAESAR, 2)] },
      { number: 2, lines: [sell(PASTA, 2)] },
      { number: 3, lines: [sell(CAESAR, 3), sell(CAPPUCCINO)] },
      { number: 4, lines: [sellFor(STEAK, '0.4', '2268')] },
      { number: 5, lines: [sell(PASTA), sell(TEA)] },
    ],
  },
  {
    number: 246,
    pointOfSale: '019b7000-0000-7000-8000-000000010606',
    opened: '08:10:19.01',
    closed: '21:15:40.8',
    receipts: [
      { number: 1, lines: [sell(CAPPUCCINO, 3)] },
      { number: 2, lines: [sell(CAESAR), sell(CHEESECAKE)] },
      { number: 3, lines: [sell(CAPPUCCINO), sell(TEA)] },
    ],
  },
];

function closedYesterday(now: Date, shifts: readonly ShiftOfYesterday[]): readonly Shift[] {
  const day = addDays(dayOfTill(now), -1);
  return shifts.map(({ opened, closed, ...shift }) => ({ ...shift, accountingDay: day, openedAt: `${day}T${opened}`, closedAt: `${day}T${closed}` }));
}

/** What the till usually starts with: always the same shift, closed yesterday. */
export function createDefaultShifts(now: Date): readonly Shift[] {
  return closedYesterday(now, [USUAL_SHIFT]);
}

/** What the till starts with. `wanted`: `TRAINING_TILL_SHIFTS`. */
export function createFirstShifts(wanted: string | undefined, now: Date): readonly Shift[] {
  if (wanted === NO_SHIFTS) return [];
  return wanted === NETWORK ? closedYesterday(now, [USUAL_SHIFT, ...OTHER_SHIFTS]) : createDefaultShifts(now);
}
