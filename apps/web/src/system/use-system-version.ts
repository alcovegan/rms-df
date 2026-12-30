import { useEffect, useState } from 'react';

import { keepAsking } from '../lib/keep-asking.ts';

import { checkVersion, type SystemVersion } from './check-version.ts';
import { PAUSE_MS } from './use-system-status.ts';

interface VersionView {
  /** Undefined until the first answer and as long as the server does not say it. */
  readonly version: SystemVersion | undefined;
  /** Whether it has ever said it. While it is away, that tells a server that updates itself from one of a developer. */
  readonly hasVersion: boolean;
}

/** Outlives the page: whoever comes back while the server is away has been told already. */
const memory = { hasVersion: false };

/** As often as the status, but on its own: a question that hangs must not hold up the state of the system. */
export function useSystemVersion(): VersionView {
  const [view, setView] = useState<VersionView>(() => ({ version: undefined, ...memory }));
  useEffect(
    () =>
      keepAsking({
        ask: () => checkVersion(fetch),
        onAnswer: (version) => {
          if (version) memory.hasVersion = true;
          setView({ version, ...memory });
        },
        pauseAfter: () => PAUSE_MS,
        page: document,
      }),
    [],
  );
  return view;
}
