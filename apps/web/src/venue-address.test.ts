import { expect, test } from 'vitest';

import { MORNING_ADDRESS, planAddress, venueDayAddress, venueInAddress } from './addresses.ts';

const VENUE = '019b7000-0000-7000-8000-000000000301';

test('the bare address of RMS is the morning screen', () => {
  expect(MORNING_ADDRESS).toBe('/');
});

test('an address of a venue names it together with a day or with its plan', () => {
  expect(venueInAddress(venueDayAddress(VENUE, '2026-12-25'))).toEqual({ venueId: VENUE, day: '2026-12-25', isPlan: false });
  expect(venueInAddress(planAddress(VENUE))).toMatchObject({ venueId: VENUE, isPlan: true });
});

test('other addresses name no venue, and one without a day has none', () => {
  expect([venueInAddress('/'), venueInAddress('/venues'), venueInAddress(`/venues/${VENUE}/2026-12-25/more`)]).toEqual([undefined, undefined, undefined]);
  expect(venueInAddress(`/venues/${VENUE}`)).toMatchObject({ venueId: VENUE, day: '' });
});
