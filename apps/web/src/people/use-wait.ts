import { useEffect, useState } from 'react';

const SECOND_MS = 1_000;

export interface Wait {
  /** Seconds that are left. Undefined as soon as it is over. */
  readonly seconds: number | undefined;
  readonly begin: (seconds: number) => void;
}

/** Counts down to the moment when another attempt is worth it. The button then works again by itself. */
export function useWait(): Wait {
  const [until, setUntil] = useState<number>();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (until === undefined) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) setUntil(undefined);
    }, SECOND_MS);
    return () => clearInterval(timer);
  }, [until]);
  return {
    seconds: until === undefined ? undefined : Math.max(1, Math.ceil((until - now) / SECOND_MS)),
    begin(seconds) {
      setNow(Date.now());
      setUntil(Date.now() + seconds * SECOND_MS);
    },
  };
}
