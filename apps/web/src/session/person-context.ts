import { type AccessLevel, type GroupSection, levelOf, reaches } from '@rms/domain';
import { createContext, useContext } from 'react';

import { type Person, readAccess } from './person.ts';

/** `App` opens a page only for somebody who is signed in, and says here who it is. */
export const PersonContext = createContext<Person | undefined>(undefined);

/** Who is signed in. Only on pages that are not open to everybody. */
export function usePerson(): Person {
  const person = useContext(PersonContext);
  if (!person) throw new Error('This page is only for somebody who is signed in');
  return person;
}

/** What one may do in a section of the product. */
export interface Need {
  readonly section: GroupSection;
  readonly level: Exclude<AccessLevel, 'none'>;
}

/**
 * Where: a venue, or null for what belongs to none. Of several places one is enough. Undefined: somewhere, and only for what is about
 * no certain venue. An older server may not tell the venue of a thing, that is undefined too.
 */
export type Where = string | null | readonly string[] | undefined;

export interface Rights {
  readonly may: (section: GroupSection, level?: Need['level'], where?: Where) => boolean;
  /** Something that the whole group has in common: a recipe, an agreed price, the structure. And whether numbers are about all venues. */
  readonly mayForAll: (section: GroupSection, level?: Need['level']) => boolean;
  /** All of it at one and the same place: what one role gives here and another one there is not enough. */
  readonly mayAll: (needs: readonly Need[], where?: Where) => boolean;
  /** Somewhere where the other section is not even seen. */
  readonly mayBeside: (need: Need, closed: GroupSection) => boolean;
}

export function rightsOf({ access }: Pick<Person, 'access'>): Rights {
  const known = access ? readAccess(access) : undefined;
  const mayAll: Rights['mayAll'] = (needs, where) => {
    if (!known) return false;
    const isEnough = (levelAt: (section: GroupSection) => AccessLevel) => needs.every(({ section, level }) => reaches(levelAt(section), level));
    if (where !== undefined) return [where].flat().some((place) => isEnough(known.at(place)));
    // A role may work in a city in which no venue stands yet, so the places alone do not tell everything.
    return known.places.some(isEnough) || known.roles.some(({ role }) => isEnough((section) => levelOf(role, section)));
  };
  return {
    mayAll,
    may: (section, level = 'sees', where) => mayAll([{ section, level }], where),
    mayForAll: (section, level = 'sees') => mayAll([{ section, level }], null),
    mayBeside: ({ section, level }, closed) => known?.places.some((levelAt) => reaches(levelAt(section), level) && levelAt(closed) === 'none') ?? false,
  };
}

/** What of a page that is open belongs to a section that is not: such a part is left out, and nothing is asked for it. */
export function useRights(): Rights {
  return rightsOf(usePerson());
}
