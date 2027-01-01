import { openStorage, type TextStorage } from '../lib/storage.ts';
import { usePerson } from '../session/use-session.ts';

/** What every form of the page needs. */
export interface PersonalOptions {
  /** TEMPORARY, ticket 18, step C: undefined for everybody who is not signed in and chooses themself in the form. */
  readonly owner: string | undefined;
  readonly storage: TextStorage | undefined;
  readonly createId: () => string;
}

/** The form of one person, and of one thing if there are several of them: of a venue or of a document. */
export type PersonalForm<Form, Of extends readonly unknown[] = []> = (owner: string | undefined, ...of: Of) => Form;

/**
 * Forms live as long as the tab: an answer that comes after the person has left the page is not lost. On a phone that several
 * people share everybody has forms of their own, so nobody sees or sends what somebody else has typed.
 */
export function personalForms<Form, Of extends readonly unknown[]>(create: (options: PersonalOptions, ...of: Of) => Form): PersonalForm<Form, Of> {
  const forms = new Map<string, Form>();
  const nameOf = (owner: string | undefined, of: Of) => JSON.stringify([owner ?? null, ...of]);
  return (owner, ...of) => {
    const name = nameOf(owner, of);
    const known = forms.get(name);
    if (known) return known;
    const form = create({ owner, storage: openStorage('sessionStorage'), createId: () => crypto.randomUUID() }, ...of);
    // TEMPORARY, step C: the draft from before signing in may be theirs now, and then nobody else may find it.
    if (owner !== undefined) forms.delete(nameOf(undefined, of));
    forms.set(name, form);
    return form;
  };
}

/** The one of the person who is signed in. */
export function usePersonalForm<Form, Of extends readonly unknown[]>(formOf: PersonalForm<Form, Of>, ...of: Of): Form {
  return formOf(usePerson()?.id, ...of);
}
