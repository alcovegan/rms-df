import { expect, test } from 'vitest';

import { centreOf, columnPath, createScale, dayAt, endOf, findStretches, placeName } from './chart-geometry.ts';

const PLOT = { width: 280, top: 10, height: 100 };

test('every day has its part of the width, and a pointer beside the chart means the nearest one', () => {
  expect([centreOf(0, 28, 280), centreOf(27, 28, 280)]).toEqual([5, 275]);
  expect([dayAt(5, 28, 280), dayAt(10, 28, 280), dayAt(279.9, 28, 280), dayAt(-4, 28, 280), dayAt(290, 28, 280)]).toEqual([0, 1, 27, 0, 27]);
});

test('columns stand on their zero, also those below it', () => {
  const scale = createScale([30, -10], true, PLOT);
  expect([scale(30), scale(0), scale(-10)]).toEqual([10, 85, 110]);
  expect(createScale([5, 10], true, PLOT)(0)).toBe(110);
});

test('the smallest value can still be seen, on its own side', () => {
  const scale = createScale([1000, -1000], true, PLOT);
  expect([endOf(1, 60, scale), endOf(-1, 60, scale), endOf(0, 60, scale), endOf(500, 60, scale)]).toEqual([58, 62, 58, 35]);
});

test('a line keeps away from the edges, and one value alone stands in the middle', () => {
  const scale = createScale([10, 20], false, PLOT);
  expect(scale(20)).toBeGreaterThan(10);
  expect(scale(10)).toBeLessThan(110);
  expect(createScale([13], false, PLOT)(13)).toBe(60);
});

test('a day without a value breaks the line', () => {
  const values = [1, 2, undefined, 3, undefined, undefined, 4, 5];
  expect(findStretches(values.map((value) => ({ value }))).map(({ days }) => days)).toEqual([[0, 1], [3], [6, 7]]);
  expect(findStretches([{ value: undefined }])).toEqual([]);
});

test('a column ends round at its value and flat at its foot, in both directions', () => {
  expect(columnPath(10, 8, 100, 50)).toBe('M6,100V54Q6,50 10,50H10Q14,50 14,54V100Z');
  expect(columnPath(10, 8, 100, 101)).toBe('M6,100V100Q6,101 7,101H13Q14,101 14,100V100Z');
});

test('a name stands where its line begins: before it if there is room, otherwise below its beginning', () => {
  const place = (lineStart: number) => placeName(lineStart, 50, 30);
  expect(place(260)).toEqual({ x: 254, y: 54, anchor: 'end' });
  expect(place(36)).toEqual({ x: 30, y: 54, anchor: 'end' });
  expect(place(35)).toEqual({ x: 35, y: 66, anchor: 'start' });
  expect(place(0)).toEqual({ x: 0, y: 66, anchor: 'start' });
});
