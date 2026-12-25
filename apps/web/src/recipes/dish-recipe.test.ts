import { describe, expect, test, vi } from 'vitest';

import type { Choices } from '../stock/ask-stock.ts';
import type { Dish } from './ask-dishes.ts';
import type { Preparation, PreparationsReport, Recipe } from './ask-preparations.ts';
import { findOrigin, findRecipeMistakes } from './entered-recipe.ts';
import { createRecipeForm, type RecipeFormOptions } from './recipe-form.ts';

const TODAY = '2026-12-25';
function recipe(id: string, stockItemId: string, output: Recipe['output']): Recipe {
  return { id, validFrom: '2026-01-01', output, userName: 'Ольга Соколова', ingredients: [{ stockItemId, name: stockItemId, unit: 'kg', quantity: '0.15' }] };
}
const CAESAR: Dish = { id: 'caesar', name: 'Салат «Цезарь»', brandName: 'Лукошко Пицца', price: '450', recipes: [recipe('of-caesar', 'chicken', '1')] };
const PASTA: Dish = { ...CAESAR, id: 'pasta', name: 'Паста карбонара', recipes: [] };
const SAUCE: Preparation = { id: 'sauce', name: 'Соус «Цезарь»', unit: 'kg', recipes: [recipe('of-sauce', 'oil', '2')] };
const REPORT: PreparationsReport = { today: TODAY, preparations: [SAUCE] };
const CHOICES: Pick<Choices, 'users' | 'stockItems'> = {
  users: [{ id: 'olga', name: 'Ольга Соколова', position: 'владелец' }],
  stockItems: [{ id: 'chicken', name: 'Куриное филе', unit: 'kg', kind: 'goods' }],
};

function openForm() {
  let lastId = 0;
  const send = vi.fn<RecipeFormOptions['send']>().mockResolvedValue({ state: 'recorded', id: 'any' });
  const form = createRecipeForm({ storage: undefined, storageKey: 'recipe', send, createId: () => `id-${(lastId += 1)}` });
  const entered = () => form.getState().entered;
  const change = (stockItemId: string) => form.changeIngredient(entered().ingredients[0]?.key ?? '', { stockItemId, quantity: '7' });
  return { form, send, entered, change, origin: () => findOrigin(entered(), REPORT, [CAESAR, PASTA])?.name };
}

describe('a new recipe of a dish', () => {
  test('begins with one portion, or with the recipe in force', () => {
    const { form, entered } = openForm();
    form.chooseDish(PASTA.id, undefined);
    expect(entered()).toMatchObject({ dishId: 'pasta', preparationId: '', output: '1' });

    form.chooseDish(CAESAR.id, CAESAR.recipes[0]);
    expect(entered()).toMatchObject({ dishId: 'caesar', output: '1', begunWith: 'of-caesar', ingredients: [{ stockItemId: 'chicken', quantity: '0,15' }] });
  });

  test('is one of a preparation again as soon as a preparation is chosen, without a portion that nobody has typed', () => {
    const { form, entered } = openForm();
    form.chooseDish(PASTA.id, undefined);
    form.choosePreparation('dressing', undefined);

    expect(entered()).toMatchObject({ preparationId: 'dressing', output: '' });
    expect(entered().dishId ?? '').toBe('');
  });

  test('is sent as that of a dish and says nothing about a preparation', async () => {
    const { form, send } = openForm();
    form.choose({ userId: 'olga' });
    form.chooseDish(CAESAR.id, CAESAR.recipes[0]);
    await form.send({ today: TODAY });

    expect(send.mock.lastCall?.[0].body).toEqual({
      id: 'id-1',
      dishId: 'caesar',
      validFrom: TODAY,
      output: '1',
      ingredients: [{ stockItemId: 'chicken', quantity: '0.15' }],
    });
  });

  test('needs a dish that is there', () => {
    const { form, entered, change } = openForm();
    form.choose({ userId: 'olga' });
    form.chooseDish(PASTA.id, undefined);
    change('chicken');

    expect(findRecipeMistakes(entered(), CHOICES, [PASTA])).toMatchObject({ count: 0 });
    expect(findRecipeMistakes(entered(), CHOICES, [CAESAR])).toMatchObject({ count: 1, isPreparationMissing: true });
  });
});

test('changed ingredients of a dish stay when a preparation is chosen, and the other way round, and the page knows whose they are', () => {
  const { form, change, origin } = openForm();
  form.chooseDish(CAESAR.id, CAESAR.recipes[0]);
  change('salt');
  expect(origin()).toBeUndefined();

  form.choosePreparation(SAUCE.id, SAUCE.recipes[0]);
  expect(origin()).toBe(CAESAR.name);

  form.startWith(SAUCE.recipes[0]);
  change('salt');
  form.chooseDish(PASTA.id, undefined);
  expect(origin()).toBe(SAUCE.name);
  form.startWith(undefined);
  expect([origin(), form.getState().entered.output], 'anew, for one portion').toEqual([undefined, '1']);
});
