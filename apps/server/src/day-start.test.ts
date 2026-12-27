import { expect, test } from 'vitest';

import { addDays, createDayStart, createVenueDay } from './calendar-day.ts';

test.each([
  ['Europe/Moscow', '2026-03-10', '2026-03-09T21:00:00.000Z'],
  ['Pacific/Kiritimati', '2026-03-10', '2026-03-09T10:00:00.000Z'],
  // The clock there goes one hour forward on that day.
  ['America/New_York', '2026-03-09', '2026-03-09T04:00:00.000Z'],
])('in %s the day %s begins at %s', (timeZone, day, moment) => {
  const start = createDayStart(timeZone)(day);
  expect(start.toISOString()).toBe(moment);
  const dayOf = createVenueDay(timeZone);
  expect([dayOf(start), dayOf(new Date(start.getTime() - 1))]).toEqual([day, addDays(day, -1)]);
});

test('days go on over the end of a month and of a year', () => {
  expect([addDays('2026-03-01', -1), addDays('2026-12-25', 7), addDays('2028-02-28', 1)]).toEqual(['2026-02-28', '2027-01-01', '2028-02-29']);
});
