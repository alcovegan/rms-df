import { createContext, useContext } from 'react';

/**
 * The page is not open to the person any more, but something that they have typed stands in its form. It stays as it is so that
 * they can show it to somebody: nothing in it can be changed, and it asks the server for nothing.
 */
export const HeldContext = createContext(false);

export function useIsHeld(): boolean {
  return useContext(HeldContext);
}
