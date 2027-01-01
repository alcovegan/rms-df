import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { personalForms } from '../forms/personal-forms.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import type { TextStorage } from '../lib/storage.ts';
import { askClock, type ClockAnswer, stockRowSchema } from '../stock/ask-stock.ts';
import type { RefusedRecipe } from './outdated-recipe.ts';
import { cookingBodySchema, type EnteredCooking, enteredCookingSchema, hasCookingContent, toCookingBody } from './entered-cooking.ts';

const sentCookingSchema = z.object({ userId: z.string(), body: cookingBodySchema });
export type SentCooking = z.infer<typeof sentCookingSchema>;

const recordedSchema = z.object({
  /** The money of this cooking. */
  cost: exactNumberSchema,
  /** The preparation and all ingredients. */
  items: z.array(stockRowSchema),
});
export type RecordedAnswer = z.infer<typeof recordedSchema>;

/** The recipe by which the page has told what will be taken. */
interface CookingContext {
  readonly recipeId: string;
}

type Form = SendingForm<EnteredCooking, SentCooking, RecordedAnswer, CookingContext>;
export type CookingFormState = FormState<EnteredCooking, SentCooking, RecordedAnswer>;

export interface CookingForm extends Omit<Form, 'change' | 'suggest'> {
  readonly choose: (change: Partial<EnteredCooking>) => void;
  /** The warehouse to begin with, as long as nothing is written yet. */
  readonly suggestWarehouse: (warehouseId: string) => void;
  /** The recipe of the last cooking that was refused because of it. Another object after every such refusal. */
  readonly getRefusedRecipe: () => RefusedRecipe | undefined;
}

export interface CookingFormOptions extends FormOwner {
  readonly storage: TextStorage | undefined;
  readonly storageKey: string;
  /** Never rejects. */
  readonly send: (sent: SentCooking) => Promise<SendingOutcome<RecordedAnswer>>;
  /** Never rejects. */
  readonly askClock: () => Promise<ClockAnswer>;
  readonly createId: () => string;
}

/** After a cooking the person and the warehouse stay. */
export function createCookingForm({ askClock: ask, send, ...options }: CookingFormOptions): CookingForm {
  let refusedRecipe: RefusedRecipe | undefined;
  const { change, suggest, ...form }: Form = createSendingForm({
    ...options,
    async send(sent) {
      const outcome = await send(sent);
      const isAboutRecipe = outcome.state === 'refused' && (outcome.refusal === 'recipe_changed' || outcome.refusal === 'no_recipe');
      if (isAboutRecipe) refusedRecipe = { preparationId: sent.body.preparationId, recipeId: sent.body.recipeId };
      return outcome;
    },
    enteredSchema: enteredCookingSchema,
    sentSchema: sentCookingSchema,
    createEmpty: (last) => ({ userId: last?.userId ?? '', warehouseId: last?.warehouseId ?? '', preparationId: '', quantity: '' }),
    async prepare(id, entered, { recipeId }) {
      const clock = await ask();
      if (clock.state !== 'answered') return { trouble: clock.state };
      return { sent: { userId: entered.userId, body: toCookingBody(id, clock.data.now, entered, recipeId) } };
    },
  });
  const entered = () => form.getState().entered;
  return {
    ...form,
    getRefusedRecipe: () => refusedRecipe,
    choose: (choice) => change({ ...entered(), ...choice }),
    suggestWarehouse(warehouseId) {
      if (!hasCookingContent(entered()) && entered().warehouseId !== warehouseId) suggest({ ...entered(), warehouseId });
    },
  };
}

export const cookingFormOf = personalForms((common) =>
  createCookingForm({
    ...common,
    storageKey: 'rms:draft:cooking',
    send: ({ userId, body }) => sendToServer(fetch, { url: '/api/cookings', userId, body, answer: recordedSchema }),
    askClock: () => askClock(fetch),
  }),
);
