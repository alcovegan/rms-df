import { type AuditedPersonChange, PERSON_FIELDS, type PersonValues, type RoleByIds } from '../database/schema.ts';
import { refuse, type Refused } from '../stock/document-store.ts';
import type { PersonWithRoles } from './stored-role.ts';

/** A person as they are right now. */
export interface StoredPerson extends Omit<PersonValues, 'phone'> {
  readonly id: string;
  readonly phone: string | null;
}

/** With what they may do. */
export type KnownPerson = StoredPerson & PersonWithRoles;

/** Each role once. Left out: nothing is said about them. Empty: none. */
interface MaybeRoles {
  readonly roles?: readonly RoleByIds[] | undefined;
}

export interface NewPerson extends PersonValues, MaybeRoles {
  /** Made by the page. */
  readonly id: string;
}

export interface PersonCorrection {
  readonly id: string;
  readonly wanted: PersonValues & MaybeRoles;
  /** What the owner has seen before they have typed. With the roles, if some are wanted. */
  readonly seen: Omit<StoredPerson, 'id'> & MaybeRoles;
}

export type PersonRefusal = Refused<'not_found' | 'recorded_differently' | 'changed_meanwhile' | 'phone_taken' | 'owner_keeps_role'>;

/** Two people with one number: nobody could tell who of them signs in. `id`: whoever may have it. */
export function isPhoneTaken(people: readonly StoredPerson[], phone: string, id: string): boolean {
  return people.some((person) => person.phone === phone && person.id !== id);
}

export type PlannedPersonCorrection = { readonly state: 'planned'; readonly content: AuditedPersonChange } | { readonly state: 'unchanged' } | PersonRefusal;

/** Whether nobody else has corrected the person since the owner has looked. The roles are not compared here. */
export function isPersonAsSeen(now: StoredPerson, seen: PersonCorrection['seen']): boolean {
  return PERSON_FIELDS.every((field) => now[field] === seen[field]);
}

/** What a correction changes, or why it is not made. The roles have a plan of their own: `role-rules.ts`. */
export function planPersonCorrection(people: readonly StoredPerson[], { id, wanted, seen }: PersonCorrection): PlannedPersonCorrection {
  const now = people.find((person) => person.id === id);
  if (!now) return refuse('not_found');
  const changes = PERSON_FIELDS.filter((field) => now[field] !== wanted[field]).map((field) => ({ field, from: now[field], to: wanted[field] }));
  if (changes.length === 0) return { state: 'unchanged' };
  if (!isPersonAsSeen(now, seen)) return refuse('changed_meanwhile');
  if (isPhoneTaken(people, wanted.phone, id)) return refuse('phone_taken');
  return { state: 'planned', content: { changedUserId: id, name: now.name, changes, lines: [] } };
}
