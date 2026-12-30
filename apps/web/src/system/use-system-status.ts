import { useEffect, useState } from 'react';

import { checkSystem, type SystemStatus } from './check-system.ts';
import { watchSystem } from './watch-system.ts';

/** With the time limit of one check it keeps the page at most seven seconds behind the real state. */
export const PAUSE_MS = 2_000;

/** Undefined until the first answer. */
export function useSystemStatus(): SystemStatus | undefined {
  const [status, setStatus] = useState<SystemStatus>();
  useEffect(
    () => watchSystem({ check: () => checkSystem(fetch), onStatus: setStatus, pauseMs: PAUSE_MS, page: document }),
    [],
  );
  return status;
}
