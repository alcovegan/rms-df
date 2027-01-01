import { z } from 'zod';

import type { StructureKind } from '../addresses.ts';
import { personalForms } from '../forms/personal-forms.ts';
import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import type { TextStorage } from '../lib/storage.ts';
import type { Structure } from './ask-structure.ts';
import { type EnteredStructure, enteredStructureSchema, findPart, shownValues, structureBodySchema, toStructureBody, type TypedValues } from './entered-structure.ts';
import { KINDS } from './kinds.ts';

const sentStructureSchema = z.object({ userId: z.string(), body: structureBodySchema });
export type SentStructure = z.infer<typeof sentStructureSchema>;

const recordedSchema = z.object({ id: z.string() });
type RecordedStructure = z.infer<typeof recordedSchema>;

type Form = SendingForm<EnteredStructure, SentStructure, RecordedStructure, Structure>;
export type StructureFormState = FormState<EnteredStructure, SentStructure, RecordedStructure>;

export interface StructureForm extends Omit<Form, 'change' | 'suggest' | 'adjust'> {
  readonly chooseUser: (userId: string) => void;
  /** `structure`: as the person sees it while they type. */
  readonly choose: (change: TypedValues, structure: Structure) => void;
  /** After the refusal `changed_meanwhile` the page has shown how it is now. What was typed stays. */
  readonly takeAsSeen: (structure: Structure) => void;
}

export interface StructureFormOptions extends FormOwner {
  readonly kind: StructureKind;
  /** Of the thing that is corrected. Undefined for something new. */
  readonly id: string | undefined;
  readonly storage: TextStorage | undefined;
  /** Never rejects. */
  readonly send: (sent: SentStructure) => Promise<SendingOutcome<RecordedStructure>>;
  readonly createId: () => string;
}

export function createStructureForm({ kind, id, ...options }: StructureFormOptions): StructureForm {
  const partIn = (structure: Structure) => (id === undefined ? undefined : findPart(structure, kind, id));
  const { change, suggest: _suggest, adjust, ...form }: Form = createSendingForm({
    ...options,
    storageKey: `rms:draft:structure:${kind}:${id ?? 'new'}`,
    enteredSchema: enteredStructureSchema,
    sentSchema: sentStructureSchema,
    createEmpty: (last): EnteredStructure => ({ userId: last?.userId ?? '', typed: {}, seen: null }),
    // Without the clock: the server itself knows since when a brand works in a venue.
    prepare: async (newId, { userId, typed, seen }, structure: Structure) => {
      const body = toStructureBody(KINDS[kind][id === undefined ? 'added' : 'corrected'], shownValues(typed, partIn(structure)), structure, options.createId);
      return { sent: { userId, body: id === undefined ? { id: newId, ...body } : { ...body, ...(seen && { seen }) } } };
    },
  });
  const entered = () => form.getState().entered;
  return {
    ...form,
    chooseUser: (userId) => change({ ...entered(), userId }),
    choose(choice, structure) {
      const { typed, seen } = entered();
      change({ ...entered(), typed: { ...typed, ...choice }, seen: seen ?? partIn(structure) ?? null });
    },
    takeAsSeen(structure) {
      const part = partIn(structure);
      if (part && JSON.stringify(part) !== JSON.stringify(entered().seen)) adjust({ ...entered(), seen: part });
    },
  };
}

/** Every kind has a draft of its own, and so has everything that is corrected. */
export const structureFormOf = personalForms((common, kind: StructureKind, id: string | undefined) => {
  const { url } = KINDS[kind];
  const address = id === undefined ? ({ method: 'POST', url } as const) : ({ method: 'PUT', url: `${url}/${encodeURIComponent(id)}` } as const);
  return createStructureForm({
    ...common,
    kind,
    id,
    send: ({ userId, body }) => sendToServer(fetch, { ...address, userId, body, answer: recordedSchema }),
  });
});
