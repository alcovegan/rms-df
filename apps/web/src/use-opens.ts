import { useContext } from 'react';

import { type Opening, openingOfAddress } from './pages.ts';
import { PersonContext, type Where } from './session/person-context.ts';

/**
 * Tells what a link to an address would open. `AppLink` asks it by itself. Ask it only for what stands around a link: a text that tells
 * to go there, or a row that is one. Before somebody has signed in nothing is closed, there are no links to what would be.
 */
export function useOpening(): (address: string, where?: Where) => Opening {
  const person = useContext(PersonContext);
  return (address, where) => (person ? openingOfAddress(person, address, where) : 'open');
}

export function useOpens(): (address: string, where?: Where) => boolean {
  const openingOf = useOpening();
  return (address, where) => openingOf(address, where) === 'open';
}
