import { type AuditedPersonChange, PERSON_FIELDS, type PersonValues } from '../database/schema.ts';
import { refuse, type Refused } from '../stock/document-store.ts';

/** A person as they are right now. */
export interface StoredPerson extends Omit<PersonValues, 'phone'> {
  readonly id: string;
  readonly phone: string | null;
}

export interface NewPerson extends PersonValues {
  /** Made by the page. */
  readonly id: string;
}

export interface PersonCorrection {
  readonly id: string;
  readonly wanted: PersonValues;
  /** What the owner has seen before they have typed. */
  readonly seen: Omit<StoredPerson, 'id'>;
}

export type PersonRefusal = Refused<'not_found' | 'recorded_differently' | 'changed_meanwhile' | 'phone_taken'>;

/** Two people with one number: nobody could tell who of them signs in. `id`: whoever may have it. */
export function isPhoneTaken(people: readonly StoredPerson[], phone: string, id: string): boolean {
  return people.some((person) => person.phone === phone && person.id !== id);
}

export type PlannedPersonCorrection = { readonly state: 'planned'; readonly content: AuditedPersonChange } | { readonly state: 'unchanged' } | PersonRefusal;

/** What a correction changes, or why it is not made. */
export function planPersonCorrection(people: readonly StoredPerson[], { id, wanted, seen }: PersonCorrection): PlannedPersonCorrection {
  const now = people.find((person) => person.id === id);
  if (!now) return refuse('not_found');
  const changes = PERSON_FIELDS.filter((field) => now[field] !== wanted[field]).map((field) => ({ field, from: now[field], to: wanted[field] }));
  if (changes.length === 0) return { state: 'unchanged' };
  if (PERSON_FIELDS.some((field) => now[field] !== seen[field])) return refuse('changed_meanwhile');
  if (isPhoneTaken(people, wanted.phone, id)) return refuse('phone_taken');
  return { state: 'planned', content: { changedUserId: id, name: now.name, changes, lines: [] } };
}
