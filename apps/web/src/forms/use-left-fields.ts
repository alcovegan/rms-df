import { useState } from 'react';

export interface LeftFields<Name extends string> {
  readonly isLeft: (name: Name) => boolean;
  /** To be called when the person goes on to something else. */
  readonly leave: (name: Name) => () => void;
}

/** A wrong number is named as soon as the person has left its field, and not while they are still typing. */
export function useLeftFields<Name extends string>(): LeftFields<Name> {
  const [left, setLeft] = useState<ReadonlySet<Name>>(new Set());
  return { isLeft: (name) => left.has(name), leave: (name) => () => setLeft((before) => new Set([...before, name])) };
}
