import { expect, test } from 'vitest';

import { firstMomentToAskAbout } from './till-period.ts';

const NOW = Date.parse('2026-12-24T12:00:00.000Z');
const YESTERDAY = '2026-12-23T12:00:00.000Z';

test('after an upgrade everything since the oldest shift is asked about', () => {
  expect(firstMomentToAskAbout(YESTERDAY, NOW, '2026-10-01T08:00:00.000Z')).toBe('2026-10-01T08:00:00.000Z');
});

test('but never less than the usual week', () => {
  expect(firstMomentToAskAbout(YESTERDAY, NOW, '2026-12-22T08:00:00.000Z')).toBe('2026-12-16T12:00:00.000Z');
});
