import type { ExactNumber } from './exact-number.ts';

const RUSSIAN = 'ru-RU';
const NO_BREAK_SPACE = '\u00A0';

// What is rounded to nothing has no sign.
const moneyWithSign = new Intl.NumberFormat(RUSSIAN, { style: 'currency', currency: 'RUB', signDisplay: 'exceptZero' });
const onePlaceWithSign = new Intl.NumberFormat(RUSSIAN, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const shortWithSign = new Intl.NumberFormat(RUSSIAN, { maximumFractionDigits: 1, signDisplay: 'exceptZero' });

/** The one of Intl is a hyphen: too short beside digits, and a line may end after it. */
function withMinus(text: string): string {
  return text.replace('-', '−');
}

/** «+1 039,50 ₽», «−234,50 ₽» */
export function formatSignedMoney(amount: ExactNumber): string {
  return withMinus(moneyWithSign.format(amount));
}

/** «+0,8 п. п.»: the difference of two percentages. */
export function formatPoints(points: ExactNumber): string {
  return `${withMinus(onePlaceWithSign.format(points))}${NO_BREAK_SPACE}п.${NO_BREAK_SPACE}п.`;
}

/** «+25 %», «−1,5 %» */
export function formatChange(percent: ExactNumber): string {
  return `${withMinus(shortWithSign.format(percent))}${NO_BREAK_SPACE}%`;
}
