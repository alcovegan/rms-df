/** How often everything has been forgotten. */
let round = 0;
const listeners = new Set<() => void>();

/** For everything that outlives a page and holds something that the server has told. Lives as long as the tab. */
export function onForgetting(forget: () => void): void {
  listeners.add(forget);
}

/**
 * Another person has come, or the same one may see something else now. What the page remembers was told to the one of before,
 * so none of it may be shown any more. What somebody has typed is theirs and stays.
 */
export function forgetEverything(): void {
  round += 1;
  for (const forget of listeners) forget();
}

/** Tells later whether everything has been forgotten since: an answer to a question from before must not be remembered. */
export function watchForgetting(): () => boolean {
  const begunIn = round;
  return () => round !== begunIn;
}
