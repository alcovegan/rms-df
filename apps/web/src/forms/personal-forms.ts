import { onForgetting } from '../lib/forgetting.ts';
import { openStorage, type TextStorage } from '../lib/storage.ts';
import { usePerson } from '../session/person-context.ts';
import type { FormOwner, SendingForm } from './sending-form.ts';

/** What every form of the page needs. */
export interface PersonalOptions extends FormOwner {
  readonly storage: TextStorage | undefined;
  readonly createId: () => string;
}

/** The form of one person, and of one thing if there are several of them: of a venue or of a document. */
export type PersonalForm<Form, Of extends readonly unknown[] = []> = (owner: string, ...of: Of) => Form;

/**
 * Forms live as long as the tab: an answer that comes after the person has left the page is not lost. On a phone that several
 * people share everybody has forms of their own, so nobody sees or sends what somebody else has typed.
 */
export function personalForms<Form extends Pick<SendingForm<never, never, never, never>, 'forget'>, Of extends readonly unknown[]>(create: (options: PersonalOptions, ...of: Of) => Form): PersonalForm<Form, Of> {
  const forms = new Map<string, Form>();
  onForgetting(() => {
    for (const form of forms.values()) form.forget();
  });
  return (owner, ...of) => {
    const name = JSON.stringify([owner, ...of]);
    const known = forms.get(name);
    if (known) return known;
    const form = create({ owner, storage: openStorage('sessionStorage'), createId: () => crypto.randomUUID() }, ...of);
    forms.set(name, form);
    return form;
  };
}

/** The one of the person who is signed in. */
export function usePersonalForm<Form, Of extends readonly unknown[]>(formOf: PersonalForm<Form, Of>, ...of: Of): Form {
  return formOf(usePerson().id, ...of);
}
