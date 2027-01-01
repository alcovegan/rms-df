import { expect, test } from 'vitest';

import type { Preparation, PreparationsReport, Recipe } from './ask-preparations.ts';
import { findOrigin } from './entered-recipe.ts';
import { createRecipeForm } from './recipe-form.ts';

function recipe(id: string, stockItemId: string): Recipe {
  return { id, validFrom: '2026-01-01', output: '2', userName: 'Ольга Соколова', ingredients: [{ stockItemId, name: stockItemId, unit: 'kg', quantity: '1' }] };
}
const SAUCE: Preparation = { id: 'sauce', name: 'Соус «Цезарь»', unit: 'kg', recipes: [recipe('of-sauce', 'oil')] };
const GARLIC_OIL: Preparation = { id: 'garlic-oil', name: 'Чесночное масло', unit: 'l', recipes: [recipe('of-garlic-oil', 'garlic')] };
const DRESSING: Preparation = { id: 'dressing', name: 'Заправка', unit: 'kg', recipes: [] };
const REPORT: PreparationsReport = { today: '2026-12-25', preparations: [DRESSING, SAUCE, GARLIC_OIL] };

/** The storage of one tab. */
function createTab() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

function openForm(storage = createTab()) {
  let lastId = 0;
  const form = createRecipeForm({ owner: 'olga', storage, storageKey: 'recipe', send: () => new Promise(() => undefined), createId: () => `id-${(lastId += 1)}` });
  const entered = () => form.getState().entered;
  return {
    form,
    storage,
    entered,
    choose: ({ id, recipes }: Preparation) => form.choosePreparation(id, recipes[0]),
    change: () => form.changeIngredient(entered().ingredients[0]?.key ?? '', { quantity: '7' }),
    origin: () => findOrigin(entered(), REPORT)?.name,
    rows: () => entered().ingredients.map(({ stockItemId, quantity }) => `${stockItemId} ${quantity}`),
  };
}

test('changed ingredients of another preparation stay, and the page knows whose they are, also after loading it again', () => {
  const { choose, change, origin, rows, storage } = openForm();
  choose(SAUCE);
  change();
  expect(origin()).toBeUndefined();

  choose(DRESSING);

  expect(rows()).toEqual(['oil 7']);
  expect(origin()).toBe(SAUCE.name);
  expect(openForm(storage).origin()).toBe(SAUCE.name);
  choose(SAUCE);
  expect(origin(), 'the first one again').toBeUndefined();
});

test('beginning with the recipe in force or anew takes the message away', () => {
  const { form, choose, change, origin, rows, entered } = openForm();
  choose(SAUCE);
  change();
  choose(GARLIC_OIL);
  expect(origin()).toBe(SAUCE.name);
  form.startWith(GARLIC_OIL.recipes[0]);
  expect([origin(), rows()]).toEqual([undefined, ['garlic 1']]);

  change();
  choose(DRESSING);
  expect(origin()).toBe(GARLIC_OIL.name);
  form.startWith(undefined);

  expect([origin(), rows(), entered().output]).toEqual([undefined, [' '], '']);
  expect(entered().preparationId, 'the chosen one stays').toBe(DRESSING.id);
});

test('numbers that nobody has changed are replaced, and those typed before any choice are kept without a word', () => {
  const { choose, origin, rows } = openForm();
  choose(SAUCE);
  choose(DRESSING);
  expect([origin(), rows()]).toEqual([undefined, [' ']]);

  const typed = openForm();
  typed.change();
  typed.choose(SAUCE);
  expect([typed.origin(), typed.rows()]).toEqual([undefined, [' 7']]);
});
