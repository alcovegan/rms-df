import { createContext, useContext } from 'react';

import type { Person } from './person.ts';

/** `App` opens a page only for somebody who is signed in, and says here who it is. */
export const PersonContext = createContext<Person | undefined>(undefined);

/** Who is signed in. Only on pages that are not open to everybody. */
export function usePerson(): Person {
  const person = useContext(PersonContext);
  if (!person) throw new Error('This page is only for somebody who is signed in');
  return person;
}
