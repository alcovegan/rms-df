import { expect, test, vi } from 'vitest';

import { pauseAfter } from '../lib/use-question.ts';
import type { PreparationsReport, Recipe } from '../recipes/ask-preparations.ts';
import { type CookingFormOptions, createCookingForm } from './cooking-form.ts';
import { isOutdated } from './outdated-recipe.ts';

function reportWith(...ids: string[]): PreparationsReport {
  const recipes = ids.map((id): Recipe => ({ id, validFrom: '2026-01-01', output: '1', userName: 'Ольга Соколова', ingredients: [] }));
  return { today: '2026-12-25', preparations: [{ id: 'sauce', name: 'Соус', unit: 'kg', recipes }] };
}

function openForm(...refusals: ('recipe_changed' | 'no_recipe' | 'not_enough')[]) {
  const send = vi.fn<CookingFormOptions['send']>();
  for (const refusal of refusals) send.mockResolvedValueOnce({ state: 'refused', refusal });
  const form = createCookingForm({
    owner: 'anna',
    storage: undefined,
    storageKey: 'cooking',
    send,
    askClock: async () => ({ state: 'answered', data: { now: '2026-12-25T09:00:00.000Z' } }),
    createId: () => 'id',
  });
  form.choose({ warehouseId: 'pizza', preparationId: 'sauce', quantity: '1' });
  return form;
}

test.each(['recipe_changed', 'no_recipe'] as const)('after %s the recipe that was sent is outdated until another answer comes', async (refusal) => {
  const form = openForm(refusal);
  expect(isOutdated(reportWith('old'), form.getRefusedRecipe())).toBe(false);

  await form.send({ recipeId: 'old' });
  form.choose({ quantity: '2' });

  const refused = form.getRefusedRecipe();
  expect(isOutdated(reportWith('old'), refused), 'also after the notice is gone').toBe(true);
  expect(isOutdated(reportWith('new', 'old'), refused)).toBe(false);
  expect(isOutdated(reportWith(), refused), 'there is none any more').toBe(false);
});

test('another refusal says nothing about the recipe', async () => {
  const form = openForm('not_enough');
  await form.send({ recipeId: 'old' });

  expect(form.getRefusedRecipe()).toBeUndefined();
});

test('the same recipe refused twice is asked about twice', async () => {
  const form = openForm('recipe_changed', 'recipe_changed');
  await form.send({ recipeId: 'old' });
  const first = form.getRefusedRecipe();
  await form.send({ recipeId: 'old' });

  expect(form.getRefusedRecipe()).toEqual(first);
  expect(form.getRefusedRecipe()).not.toBe(first);
});

test('the pause may depend on what has come, but not after a failure', () => {
  const pause = (data: string) => (data === 'old' ? 3_000 : 30_000);

  expect(pauseAfter({ state: 'answered', data: 'old' }, pause)).toBe(3_000);
  expect(pauseAfter({ state: 'answered', data: 'new' }, pause)).toBe(30_000);
  expect(pauseAfter({ state: 'server-down' }, pause)).toBe(3_000);
});
