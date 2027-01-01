import { useEffect, useSyncExternalStore } from 'react';

import { onIdentityRefused } from '../lib/identity-refusals.ts';
import { keepAsking } from '../lib/keep-asking.ts';
import { openStorage } from '../lib/storage.ts';
import { PAUSE_MS } from '../lib/use-question.ts';

import { askSession } from './ask-session.ts';
import type { Person } from './person.ts';
import { createSession, type SessionState } from './session.ts';

/** One for the whole page, and it lives as long as the tab. */
export const session = createSession({ storage: openStorage('localStorage'), ask: () => askSession(fetch) });

/** Nobody has to hear of a new name at once. That the session is over, every other question tells. */
const USUAL_PAUSE_MS = 60_000;
/** A server that hangs must not keep the page empty. */
const PATIENCE_MS = 1_000;

/** Only for the frame of the page: it asks who is signed in, again and again. */
export function useSession(): SessionState {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  useEffect(() => {
    const patience = setTimeout(session.settle, PATIENCE_MS);
    const stopListening = onIdentityRefused(() => {
      // Nobody is thrown out by a single answer: it may be about the session of before.
      if (session.getState().person) void session.check();
    });
    const stopAsking = keepAsking({
      ask: session.check,
      onAnswer: () => undefined,
      pauseAfter: ({ trouble }) => (trouble ? PAUSE_MS : USUAL_PAUSE_MS),
      page: document,
    });
    return () => {
      clearTimeout(patience);
      stopListening();
      stopAsking();
    };
  }, []);
  return state;
}

/** Who is signed in. TEMPORARY, ticket 18, step C: nobody sees a page without that, so then it is never undefined. */
export function usePerson(): Person | undefined {
  return useSyncExternalStore(session.subscribe, () => session.getState().person);
}
