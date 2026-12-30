import { decimal, type RecordedCount } from '@rms/domain';
import { expect, test } from 'vitest';

import { findCountsAfter } from './counted-after.ts';

const CAME = new Date('2026-12-27T05:30:00.000Z');

function count(stockItemId: string, happenedAt: string): RecordedCount {
  return { kind: 'stock_count', stockItemId, happenedAt: new Date(happenedAt), recordingOrder: 1, lineNumber: 1, quantity: decimal('13.5') };
}

test('the last count after the goods came, in whatever order the counts are given', () => {
  const counts = [count('chicken', '2026-12-27T15:00:00.000Z'), count('chicken', '2026-12-27T11:00:00.000Z')];

  expect(findCountsAfter(['chicken'], counts, CAME)).toEqual({ chicken: '2026-12-27T15:00:00.000Z' });
});

test('a count from before says nothing, and neither does one of the same moment: it was recorded earlier', () => {
  const counts = [count('chicken', '2026-12-27T05:29:59.999Z'), count('egg', '2026-12-27T05:30:00.000Z')];

  expect(findCountsAfter(['chicken', 'egg'], counts, CAME)).toEqual({ chicken: null, egg: null });
});

test('every item for itself, and only the items of the receipt', () => {
  const counts = [count('egg', '2026-12-27T11:00:00.000Z'), count('oil', '2026-12-27T12:00:00.000Z')];

  expect(findCountsAfter(['chicken', 'egg'], counts, CAME)).toEqual({ chicken: null, egg: '2026-12-27T11:00:00.000Z' });
});
