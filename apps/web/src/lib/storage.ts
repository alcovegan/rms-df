import type { z } from 'zod';

/** What this module needs of `localStorage` and `sessionStorage`. */
export type TextStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A browser may forbid the storage altogether, and then even a look at it is an error. */
export function openStorage(name: 'localStorage' | 'sessionStorage'): TextStorage | undefined {
  try {
    return window[name];
  } catch {
    // The page works without a memory too.
    return undefined;
  }
}

/** Undefined if there is nothing, or if an earlier version of the page has left something else there. */
export function readStored<T>(storage: TextStorage | undefined, key: string, schema: z.ZodType<T>): T | undefined {
  try {
    const text = storage?.getItem(key);
    return text ? schema.parse(JSON.parse(text)) : undefined;
  } catch {
    // It cannot be used, and nobody can repair it.
    return undefined;
  }
}

/** Undefined removes what is there. */
export function writeStored(storage: TextStorage | undefined, key: string, value: unknown): void {
  try {
    if (value === undefined) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify(value));
  } catch {
    // The storage is full. Then the draft lives only as long as the page.
  }
}
