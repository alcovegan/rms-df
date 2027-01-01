import { describe, expect, test } from 'vitest';

import type { Morning } from './ask-morning.ts';
import { describeOverspend } from './describe-overspend.ts';
import { chooseDivision, countVenues, divisionsOf, findPart, morningOfPart, partsOf } from './parts.ts';
import { chartDay, NO_SHIFT, S5, venue } from './test-support/mornings.ts';

type City = NonNullable<Morning['cities']>[number];
type Brands = NonNullable<Morning['brands']>[number];

const city = (name: string, ...venueIds: string[]): City => ({ ...S5, target: '13', id: `id of ${name}`, name, venueIds, days: [chartDay({ overspend: '1' })] });
const brands = (names: readonly string[], ...venueIds: string[]): Brands => ({
  ...S5,
  target: '13',
  id: names.length === 0 ? 'none' : names.map((name) => `id of ${name}`).join('+'),
  brands: names.map((name) => ({ id: `id of ${name}`, name })),
  venueIds,
  days: [],
});

const MORNING: Morning = {
  day: '2026-12-31',
  comparedDay: '2026-12-24',
  exchange: { state: 'ok', lastSuccessAt: null, nextAttemptAt: null },
  group: { ...S5, target: '13', overspend: '5000' },
  venues: [venue('Вокзал'), venue('Заречная'), venue('Лесная'), venue('Озёрная')],
  cities: [city('Лесногорье', 'Лесная', 'Вокзал'), city('Верхний Яр', 'Заречная'), city('Новоозёрск', 'Озёрная')],
  brands: [brands(['Пироги и точка', 'Самовар'], 'Вокзал'), brands(['Самовар'], 'Заречная', 'Лесная'), brands([], 'Озёрная')],
  unassigned: { shiftCount: 0, revenue: '0' },
  days: [chartDay()],
};

test('a set of brands is called by all of its brands, and without any by what it lacks', () => {
  expect(partsOf(MORNING, 'brand')?.map(({ name }) => name)).toEqual(['Пироги и точка + Самовар', 'Самовар', 'Без бренда']);
  expect(partsOf(MORNING, 'city')?.map(({ name, grouping }) => [name, grouping])).toEqual([['Лесногорье', 'city'], ['Верхний Яр', 'city'], ['Новоозёрск', 'city']]);
});

describe('a division helps', () => {
  const groupingsOf = (cities: City[], sets: Brands[]) => divisionsOf({ cities, brands: sets }).map(({ grouping }) => grouping);

  test('if there are several parts and one of them has several venues', () => {
    expect(groupingsOf(MORNING.cities ?? [], MORNING.brands ?? [])).toEqual(['city', 'brand']);
    expect(groupingsOf([city('А', '1', '2'), city('Б', '3')], [brands(['А'], '1'), brands(['Б'], '2'), brands(['В'], '3')])).toEqual(['city']);
  });

  test('not in one city, and not if every venue is alone in its part: group M looks as before', () => {
    expect(groupingsOf([city('Приозёрск', '1', '2', '3')], [brands(['Пицца'], '1'), brands(['Суши'], '2'), brands(['Кофе'], '3')])).toEqual([]);
    expect(groupingsOf([city('Приозёрск', '1')], [brands(['Пицца'], '1')])).toEqual([]);
  });

  test('not if the server is an earlier one', () => {
    expect(divisionsOf({})).toEqual([]);
    expect(findPart({}, { grouping: 'city', id: 'id of Бор' })).toBeUndefined();
  });
});

test('the wanted division is shown if it helps, otherwise the one that does', () => {
  const both = divisionsOf(MORNING);
  expect([chooseDivision(both, 'city'), chooseDivision(both, 'brand')].map((division) => division?.grouping)).toEqual(['city', 'brand']);
  expect(chooseDivision(both.slice(0, 1), 'brand')?.grouping).toBe('city');
  expect(chooseDivision([], 'brand')).toBeUndefined();
});

describe('the morning of a part', () => {
  const part = findPart(MORNING, { grouping: 'city', id: 'id of Лесногорье' });
  if (!part) throw new Error('The morning has this city');

  test('has the figures, the days and the venues of the part, in the order of the answer, and the days of all', () => {
    const own = morningOfPart(MORNING, part);
    expect(own).toMatchObject({ day: '2026-12-31', comparedDay: '2026-12-24', exchange: MORNING.exchange, group: { overspend: S5.overspend, target: '13' }, days: [{ overspend: '1' }], part: { name: 'Лесногорье' } });
    expect(own.venues.map(({ name }) => name)).toEqual(['Вокзал', 'Лесная']);
  });

  test('sales without a venue may be those that it does not see, so it does not say that nobody has worked', () => {
    const resting = { ...part, group: { ...NO_SHIFT, target: null } };
    const lost: Morning = { ...MORNING, venues: [venue('Вокзал', NO_SHIFT), venue('Лесная', NO_SHIFT, { hasTill: false })], unassigned: { shiftCount: 1, revenue: '900' } };
    expect(describeOverspend(morningOfPart(lost, resting))).toEqual({ kind: 'maybe_unassigned' });
    expect(describeOverspend(morningOfPart({ ...lost, unassigned: MORNING.unassigned }, resting))).toEqual({ kind: 'no_shift' });
    expect(describeOverspend(morningOfPart(lost, part)).kind).toBe('compared');
  });
});

test.each([[1, '1 заведение'], [4, '4 заведения'], [5, '5 заведений'], [11, '11 заведений'], [21, '21 заведение']])('%d: %s', (count, words) => {
  expect(countVenues(count).replace('\u00A0', ' ')).toBe(words);
});
