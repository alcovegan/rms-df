/**
 * Asks only as long as somebody wants to know. A page may be left between two questions, and then the second one must not be
 * asked: the page that has come instead may be one that must not know the answer.
 */
export function requestUntil(stopped: AbortSignal, request: typeof fetch = fetch): typeof fetch {
  return (input, init) => request(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, stopped]) : stopped });
}
