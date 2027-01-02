import { type AccessLevel, type GroupSection, levelOf, mayDo, reaches } from '@rms/domain';
import { createContext, useContext } from 'react';

import { grantOf, type Person } from './person.ts';

/** `App` opens a page only for somebody who is signed in, and says here who it is. */
export const PersonContext = createContext<Person | undefined>(undefined);

/** Who is signed in. Only on pages that are not open to everybody. */
export function usePerson(): Person {
  const person = useContext(PersonContext);
  if (!person) throw new Error('This page is only for somebody who is signed in');
  return person;
}

type NeededLevel = Exclude<AccessLevel, 'none'>;

export interface Rights {
  /** Somewhere. The server gives only what belongs to the venues of the person, so a page need not look at the place. */
  readonly may: (section: GroupSection, level?: NeededLevel) => boolean;
  /** Something that the whole group has in common: a recipe, an agreed price, the structure. */
  readonly mayForAll: (section: GroupSection, level?: NeededLevel) => boolean;
  /** Otherwise the numbers of the page are about some of the venues. */
  readonly isWholeGroup: boolean;
}

export function rightsOf(person: Pick<Person, 'access'>): Rights {
  const grant = grantOf(person);
  const may: Rights['may'] = (section, level = 'sees') => grant !== undefined && reaches(levelOf(grant.role, section), level);
  return {
    may,
    mayForAll: (section, level = 'sees') => grant !== undefined && mayDo(grant, { section, level, place: null }),
    isWholeGroup: grant?.scope === 'group',
  };
}

/** What of a page that is open belongs to a section that is not: such a part is left out, and nothing is asked for it. */
export function useRights(): Rights {
  return rightsOf(usePerson());
}
