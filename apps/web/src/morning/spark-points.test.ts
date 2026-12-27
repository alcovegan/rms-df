import { expect, test } from 'vitest';

import { toSparkPoints } from './spark-points.ts';
import { chartDay } from './test-support/mornings.ts';

const complete = chartDay({ foodCost: '13' });
const incomplete = chartDay({ foodCost: '6.9', revenueWithoutCost: '2000' });
const empty = chartDay({ revenue: null, foodCost: null, revenueWithoutCost: null });

test('an incomplete day is a gap: its low food cost would look like a success', () => {
  const { points, last } = toSparkPoints([complete, incomplete, complete]);
  expect([points.map(({ value }) => value), last]).toEqual([[13, undefined, 13], { index: 2, value: 13, isIncomplete: false }]);
});

test('if it is the last one it is still shown, but as an incomplete one and without a line to it', () => {
  const { points, last } = toSparkPoints([complete, complete, incomplete, empty]);
  expect([points.map(({ value }) => value), last]).toEqual([[13, 13, undefined, undefined], { index: 2, value: 6.9, isIncomplete: true }]);
});

test('without any food cost there is nothing to draw', () => {
  expect(toSparkPoints([empty]).last).toBeUndefined();
});
