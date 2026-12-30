import { useEffect, useState } from 'react';

import { keepAsking } from '../lib/keep-asking.ts';

import { checkVersion, type SystemVersion } from './check-version.ts';
import { PAUSE_MS } from './use-system-status.ts';

/**
 * Undefined until the first answer and as long as the server does not say it. As often as the status, but on its own: a
 * question that hangs must not hold up the state of the system.
 */
export function useSystemVersion(): SystemVersion | undefined {
  const [version, setVersion] = useState<SystemVersion>();
  useEffect(
    () => keepAsking({ ask: () => checkVersion(fetch), onAnswer: setVersion, pauseAfter: () => PAUSE_MS, page: document }),
    [],
  );
  return version;
}
