import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';

export interface Checking {
  /** Goes around the fields. */
  readonly fields: RefObject<HTMLFieldSetElement | null>;
  /** Somebody has tried to send the form with mistakes. From then on all of them are shown, empty fields too. */
  readonly isChecked: boolean;
  /** Shows the first mistake. Always the same function. */
  readonly showMistakes: () => void;
  /** The form has been sent or emptied: nobody has checked it yet. */
  readonly forget: () => void;
}

export function useChecking(): Checking {
  const fields = useRef<HTMLFieldSetElement>(null);
  const [attempts, setAttempts] = useState(0);
  useEffect(() => {
    const wrong = attempts > 0 && fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!wrong) return;
    wrong.focus({ preventScroll: true });
    // The browser itself would leave it under the bar at the lower edge. In the middle there is room for the message too.
    wrong.scrollIntoView({ block: 'center' });
  }, [attempts]);
  return {
    fields,
    isChecked: attempts > 0,
    showMistakes: useCallback(() => setAttempts((before) => before + 1), []),
    forget: () => setAttempts(0),
  };
}
