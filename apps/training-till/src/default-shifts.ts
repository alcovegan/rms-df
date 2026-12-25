import { type Amount, parseAmount } from './amount.ts';
import { addDays, dayOfTill } from './days.ts';
import type { Line, Receipt, Shift } from './shifts.ts';

const SHIFT_NUMBER = 241;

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

/** What the till starts with: always the same shift, closed yesterday. */
export function createDefaultShifts(now: Date): readonly Shift[] {
  const day = addDays(dayOfTill(now), -1);
  return [
    {
      number: SHIFT_NUMBER,
      accountingDay: day,
      openedAt: `${day}T09:52:14.38`,
      closedAt: `${day}T23:07:41.905`,
      receipts: RECEIPTS,
    },
  ];
}
