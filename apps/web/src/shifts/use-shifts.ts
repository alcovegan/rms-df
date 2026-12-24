import { useEffect, useState } from 'react';

import { keepAsking } from '@/lib/keep-asking.ts';

import { askShifts, type ShiftsAnswer, type ShiftsReport } from './ask-shifts.ts';

/** With the time limit of one question it keeps the page at most eight seconds behind the server. */
const PAUSE_MS = 3_000;

export interface ShiftsView {
  readonly state: ShiftsAnswer['state'] | 'loading';
  /** The last one the server has given. It stays while the server or the database is away. */
  readonly report: ShiftsReport | undefined;
  /** When the server was asked last: «сегодня» and «сейчас» on the page mean this moment. */
  readonly now: Date;
}

export function useShifts(): ShiftsView {
  const [view, setView] = useState<ShiftsView>(() => ({ state: 'loading', report: undefined, now: new Date() }));
  useEffect(
    () =>
      keepAsking({
        ask: () => askShifts(fetch),
        onAnswer: (answer) =>
          setView(({ report }) => ({
            state: answer.state,
            report: answer.state === 'answered' ? answer.data : report,
            now: new Date(),
          })),
        pauseMs: PAUSE_MS,
      }),
    [],
  );
  return view;
}
