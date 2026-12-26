import type { ExactNumber } from '../lib/exact-number.ts';
import { formatCalculatedMoney, formatCalendarDay, formatMoney, formatPercent } from '../lib/format.ts';
import type { ChartDay } from './ask-morning.ts';
import { findMissingPart, signOfMoney, withoutSign } from './numbers.ts';
import { chartTexts as texts } from './texts.ts';

export type ChartKind = 'overspend' | 'foodCost' | 'revenue';

/** One day of a chart: where it stands and what it says. */
export interface ChartPoint {
  readonly day: string;
  /** Only for drawing. Undefined: there is nothing to draw, and that is not a 0. */
  readonly value: number | undefined;
  /** What stands there instead of a mere number: «Переплата 34,66 ₽», «Смен не было». */
  readonly reading: string;
  /** Some dishes of that day have no cost, so the value is not that of the whole day. */
  readonly note?: string;
}

/** Why a day has no value although somebody has worked. */
function explainMissing(kind: ChartKind, { state, foodCost, target, revenueWithoutCost, revenue }: ChartDay): string {
  if (state === 'calculating') return texts.calculating;
  if (kind === 'overspend' && foodCost !== null && target === null) return texts.noTarget;
  const isCostKnown = revenue !== null && revenueWithoutCost !== null && signOfMoney(revenue) === 0 && signOfMoney(revenueWithoutCost) === 0;
  return kind === 'foodCost' && isCostKnown ? texts.noFoodCost : texts.unknownCost;
}

function readOverspend(overspend: ExactNumber): string {
  const sign = signOfMoney(overspend);
  if (sign === 0) return texts.asPlanned;
  return `${sign > 0 ? texts.overspent : texts.saved} ${formatCalculatedMoney(withoutSign(overspend))}`;
}

const READINGS: Readonly<Record<ChartKind, (value: ExactNumber) => string>> = { overspend: readOverspend, foodCost: formatPercent, revenue: formatMoney };

export function toPoint(kind: ChartKind, day: ChartDay): ChartPoint {
  if (day.revenue === null) return { day: day.day, value: undefined, reading: texts.noShift };
  const value = day[kind];
  if (value === null) return { day: day.day, value: undefined, reading: explainMissing(kind, day) };
  const missing = kind === 'revenue' ? undefined : findMissingPart(day.revenueWithoutCost);
  return {
    day: day.day,
    value: Number(value),
    reading: READINGS[kind](value),
    ...(missing !== undefined && { note: `${texts.incomplete} ${formatMoney(missing)} ${texts.ofRevenue}` }),
  };
}

type Known = ChartPoint & { readonly value: number };

/** What a chart shows, in words for somebody who does not see it. */
export function describeChart(kind: ChartKind, points: readonly ChartPoint[]): { readonly name: string; readonly summary: string } {
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last) return { name: texts[kind], summary: '' };
  const on = (day: string) => formatCalendarDay(day, last.day);
  const tell = ({ day, reading, note }: ChartPoint): string => `${on(day)}: ${reading}${note === undefined ? '' : `. ${note}`}`;
  const known = points.filter((point): point is Known => point.value !== undefined).toSorted((one, other) => one.value - other.value);
  const [lowest, highest] = [known[0], known.at(-1)];
  const range = lowest && highest && lowest !== highest ? [`${texts.highest} ${tell(highest)}`, `${texts.lowest} ${tell(lowest)}`] : [];
  return { name: `${texts[kind]}, ${texts.days}: ${texts.from} ${on(first.day)} ${texts.to} ${on(last.day)}`, summary: [tell(last), ...range].map((sentence) => `${sentence}.`).join(' ') };
}
