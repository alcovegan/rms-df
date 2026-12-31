import { z } from 'zod';

import type { StructureKind } from '../addresses.ts';
import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { createSendingForm, type FormState, type SendingForm } from '../forms/sending-form.ts';
import { openStorage, type TextStorage } from '../lib/storage.ts';
import type { Structure } from './ask-structure.ts';
import { type EnteredStructure, enteredStructureSchema, findPart, shownValues, structureBodySchema, type StructureValues, toStructureBody } from './entered-structure.ts';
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
  readonly choose: (change: Partial<StructureValues>, structure: Structure) => void;
  /** After the refusal `changed_meanwhile` the page has shown how it is now. What was typed stays. */
  readonly takeAsSeen: (structure: Structure) => void;
}

export interface StructureFormOptions {
  readonly kind: StructureKind;
  /** Of the thing that is corrected. Undefined for something new. */
  readonly id: string | undefined;
  readonly storage: TextStorage | undefined;
  /** Never rejects. */
  readonly send: (sent: SentStructure) => Promise<SendingOutcome<RecordedStructure>>;
  readonly createId: () => string;
}

export function createStructureForm({ kind, id, ...options }: StructureFormOptions): StructureForm {
  const { change, suggest: _suggest, adjust, ...form }: Form = createSendingForm({
    ...options,
    storageKey: `rms:draft:structure:${kind}:${id ?? 'new'}`,
    enteredSchema: enteredStructureSchema,
    sentSchema: sentStructureSchema,
    createEmpty: (last): EnteredStructure => ({ userId: last?.userId ?? '', values: null, seen: null }),
    // Without the clock: the server itself knows since when a brand works in a venue.
    prepare: async (newId, { userId, values, seen }, structure: Structure) => {
      const body = toStructureBody(KINDS[kind][id === undefined ? 'added' : 'corrected'], shownValues({ values }, undefined), structure, options.createId);
      return { sent: { userId, body: id === undefined ? { id: newId, ...body } : { ...body, ...(seen && { seen }) } } };
    },
  });
  const entered = () => form.getState().entered;
  const partIn = (structure: Structure) => (id === undefined ? undefined : findPart(structure, kind, id));
  return {
    ...form,
    chooseUser: (userId) => change({ ...entered(), userId }),
    choose(choice, structure) {
      const part = partIn(structure);
      change({ ...entered(), values: { ...shownValues(entered(), part), ...choice }, seen: entered().seen ?? part ?? null });
    },
    takeAsSeen(structure) {
      const part = partIn(structure);
      if (part && JSON.stringify(part) !== JSON.stringify(entered().seen)) adjust({ ...entered(), seen: part });
    },
  };
}

const forms = new Map<string, StructureForm>();

/** Every kind has a draft of its own, and so has everything that is corrected. The form lives as long as the tab, like the others. */
export function structureFormOf(kind: StructureKind, id: string | undefined): StructureForm {
  const key = `${kind}/${id ?? ''}`;
  const known = forms.get(key);
  if (known) return known;
  const { url } = KINDS[kind];
  const address = id === undefined ? ({ method: 'POST', url } as const) : ({ method: 'PUT', url: `${url}/${encodeURIComponent(id)}` } as const);
  const form = createStructureForm({
    kind,
    id,
    storage: openStorage('sessionStorage'),
    send: ({ userId, body }) => sendToServer(fetch, { ...address, userId, body, answer: recordedSchema }),
    createId: () => crypto.randomUUID(),
  });
  forms.set(key, form);
  return form;
}
