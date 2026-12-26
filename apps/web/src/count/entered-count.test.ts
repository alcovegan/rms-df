import { expect, test } from 'vitest';

import type { SheetItem } from './ask-count.ts';
import { type EnteredCount, findCounted, findQuantityMistake, firstPart, hasMistakes, withQuantity } from './entered-count.ts';
import { resultTexts } from './texts.ts';

const SHEET: readonly SheetItem[] = ['масло', 'мука', 'соль', 'яйцо'].map((name) => ({ stockItemId: name, name, unit: 'kg' }));
const EMPTY: EnteredCount = { userId: 'anna', warehouseId: 'pizza', quantities: {}, parts: {} };
const typed = (quantities: Readonly<Record<string, string>>) => Object.entries(quantities).reduce((entered, [item, text]) => withQuantity(entered, item, text), EMPTY);

test('an empty field was not counted, and 0 was', () => {
  const entered = typed({ соль: '0', мука: ' ', масло: '3,2', яйцо: '5' });

  expect(findCounted(withQuantity(entered, 'яйцо', ''), SHEET).map(({ name }) => name)).toEqual(['масло', 'соль']);
});

test('what is not on the sheet does not count: nobody could see it', () => {
  expect(findCounted(typed({ сахар: '1', соль: '1' }), SHEET).map(({ name }) => name)).toEqual(['соль']);
});

test.each<[string | undefined, string | undefined]>([
  [undefined, undefined],
  ['', undefined],
  ['0', undefined],
  ['3,2', undefined],
  // However strange it is, a doubt would tell what the books say.
  ['999999,999', undefined],
  ['3,2005', 'too_many_places'],
  ['1000000', 'too_large'],
  ['-1', 'negative'],
  ['3 кг', 'not_a_number'],
])('%s: %s', (text, mistake) => {
  expect(findQuantityMistake(text)).toBe(mistake);
});

test('of more than two hundred quantities only a mistake among the first ones stops them', () => {
  const sheet = Array.from({ length: 203 }, (_, index): SheetItem => ({ stockItemId: `item-${index}`, name: `Специя ${index}`, unit: 'piece' }));
  // The first field is empty, so the first two hundred quantities end with the item 200.
  const all = typed(Object.fromEntries(sheet.slice(1).map(({ stockItemId }) => [stockItemId, '9'])));
  const isStoppedBy = (stockItemId: string) => {
    const entered = withQuantity(all, stockItemId, 'много');
    return hasMistakes(entered, firstPart(findCounted(entered, sheet)));
  };

  expect(['item-1', 'item-200', 'item-201', 'item-202'].map(isStoppedBy)).toEqual([true, true, false, false]);
});

test('whoever has typed a wrong number is told how the stock becomes right', () => {
  expect(resultTexts.mistyped).toMatch(/ещё раз.*верн.*в журнале/i);
});
