import { decimal } from '@rms/domain';

import type { ExactNumber } from '../lib/exact-number.ts';
import { formatCalculatedMoney, formatMoney } from '../lib/format.ts';
import { formatQuantity, isBelowZero } from '../stock/format.ts';
import type { Unit } from '../stock/units.ts';
import type { CountLine, Difference } from './ask-count.ts';
import { resultTexts as texts } from './texts.ts';

export type DifferenceKind = 'shortage' | 'surplus' | 'agrees';

const ORDER: readonly DifferenceKind[] = ['shortage', 'surplus', 'agrees'];
const NAMES: Readonly<Record<Exclude<DifferenceKind, 'agrees'>, string>> = { shortage: texts.shortages, surplus: texts.surpluses };
const KOPECK_DECIMAL_PLACES = 2;
const LESS_THAN_KOPECK = 'меньше\u00A0копейки';

function kindOf({ quantityDifference }: Pick<Difference, 'quantityDifference'>): DifferenceKind {
  const difference = decimal(quantityDifference);
  if (difference.isMoreThan('0')) return 'surplus';
  return decimal('0').isMoreThan(difference) ? 'shortage' : 'agrees';
}

function withoutSign(number: ExactNumber): ExactNumber {
  return decimal(number).absolute().toString() as ExactNumber;
}

/** Undefined if there is something that would be shown as nothing. */
function showMoney(amount: ExactNumber): string | undefined {
  const exact = decimal(amount);
  if (!exact.isMoreThan('0')) return formatMoney('0');
  return exact.roundedTo(KOPECK_DECIMAL_PLACES).isMoreThan('0') ? formatCalculatedMoney(amount) : undefined;
}

export interface DescribedDifference {
  readonly kind: DifferenceKind;
  readonly text: string;
}

/** «Недостача 0,8 кг на 282,48 ₽», «Излишек …», «Сходится» */
export function describeDifference(difference: Pick<Difference, 'quantityDifference' | 'costDifference'>, unit: Unit): DescribedDifference {
  const kind = kindOf(difference);
  if (kind === 'agrees') return { kind, text: texts.agrees };
  const money = showMoney(withoutSign(difference.costDifference)) ?? `сумму ${LESS_THAN_KOPECK}`;
  return { kind, text: `${NAMES[kind]} ${formatQuantity(withoutSign(difference.quantityDifference), unit)} на ${money}` };
}

/** What a person looks for comes first. Within a kind the order stays. */
export function inOrderOfResult<Line extends Pick<Difference, 'quantityDifference'>>(lines: readonly Line[]): Line[] {
  return lines.toSorted((one, other) => ORDER.indexOf(kindOf(one)) - ORDER.indexOf(kindOf(other)));
}

/** What the count had found when it was recorded. Undefined if a person sees the same now. */
export function findFirstDifference(line: CountLine): string | undefined {
  const [now, first] = [describeDifference(line, line.unit).text, describeDifference(line.atRecording, line.unit).text];
  return now === first ? undefined : `${texts.atFirst} ${first.charAt(0).toLowerCase()}${first.slice(1)}`;
}

/** What to do if more has gone than there was by the books. Undefined if that is not so. */
export function explainBelowZero({ bookQuantity, kind }: Pick<CountLine, 'bookQuantity' | 'kind'>): string | undefined {
  if (!isBelowZero(bookQuantity)) return undefined;
  // Nobody can receive what the kitchen makes.
  return kind === 'preparation' ? texts.preparationBelowZero : texts.goodsBelowZero;
}

/** The money of everything that is missing or too much. */
export function describeSum(lines: readonly CountLine[], kind: DifferenceKind, amount: ExactNumber): string {
  if (!lines.some((line) => kindOf(line) === kind)) return texts.none;
  return showMoney(amount) ?? LESS_THAN_KOPECK;
}
