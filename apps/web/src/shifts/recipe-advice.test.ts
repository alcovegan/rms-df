import { expect, test } from 'vitest';

import { describeProblem } from './cost-reason.ts';

test('a recipe alone is no promise of a cost: the products had to be on the stock before the sale', () => {
  expect(describeProblem('no_recipe').advice).toMatch(/если продукты уже были на складе/);
});
