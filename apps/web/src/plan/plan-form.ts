import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { personalForms } from '../forms/personal-forms.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import type { TextStorage } from '../lib/storage.ts';
import { type EnteredPlan, enteredPlanSchema, planBodySchema, toPlanBody } from './entered-plan.ts';

const sentPlanSchema = z.object({ userId: z.string(), body: planBodySchema });
export type SentPlan = z.infer<typeof sentPlanSchema>;

const recordedSchema = z.object({ id: z.string() });
type RecordedPlan = z.infer<typeof recordedSchema>;

type Form = SendingForm<EnteredPlan, SentPlan, RecordedPlan, undefined>;
export type PlanFormState = FormState<EnteredPlan, SentPlan, RecordedPlan>;

export interface PlanForm extends Omit<Form, 'change' | 'suggest'> {
  readonly choose: (change: Partial<EnteredPlan>) => void;
}

export interface PlanFormOptions extends FormOwner {
  readonly venueId: string;
  readonly storage: TextStorage | undefined;
  /** Never rejects. */
  readonly send: (sent: SentPlan) => Promise<SendingOutcome<RecordedPlan>>;
  readonly createId: () => string;
}

export function createPlanForm({ venueId, ...options }: PlanFormOptions): PlanForm {
  const { change, suggest: _suggest, ...form }: Form = createSendingForm({
    ...options,
    storageKey: `rms:draft:food_cost_target:${venueId}`,
    enteredSchema: enteredPlanSchema,
    sentSchema: sentPlanSchema,
    createEmpty: (last) => ({ userId: last?.userId ?? '', percent: '' }),
    // Without the clock: the server itself knows since when a target holds.
    prepare: async (id, entered) => ({ sent: { userId: entered.userId, body: toPlanBody(id, venueId, entered) } }),
  });
  return { ...form, choose: (choice) => change({ ...form.getState().entered, ...choice }) };
}

/** Every venue has a draft of its own. */
export const planFormOf = personalForms((common, venueId: string) =>
  createPlanForm({
    ...common,
    venueId,
    send: ({ userId, body }) => sendToServer(fetch, { url: '/api/food-cost-targets', userId, body, answer: recordedSchema }),
  }),
);
