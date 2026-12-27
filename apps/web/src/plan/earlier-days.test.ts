import { expect, test } from 'vitest';

import { describeEarlierDays } from './earlier-days.ts';
import { planTexts } from './texts.ts';

test('a first plan counts for the days before it too, also when it is corrected on the same day', () => {
  expect(describeEarlierDays({ target: null, hasEarlierTarget: false })).toBe(planTexts.daysBeforeFirst);
  expect(describeEarlierDays({ target: '31', hasEarlierTarget: false })).toBe(planTexts.daysBeforeFirst);
});

test('with a plan of an earlier day the days before keep theirs', () => {
  expect(describeEarlierDays({ target: '31', hasEarlierTarget: true })).toBe(planTexts.daysBefore);
});

test('an earlier server does not tell it, then only the very first plan is known to be the first', () => {
  expect([describeEarlierDays({ target: null }), describeEarlierDays({ target: '31' })]).toEqual([planTexts.daysBeforeFirst, planTexts.daysBefore]);
});
