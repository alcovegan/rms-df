import { decimal } from '@rms/domain';
import { expect, test } from 'vitest';

import { type CountContent, isSameCount } from './count-content.ts';

const COUNT: CountContent = {
  warehouseId: 'pizza',
  authorId: 'anna',
  happenedAt: new Date('2026-12-26T09:00:00.000Z'),
  lines: [
    { stockItemId: 'chicken', quantity: decimal('3.2') },
    { stockItemId: 'cream', quantity: decimal('0') },
  ],
};

test('a count sent again is the same one, also if its numbers are written in another way', () => {
  expect(isSameCount(COUNT, { ...COUNT, lines: [{ stockItemId: 'chicken', quantity: decimal('3.200') }, { stockItemId: 'cream', quantity: decimal('0.0') }] })).toBe(true);
});

test.each<[string, Partial<CountContent>]>([
  ['warehouse', { warehouseId: 'sushi' }],
  ['person', { authorId: 'petr' }],
  ['moment', { happenedAt: new Date('2026-12-26T09:00:00.001Z') }],
  ['quantity', { lines: [COUNT.lines[0]!, { stockItemId: 'cream', quantity: decimal('0.001') }] }],
  ['order of the lines', { lines: COUNT.lines.toReversed() }],
  ['number of lines', { lines: COUNT.lines.slice(0, 1) }],
  ['number of lines the other way round', { lines: [...COUNT.lines, { stockItemId: 'egg', quantity: decimal('1') }] }],
])('another %s is another count', (_what, change) => {
  expect(isSameCount(COUNT, { ...COUNT, ...change })).toBe(false);
});
