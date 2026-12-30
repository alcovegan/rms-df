import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';

import { decimal, isInCircle, type RecipeLinks, recipeInForce, takeForCooking } from './index.ts';

/** `[preparation, day, ...ingredients]`, recorded in the order of the list. */
type Fact = readonly [preparation: string, day: string, ...ingredients: string[]];

function recipesOf(facts: readonly Fact[]): RecipeLinks[] {
  return facts.map(([preparationId, validFrom, ...ingredientIds], index) => ({ preparationId, validFrom, ingredientIds, recordingOrder: index + 1 }));
}

describe('the recipe in force', () => {
  const recipes = recipesOf([
    ['sauce', '2026-03-10', 'first'],
    ['sauce', '2026-03-01', 'earlier'],
    ['sauce', '2026-03-10', 'second'],
    ['sauce', '2026-03-05', 'recorded last'],
  ]);

  test.each([
    ['2026-02-28', undefined],
    ['2026-03-01', 'earlier'],
    ['2026-03-09', 'recorded last'],
    ['2026-03-10', 'second'],
    ['2099-01-01', 'second'],
  ])('on %s: %s', (day, expected) => {
    expect(recipeInForce(recipes, day)?.ingredientIds[0]).toBe(expected);
  });
});

test('a cooking takes in proportion, and what does not end is cut', () => {
  const recipe = { output: decimal('3'), ingredients: [{ stockItemId: 'oil', quantity: decimal('2') }, { stockItemId: 'egg', quantity: decimal('6') }] };

  expect(takeForCooking(recipe, decimal('1')).map(({ stockItemId, quantity }) => `${stockItemId} ${quantity.toString()}`)).toEqual([
    'oil 0.6666666666',
    'egg 2',
  ]);
});

describe('a circle', () => {
  const isRefused = (recorded: readonly Fact[], next: Fact) => {
    const all = recipesOf([...recorded, next]);
    const last = all.pop();
    if (!last) throw new Error('There is a new recipe');
    return isInCircle(all, last);
  };
  const DAY = '2026-03-10';

  test.each<[string, readonly Fact[], Fact, boolean]>([
    ['itself', [], ['one', DAY, 'one'], true],
    ['only goods', [['two', DAY, 'oil']], ['one', DAY, 'oil', 'two'], false],
    ['through one other', [['one', DAY, 'two']], ['two', DAY, 'one'], true],
    ['through two others', [['one', DAY, 'two'], ['two', DAY, 'three']], ['three', DAY, 'oil', 'one'], true],
    ['the same one by two ways', [['one', DAY, 'three'], ['two', DAY, 'three']], ['four', DAY, 'one', 'two'], false],
    ['from a later day on', [['one', '2026-03-20', 'two']], ['two', DAY, 'one'], true],
    ['replaced before the other half begins', [['one', DAY, 'two'], ['one', '2026-03-20', 'oil']], ['two', '2026-03-20', 'one'], false],
    ['on the last day of the other half', [['one', DAY, 'two'], ['one', '2026-03-20', 'oil']], ['two', '2026-03-19', 'one'], true],
    ['the new one is over before the other half begins', [['one', DAY, 'two'], ['two', DAY, 'oil']], ['two', '2026-03-01', 'one'], false],
    ['the other half was replaced on its own day', [['one', DAY, 'two'], ['one', DAY, 'oil']], ['two', DAY, 'one'], false],
    ['the new one replaces a harmless one of the same day', [['one', DAY, 'oil'], ['two', DAY, 'one']], ['one', DAY, 'two'], true],
  ])('%s: %#', (_what, recorded, next, expected) => {
    expect(isRefused(recorded, next)).toBe(expected);
  });

  const DAYS = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04'];
  const NAMES = ['one', 'two', 'three', 'four'];
  const randomRecipe = fc
    .tuple(fc.constantFrom(...NAMES), fc.constantFrom(...DAYS), fc.uniqueArray(fc.constantFrom(...NAMES), { maxLength: 2 }))
    .map(([made, day, ingredients]): Fact => [made, day, ...ingredients]);

  /** Another way: unfolds every preparation of every single day until nothing or too much is left. */
  function hasCircle(recipes: readonly RecipeLinks[]): boolean {
    return DAYS.some((day) =>
      NAMES.some((name) => {
        let inside = [name];
        for (let depth = 0; depth < NAMES.length; depth += 1) {
          inside = inside.flatMap((one) => recipes.filter((recipe) => recipe.preparationId === one && recipe.validFrom <= day)
            .toSorted((a, b) => (a.validFrom === b.validFrom ? b.recordingOrder - a.recordingOrder : a.validFrom < b.validFrom ? 1 : -1))
            .slice(0, 1)
            .flatMap(({ ingredientIds }) => ingredientIds));
        }
        return inside.length > 0;
      }),
    );
  }

  test('random recipes: exactly those are refused that would make a circle on some day', async () => {
    await fc.assert(
      fc.property(fc.array(randomRecipe, { maxLength: 12 }), (facts) => {
        const kept: RecipeLinks[] = [];
        for (const next of recipesOf(facts)) {
          const isRefusedNow = isInCircle(kept, next);
          expect(isRefusedNow).toBe(hasCircle([...kept, next]));
          if (!isRefusedNow) kept.push(next);
        }
      }),
      { numRuns: 300 },
    );
  });
});

test('of two recipes of the same day the one recorded later is in force, in whatever order the database returns them', () => {
  const [first, second] = recipesOf([['sauce', '2026-03-10', 'first'], ['sauce', '2026-03-10', 'second']]);
  if (!first || !second) throw new Error('There are two recipes');

  expect(recipeInForce([first, second], '2026-03-10')).toBe(second);
  expect(recipeInForce([second, first], '2026-03-10')).toBe(second);
});

/** Looking at every way anew would take seconds: every level doubles their number. */
const LEVELS = 24;
const ONE_LOOK_MS = 1_000;

test('a preparation that is reached by millions of ways is looked at once', { timeout: ONE_LOOK_MS }, () => {
  const DAY = '2026-03-10';
  const recorded = recipesOf(
    Array.from({ length: LEVELS }, (_, level) => level).flatMap((level): Fact[] =>
      ['left', 'right'].map((side) => [`${side} ${level}`, DAY, `left ${level + 1}`, `right ${level + 1}`]),
    ),
  );

  expect(isInCircle(recorded, { preparationId: 'dish', validFrom: DAY, recordingOrder: recorded.length + 1, ingredientIds: ['left 0', 'right 0'] })).toBe(false);
});
