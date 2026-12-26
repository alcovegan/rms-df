import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { createSendingForm, type FormState, type SendingForm } from '../forms/sending-form.ts';
import { openStorage, type TextStorage } from '../lib/storage.ts';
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

export interface PlanFormOptions {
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

const forms = new Map<string, PlanForm>();

/** Every venue has a draft of its own. The form lives as long as the tab, like the others. */
export function planFormOf(venueId: string): PlanForm {
  const known = forms.get(venueId);
  if (known) return known;
  const form = createPlanForm({
    venueId,
    storage: openStorage('sessionStorage'),
    send: ({ userId, body }) => sendToServer(fetch, { url: '/api/food-cost-targets', userId, body, answer: recordedSchema }),
    createId: () => crypto.randomUUID(),
  });
  forms.set(venueId, form);
  return form;
}
