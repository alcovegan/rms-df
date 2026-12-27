import { expect, test } from 'vitest';

import { targetsOf } from './venues.ts';

const target = (venueId: string, percent: string, validFrom: string, recordingOrder: number) => ({ venueId, percent, validFrom, recordingOrder });
const TARGETS = targetsOf([target('a', '31', '2026-12-25', 1), target('a', '13.0', '2026-12-25', 2), target('b', '20', '2026-12-01', 3), target('b', '25', '2026-12-25', 4)]);

test('a target begins earlier only if it does so before the day, not on it', () => {
  expect(['a', 'b', 'nobody'].map((venue) => TARGETS.beginsBefore(venue, '2026-12-25'))).toEqual([false, true, false]);
});

test('each venue has its own target on a day', () => {
  expect([TARGETS.on('a', '2026-12-01'), TARGETS.on('b', '2026-12-24'), TARGETS.on('b', '2026-12-25'), TARGETS.on('nobody', '2026-12-25')].map((percent) => percent?.toString())).toEqual(['13', '20', '25', undefined]);
});
