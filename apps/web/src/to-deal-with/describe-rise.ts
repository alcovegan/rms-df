import { decimal, sumOf } from '@rms/domain';

import { formatCalendarDay, formatMoney, localDayOf } from '../lib/format.ts';
import { formatChange } from '../lib/signed-format.ts';
import type { ReviewedWarehouse } from '../reviews/reviewed-things.ts';
import { describeWorth, isLessThanKopeck } from '../reviews/worth.ts';
import { toExactNumber } from '../stock/entered-document.ts';
import { unitNames } from '../stock/units.ts';
import type { PriceRise } from './ask-to-deal-with.ts';
import { riseTexts as texts } from './texts.ts';

/** «Было 340 ₽, стало 386 ₽ за кг» */
export function describePrices({ earlierPrice, price, unit }: Pick<PriceRise, 'earlierPrice' | 'price' | 'unit'>): string {
  return `${texts.was} ${formatMoney(earlierPrice)}, ${texts.now} ${formatMoney(price)} ${texts.per}\u00A0${unitNames[unit]}`;
}

/** «Было 340 ₽, стало 386 ₽ за кг, +13,5 %» */
export function describeGrowth(rise: Pick<PriceRise, 'earlierPrice' | 'price' | 'unit' | 'percent'>): string {
  return `${describePrices(rise)}, ${formatChange(rise.percent)}`;
}

/** «дороже на» and «1 748,00 ₽», or «дороже» and «меньше чем на копейку»: the page shows the sum in another way than the words before it. */
export function describeExtraCost(extraCost: PriceRise['extraCost']): { readonly words: string; readonly amount: string } {
  const amount = isLessThanKopeck(extraCost) ? undefined : describeWorth(extraCost);
  return amount === undefined ? { words: texts.dearer, amount: texts.byLessThanKopeck } : { words: texts.dearerBy, amount };
}

const plurals = new Intl.PluralRules('ru-RU');
const receiptWords: Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> = { one: 'поставка', few: 'поставки', many: 'поставок' };

/** «Поставка 24 декабря», «3 поставки с 10 декабря», by the clock of the reader. */
export function describeReceipts({ receipts, since }: Pick<PriceRise, 'receipts' | 'since'>, now: Date): string {
  const day = formatCalendarDay(localDayOf(since), localDayOf(now.toISOString()));
  return receipts === 1 ? `${texts.receiptOn} ${day}` : `${receipts}\u00A0${receiptWords[plurals.select(receipts)] ?? ''} ${texts.since}\u00A0${day}`;
}

/** An item has one open rise at most in a warehouse. The key stays the same while its price changes. */
export function keyOfRise({ warehouseId, stockItemId }: Pick<PriceRise, 'warehouseId' | 'stockItemId'>): string {
  return `${warehouseId}/${stockItemId}`;
}

/** The largest money first, the warehouses and what is in them. */
export function groupByWarehouse(rises: readonly PriceRise[]): ReviewedWarehouse<PriceRise>[] {
  return [...Map.groupBy(rises, ({ warehouseId }) => warehouseId)]
    .map(([warehouseId, items]) => ({ warehouseId, items, sum: sumOf(items.map(({ extraCost }) => decimal(extraCost))) }))
    .toSorted((one, other) => Number(other.sum.isMoreThan(one.sum)) - Number(one.sum.isMoreThan(other.sum)))
    .map(({ warehouseId, items, sum }) => ({ warehouseId, warehouseName: items[0]?.warehouseName ?? '', venueId: items[0]?.venueId, venueName: items[0]?.venueName ?? null, cityName: items[0]?.cityName, worth: describeWorth(toExactNumber(sum)), items }));
}
