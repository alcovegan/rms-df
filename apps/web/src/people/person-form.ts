import { z } from 'zod';

import { personalForms } from '../forms/personal-forms.ts';
import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import type { TextStorage } from '../lib/storage.ts';
import { type EnteredPerson, enteredPersonSchema, personBodySchema, type SeenPerson, shownPerson, toPersonBody, toRoleBody, type TypedPerson } from './entered-person.ts';

const sentPersonSchema = z.object({ userId: z.string(), body: personBodySchema });
export type SentPerson = z.infer<typeof sentPersonSchema>;

const recordedSchema = z.object({ id: z.string() });
type RecordedPerson = z.infer<typeof recordedSchema>;

/** Who is corrected, as the page shows them. Undefined for somebody new. */
type Shown = SeenPerson | undefined;
type Form = SendingForm<EnteredPerson, SentPerson, RecordedPerson, Shown>;
export type PersonFormState = FormState<EnteredPerson, SentPerson, RecordedPerson>;

export interface PersonForm extends Omit<Form, 'change' | 'suggest' | 'adjust'> {
  readonly type: (change: TypedPerson, shown: Shown) => void;
  /** After the refusal `changed_meanwhile` the page has shown how it is now. What was typed stays. */
  readonly takeAsSeen: (shown: SeenPerson) => void;
}

export interface PersonFormOptions extends FormOwner {
  /** Of the person who is corrected. Undefined for somebody new. */
  readonly id: string | undefined;
  readonly storage: TextStorage | undefined;
  /** Never rejects. */
  readonly send: (sent: SentPerson) => Promise<SendingOutcome<RecordedPerson>>;
  readonly createId: () => string;
}

function toSeen({ name, position, phone, role }: SeenPerson): SeenPerson {
  return { name, position, phone, ...(role !== undefined && { role }) };
}

/** A role that nobody has touched is not mentioned at all, neither the one seen nor a new one. */
function withoutRole({ role: _role, ...seen }: SeenPerson): SeenPerson {
  return seen;
}

export function createPersonForm({ id, ...options }: PersonFormOptions): PersonForm {
  const { change, suggest: _suggest, adjust, ...form }: Form = createSendingForm({
    ...options,
    storageKey: `rms:draft:person:${id ?? 'new'}`,
    enteredSchema: enteredPersonSchema,
    sentSchema: sentPersonSchema,
    createEmpty: (): EnteredPerson => ({ userId: options.owner, typed: {}, seen: null }),
    // Without the clock: nobody is asked since when somebody works here.
    prepare: async (newId, { userId, typed, seen }, shown: Shown) => {
      const isRoleTyped = typed.role !== undefined;
      const body = { ...toPersonBody(shownPerson(typed, shown)), ...(typed.role !== undefined && { role: toRoleBody(typed.role) }) };
      return { sent: { userId, body: id === undefined ? { id: newId, ...body } : { ...body, ...(seen && { seen: isRoleTyped ? seen : withoutRole(seen) }) } } };
    },
  });
  const entered = () => form.getState().entered;
  return {
    ...form,
    type(typing, shown) {
      const { typed, seen } = entered();
      change({ ...entered(), typed: { ...typed, ...typing }, seen: seen ?? (shown ? toSeen(shown) : null) });
    },
    takeAsSeen(shown) {
      const seen = toSeen(shown);
      if (JSON.stringify(seen) !== JSON.stringify(entered().seen)) adjust({ ...entered(), seen });
    },
  };
}

/** Everybody who is corrected has a draft of their own, and so has somebody new. */
export const personFormOf = personalForms((common, id: string | undefined) =>
  createPersonForm({
    ...common,
    id,
    send: ({ userId, body }) =>
      sendToServer(fetch, {
        ...(id === undefined ? ({ method: 'POST', url: '/api/users' } as const) : ({ method: 'PUT', url: `/api/users/${encodeURIComponent(id)}` } as const)),
        userId,
        body,
        answer: recordedSchema,
      }),
  }),
);
