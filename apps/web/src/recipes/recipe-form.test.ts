import { describe, expect, test, vi } from 'vitest';

import type { Choices } from '../stock/ask-stock.ts';
import { type Recipe, sortRecipes } from './ask-preparations.ts';
import { type EnteredRecipe, findRecipeMistakes, toRecipeBody } from './entered-recipe.ts';
import { createRecipeForm, type RecipeFormOptions } from './recipe-form.ts';

const TODAY = '2026-12-25';

function recipe(id: string, validFrom: string, output: Recipe['output'] = '2'): Recipe {
  return {
    id,
    validFrom,
    output,
    userName: 'Ольга Соколова',
    ingredients: [
      { stockItemId: 'oil', name: 'Масло оливковое', unit: 'l', quantity: '1.25' },
      { stockItemId: 'egg', name: 'Яйцо', unit: 'piece', quantity: '10' },
    ],
  };
}

test('the first recipe that has begun is in force, the others are earlier or still to come', () => {
  const recipes = [recipe('next', '2026-12-26'), recipe('second', TODAY), recipe('first', TODAY), recipe('old', '2026-01-01')];
  const { future, current, earlier } = sortRecipes(recipes, TODAY);

  expect([future, [current], earlier].map((some) => some.map((one) => one?.id))).toEqual([['next'], ['second'], ['first', 'old']]);
  expect(sortRecipes(recipes.slice(0, 1), TODAY).current).toBeUndefined();
});

function openForm() {
  let lastId = 0;
  const send = vi.fn<RecipeFormOptions['send']>().mockResolvedValue({ state: 'recorded', id: 'any' });
  const form = createRecipeForm({ storage: undefined, storageKey: 'recipe', send, createId: () => `id-${(lastId += 1)}` });
  const entered = () => form.getState().entered;
  const rows = () => entered().ingredients.map(({ stockItemId, quantity }) => `${stockItemId} ${quantity}`);
  return { form, send, entered, rows };
}

describe('a new recipe', () => {
  test('begins with the one in force, and with one empty row without any', () => {
    const { form, entered, rows } = openForm();
    form.choosePreparation('sauce', recipe('current', '2026-01-01', '2.5'));
    expect(entered()).toMatchObject({ output: '2,5', begunWith: 'current' });
    expect(rows()).toEqual(['oil 1,25', 'egg 10']);

    form.choosePreparation('dressing', undefined);
    expect(entered()).toMatchObject({ preparationId: 'dressing', output: '', begunWith: null });
    expect(rows()).toEqual([' ']);
  });

  test('keeps what the person has written when they choose another preparation, until they ask for its recipe', () => {
    const { form, entered, rows } = openForm();
    form.changeIngredient(entered().ingredients[0]?.key ?? '', { stockItemId: 'salt', quantity: '0,1' });

    form.choosePreparation('sauce', recipe('current', '2026-01-01'));
    expect(rows()).toEqual(['salt 0,1']);
    form.startWith(recipe('current', '2026-01-01'));
    expect(rows()).toEqual(['oil 1,25', 'egg 10']);
  });

  test('is valid from the day on which it is sent, unless the person has chosen another one', async () => {
    const { form, send } = openForm();
    await form.send({ today: '2026-12-26' });
    form.startNext();
    form.choose({ validFrom: '2027-01-01' });
    await form.send({ today: '2026-12-26' });

    expect(send.mock.calls.map(([{ body }]) => body.validFrom)).toEqual(['2026-12-26', '2027-01-01']);
  });

  test('leaves only the person behind', async () => {
    const { form, entered } = openForm();
    form.choose({ userId: 'olga', validFrom: '2027-01-01' });
    form.choosePreparation('sauce', recipe('current', '2026-01-01'));
    await form.send({ today: TODAY });
    form.startNext();

    expect(entered()).toMatchObject({ userId: 'olga', preparationId: '', validFrom: null, output: '', begunWith: null });
  });
});

describe('mistakes of a recipe', () => {
  const CHOICES: Pick<Choices, 'users' | 'stockItems'> = {
    users: [{ id: 'olga', name: 'Ольга Соколова', position: 'владелец' }],
    stockItems: [
      { id: 'oil', name: 'Масло оливковое', unit: 'l', kind: 'goods' },
      { id: 'sauce', name: 'Соус', unit: 'kg', kind: 'preparation' },
    ],
  };
  const right: EnteredRecipe = {
    userId: 'olga',
    preparationId: 'sauce',
    validFrom: null,
    output: '2',
    ingredients: [{ key: '1', stockItemId: 'oil', quantity: '1,2' }],
    begunWith: null,
    isTouched: true,
  };
  const row = (stockItemId: string, quantity = '1') => ({ key: stockItemId + quantity, stockItemId, quantity });

  test.each<[string, Partial<EnteredRecipe>, object]>([
    ['nothing is wrong', {}, { count: 0 }],
    ['goods are not made', { preparationId: 'oil' }, { isPreparationMissing: true }],
    ['nothing comes out', { output: '0' }, { output: 'zero', count: 1 }],
    ['half of a date', { validFrom: '' }, { validFrom: 'day', count: 1 }],
    ['a year of two digits', { validFrom: '0026-12-25' }, { validFrom: 'oldDay', count: 1 }],
    ['one ingredient twice', { ingredients: [row('oil'), row('oil', '2')] }, { ingredients: [{}, { stockItemId: 'repeated' }], count: 1 }],
    ['the preparation itself', { ingredients: [row('sauce')] }, { ingredients: [{ stockItemId: 'itself' }], count: 1 }],
    ['an empty row', { ingredients: [row('', '')] }, { ingredients: [{ stockItemId: 'missing', quantity: 'missing' }], count: 2 }],
  ])('%s', (_what, changes, expected) => {
    expect(findRecipeMistakes({ ...right, ...changes }, CHOICES)).toMatchObject(expected);
  });

  test('the body has numbers with a point', () => {
    expect(toRecipeBody('id', right, TODAY)).toEqual({
      id: 'id',
      preparationId: 'sauce',
      validFrom: TODAY,
      output: '2',
      ingredients: [{ stockItemId: 'oil', quantity: '1.2' }],
    });
  });
});
