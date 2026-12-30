import type { BelowZero, PriceRise, UnknownDishes } from '../ask-to-deal-with.ts';

/** 38 kg of chicken have come for 46 ₽ more each. */
export function riseOf(changes: Partial<PriceRise> = {}): PriceRise {
  return {
    warehouseId: 'warehouse',
    warehouseName: 'Склад пиццы на Речной',
    venueName: 'Пицца на Речной',
    stockItemId: 'chicken',
    name: 'Куриное филе',
    unit: 'kg',
    earlierPrice: '340',
    price: '386',
    percent: '13.5',
    extraCost: '1748',
    since: '2026-12-24T11:05:00.000Z',
    receipts: 1,
    lastReceiptId: 'receipt',
    supplierName: null,
    ...changes,
  };
}

export function belowZeroOf(changes: Partial<BelowZero> = {}): BelowZero {
  return { warehouseId: 'sushi', warehouseName: 'Склад суши', venueName: null, stockItemId: 'milk', name: 'Молоко', unit: 'l', kind: 'goods', quantity: '-3.4', ...changes };
}

/** 14 portions of one dish. */
export function unknownOf(changes: Partial<UnknownDishes> = {}): UnknownDishes {
  return { pointOfSaleName: 'Касса на Пушкина', venueId: 'venue', venueName: 'Лукошко на Пушкина', dishes: [{ dishCode: '00031', dishName: 'Том-ям новогодний', quantity: '14' }], sum: '6860', lastDay: '2026-12-25', ...changes };
}
