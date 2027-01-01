import { decimal, sumOf } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import { lookAtVenue } from './day-figures.ts';
import { describeBrands, describeCities, describeTogether, idOfBrands, type SeenVenue, type ShownDays } from './parts.ts';

type Shift = Parameters<typeof lookAtVenue>[0][number];

const DAYS: ShownDays = { day: '2026-12-31', comparedDay: '2026-12-24', days: ['2026-12-24', '2026-12-30', '2026-12-31'] };
const [SAMOVAR, PIES, COFFEE] = ['b1', 'a2', 'c3'].map((id, index) => ({ id, name: ['Самовар', 'Пироги и точка', 'Кофе у окна'][index] ?? '' })) as [Brand, Brand, Brand];
type Brand = SeenVenue['venue']['brands'][number];

const shift = (total: string, cost: string | null, state: 'calculated' | 'calculating' = 'calculated'): Shift => ({
  closedAt: '2026-12-31T20:30:00.000Z',
  receiptCount: 10,
  total,
  costing: { state, cost, foodCost: null, revenueWithoutCost: cost === null ? total : '0' },
});

interface Given {
  readonly brands?: readonly Brand[];
  readonly target?: string | undefined;
  readonly before?: readonly Shift[];
}

/** One venue with the shifts of yesterday. */
function venue(id: string, city: string, shifts: readonly Shift[], { brands = [SAMOVAR], target, before = [] }: Given = { target: '30' }): SeenVenue {
  const look = (own: readonly Shift[]) => lookAtVenue(own, target === undefined ? undefined : decimal(target));
  return { venue: { id, cityId: `id of ${city}`, city, brands }, ofDays: new Map([['2026-12-24', look(before)], ['2026-12-30', look([])], ['2026-12-31', look(shifts)]]) };
}

/** The example of the ticket: 4 500 + 800 − 300 = 5 000. */
const NETWORK = [
  venue('station', 'Лесногорье', [shift('10000', '6000.25')]),
  venue('embankment', 'Лесногорье', [shift('20000', '7499.75')], { brands: [PIES, SAMOVAR], target: '30' }),
  venue('river', 'Верхний Яр', [shift('1000', '1100')]),
  venue('forest', 'Лесногорье', [shift('5000', '1500')], { brands: [COFFEE], target: '30', before: [shift('4000', '1')] }),
  venue('market', 'Лесногорье', [shift('1000', '300')], { brands: [PIES], target: '30' }),
  venue('lake', 'Новоозёрск', [shift('2000', '300')], { brands: [COFFEE], target: '30' }),
];

const sum = (numbers: readonly (string | null)[]): string => sumOf(numbers.flatMap((number) => (number === null ? [] : decimal(number)))).toString();

describe('the cities of the example', () => {
  test('the largest overspend first, each with its own venues and figures', () => {
    expect(describeCities(NETWORK, DAYS)).toMatchObject([
      { id: 'id of Лесногорье', name: 'Лесногорье', venueIds: ['station', 'embankment', 'forest', 'market'], overspend: '4500', revenue: '36000', shiftCount: 4, target: '30', comparedRevenue: '4000' },
      { name: 'Верхний Яр', venueIds: ['river'], overspend: '800' },
      { name: 'Новоозёрск', venueIds: ['lake'], overspend: '-300' },
    ]);
  });

  test('a part says what is called for and nothing else', () => {
    const own = ['id', 'venueIds', 'target', 'days', 'state', 'shiftCount', 'openShiftCount', 'receiptCount', 'revenue', 'comparedRevenue', 'cost', 'foodCost', 'revenueWithoutCost', 'overspend', 'deviation'];
    for (const city of describeCities(NETWORK, DAYS)) expect(new Set(Object.keys(city))).toEqual(new Set([...own, 'name']));
    for (const set of describeBrands(NETWORK, DAYS)) expect(new Set(Object.keys(set))).toEqual(new Set([...own, 'brands']));
  });
});

test.each([describeCities, describeBrands])('%o: all parts together are the group, on every day', (describeParts) => {
  const [group, parts] = [describeTogether(NETWORK, DAYS), describeParts(NETWORK, DAYS)];
  for (const name of ['revenue', 'comparedRevenue', 'cost', 'revenueWithoutCost', 'overspend'] as const) expect([name, sum(parts.map((part) => part[name]))]).toEqual([name, group[name]]);
  for (const name of ['shiftCount', 'openShiftCount', 'receiptCount'] as const) expect([name, parts.reduce((count, part) => count + part[name], 0)]).toEqual([name, group[name]]);
  for (const [index, day] of group.days.entries()) {
    for (const name of ['revenue', 'overspend'] as const) expect([day.day, name, sum(parts.map(({ days }) => days[index]?.[name] ?? null))]).toEqual([day.day, name, day[name] ?? '0']);
  }
  expect(parts.flatMap(({ venueIds }) => venueIds).toSorted()).toEqual(NETWORK.map(({ venue: { id } }) => id).toSorted());
});

describe('sets of brands', () => {
  test('a venue with two brands is a part of its own and not in the parts of either brand', () => {
    expect(describeBrands(NETWORK, DAYS).map(({ id, brands, venueIds }) => [id, brands.map(({ name }) => name).join(' + '), venueIds])).toEqual([
      ['b1', 'Самовар', ['station', 'river']],
      ['a2+b1', 'Пироги и точка + Самовар', ['embankment']],
      ['a2', 'Пироги и точка', ['market']],
      ['c3', 'Кофе у окна', ['forest', 'lake']],
    ]);
  });

  test('the id does not depend on the order or on the case', () => {
    expect([idOfBrands([SAMOVAR, PIES]), idOfBrands([PIES, { id: 'B1' }]), idOfBrands([])]).toEqual(['a2+b1', 'a2+b1', 'none']);
  });

  test('venues without a brand are one part, behind the others without an overspend', () => {
    const parts = describeBrands([venue('one', 'А', [], { brands: [] }), venue('two', 'Б', [], { brands: [] }), venue('three', 'А', [])], DAYS);
    expect(parts.map(({ id, brands, venueIds }) => [id, brands, venueIds])).toEqual([['b1', [SAMOVAR], ['three']], ['none', [], ['one', 'two']]]);
  });
});

test('those without an overspend stand at the end, by name', () => {
  const cities = [venue('1', 'Ялта', []), venue('2', 'ёлкино', []), venue('3', 'Жуковка', []), venue('4', 'Бор', [shift('1000', '200')]), venue('5', 'Ель', [shift('100', null)])];
  expect(describeCities(cities, DAYS).map(({ name }) => name)).toEqual(['Бор', 'ёлкино', 'Ель', 'Жуковка', 'Ялта']);
});

test('while one city is being calculated the others tell their figures, and the group waits', () => {
  const seen = [venue('ready', 'Бор', [shift('1000', '400')]), venue('waiting', 'Яр', [shift('1000', '400')]), venue('late', 'Яр', [shift('700', null, 'calculating')])];
  expect(describeTogether(seen, DAYS)).toMatchObject({ state: 'calculating', revenue: '2700', cost: null, overspend: null });
  expect(describeCities(seen, DAYS)).toMatchObject([
    { name: 'Бор', state: 'calculated', cost: '400', overspend: '100' },
    { name: 'Яр', state: 'calculating', revenue: '1700', cost: null, overspend: null, days: [{}, {}, { state: 'calculating', overspend: null }] },
  ]);
});

test('a target only if every venue with a revenue has one, and no shift is no revenue of 0', () => {
  const [incomplete, resting] = describeCities([venue('a', 'Бор', [shift('1000', '400')]), venue('b', 'Бор', [shift('1000', '400')], {}), venue('c', 'Яр', [], {})], DAYS);
  expect(incomplete).toMatchObject({ target: null, overspend: '100', deviation: null });
  expect(resting).toMatchObject({ shiftCount: 0, revenue: null, cost: null, overspend: null, target: null });
});
