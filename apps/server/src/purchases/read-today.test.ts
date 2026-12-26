import { expect, test } from 'vitest';

import { createVenueDay } from '../calendar-day.ts';
import { readToday } from './read-today.ts';

/** A database that only knows what time it is. */
function databaseAt(databaseTime: string): Parameters<typeof readToday>[0] {
  return { execute: async () => ({ rows: [{ databaseTime }] }) } as unknown as Parameters<typeof readToday>[0];
}

test.each([
  ['Pacific/Kiritimati', '2026-12-25T10:30:00.000Z', '2026-12-26'],
  ['Pacific/Pago_Pago', '2026-12-25T10:30:00.000Z', '2026-12-24'],
  ['Europe/Moscow', '2026-12-25T20:59:59.999Z', '2026-12-25'],
  ['Europe/Moscow', '2026-12-25T21:00:00.000Z', '2026-12-26'],
])('today is the day where the venue stands, by the clock of the database: %s at %s', async (timeZone, moment, day) => {
  expect(await readToday(databaseAt(moment), createVenueDay(timeZone))).toBe(day);
});
