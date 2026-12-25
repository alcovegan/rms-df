import { expect, test } from 'vitest';

import { createVenueDay } from './calendar-day.ts';

test.each([
  ['Europe/Moscow', '2026-03-09T20:59:59.999Z', '2026-03-09'],
  ['Europe/Moscow', '2026-03-09T21:00:00.000Z', '2026-03-10'],
  ['Pacific/Kiritimati', '2026-03-09T10:00:00.000Z', '2026-03-10'],
  ['America/New_York', '2026-03-10T03:59:59.999Z', '2026-03-09'],
])('in %s the moment %s belongs to %s', (timeZone, moment, day) => {
  expect(createVenueDay(timeZone)(new Date(moment))).toBe(day);
});
