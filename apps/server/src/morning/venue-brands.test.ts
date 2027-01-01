import { expect, test } from 'vitest';

import { brandsOfVenue } from './venues.ts';

const [YESTERDAY, TODAY] = ['2026-12-31', '2027-01-01'];
const link = (name: string, startsOn: string, endsOn: string | null = null) => ({ id: `id of ${name}`, name, startsOn, endsOn });
const namesOf = (links: Parameters<typeof brandsOfVenue>[0]) => brandsOfVenue(links, YESTERDAY, TODAY).map(({ name }) => name);

test('those that have worked on the day of the morning, in their order', () => {
  expect(brandsOfVenue([link('Кофе', '2026-01-01'), link('Самовар', YESTERDAY)], YESTERDAY, TODAY)).toEqual([{ id: 'id of Кофе', name: 'Кофе' }, { id: 'id of Самовар', name: 'Самовар' }]);
});

test('a brand that ends today has still worked yesterday, and one that begins today has not', () => {
  expect(namesOf([link('Прежний', '2026-01-01', TODAY), link('Новый', TODAY)])).toEqual(['Прежний']);
});

test('a venue added today has the brands of today at once', () => {
  expect(namesOf([link('Новый', TODAY)])).toEqual(['Новый']);
});

test('what has ended or only begins tomorrow does not count', () => {
  expect(namesOf([link('Бывший', '2026-01-01', YESTERDAY), link('Будущий', '2027-01-02')])).toEqual([]);
});
