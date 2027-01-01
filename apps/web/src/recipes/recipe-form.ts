import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { personalForms } from '../forms/personal-forms.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import type { TextStorage } from '../lib/storage.ts';
import type { Recipe } from './ask-preparations.ts';
import { beginWith, type EnteredIngredient, type EnteredRecipe, enteredRecipeSchema, recipeBodySchema, toRecipeBody } from './entered-recipe.ts';

const sentRecipeSchema = z.object({ userId: z.string(), body: recipeBodySchema });
export type SentRecipe = z.infer<typeof sentRecipeSchema>;

const recordedSchema = z.object({ id: z.string() });
type RecordedRecipe = z.infer<typeof recordedSchema>;

/** What the person sees besides the fields: the day that stands in the field until they touch it. */
interface RecipeContext {
  readonly today: string;
}

type Form = SendingForm<EnteredRecipe, SentRecipe, RecordedRecipe, RecipeContext>;
export type RecipeFormState = FormState<EnteredRecipe, SentRecipe, RecordedRecipe>;

export interface RecipeForm extends Omit<Form, 'change' | 'suggest'> {
  readonly choose: (change: Partial<Pick<EnteredRecipe, 'userId' | 'validFrom'>>) => void;
  /** Begins with the recipe in force of the preparation, unless the person has written numbers of their own. */
  readonly choosePreparation: (preparationId: string, current: Recipe | undefined) => void;
  /** The same for a dish: a recipe is either for the one or for the other. */
  readonly chooseDish: (dishId: string, current: Recipe | undefined) => void;
  /** Replaces the numbers, whatever they are. Without a recipe they are emptied, for a dish down to one portion. */
  readonly startWith: (recipe: Recipe | undefined) => void;
  readonly changeOutput: (output: string) => void;
  readonly changeIngredient: (key: string, change: Partial<Omit<EnteredIngredient, 'key'>>) => void;
  readonly addIngredient: () => void;
  readonly removeIngredient: (key: string) => void;
}

export interface RecipeFormOptions extends FormOwner {
  readonly storage: TextStorage | undefined;
  readonly storageKey: string;
  /** Never rejects. */
  readonly send: (sent: SentRecipe) => Promise<SendingOutcome<RecordedRecipe>>;
  readonly createId: () => string;
}

/** After a recipe only the person stays: the next one is about something else. */
export function createRecipeForm(options: RecipeFormOptions): RecipeForm {
  const { createId } = options;
  const { change, suggest: _suggest, ...form }: Form = createSendingForm({
    ...options,
    enteredSchema: enteredRecipeSchema,
    sentSchema: sentRecipeSchema,
    createEmpty: (last) => ({ userId: last?.userId ?? '', preparationId: '', dishId: '', validFrom: null, ...beginWith(undefined, createId) }),
    // Without the clock: a recipe has a day and no moment.
    prepare: async (id, entered, { today }) => ({ sent: { userId: entered.userId, body: toRecipeBody(id, entered, today) } }),
  });
  const entered = () => form.getState().entered;
  const changeIngredients = (ingredients: EnteredIngredient[]): void => change({ ...entered(), ingredients, isTouched: true });

  return {
    ...form,
    choose: (choice) => change({ ...entered(), ...choice }),
    choosePreparation(preparationId, current) {
      const { isTouched } = entered();
      change({ ...entered(), preparationId, dishId: '', ...(!isTouched && beginWith(current, createId)) });
    },
    chooseDish(dishId, current) {
      const { isTouched } = entered();
      change({ ...entered(), dishId, preparationId: '', ...(!isTouched && beginWith(current, createId, true)) });
    },
    startWith: (recipe) => change({ ...entered(), ...beginWith(recipe, createId, Boolean(entered().dishId)) }),
    changeOutput: (output) => change({ ...entered(), output, isTouched: true }),
    changeIngredient: (key, ingredientChange) =>
      changeIngredients(entered().ingredients.map((one) => (one.key === key ? { ...one, ...ingredientChange } : one))),
    addIngredient: () => changeIngredients([...entered().ingredients, { key: createId(), stockItemId: '', quantity: '' }]),
    removeIngredient: (key) => changeIngredients(entered().ingredients.filter((one) => one.key !== key)),
  };
}

export const recipeFormOf = personalForms((common) =>
  createRecipeForm({
    ...common,
    storageKey: 'rms:draft:recipe',
    send: ({ userId, body }) => sendToServer(fetch, { url: '/api/recipes', userId, body, answer: recordedSchema }),
  }),
);
