import { waitFor } from './waiting.js';

const REQUEST_TIMEOUT_MS = 30_000;

export interface StatusAnswer {
  readonly status: number;
  readonly body: unknown;
  readonly durationMs: number;
}

export async function requestStatus(url: string, init: RequestInit = {}): Promise<StatusAnswer> {
  const startedAt = performance.now();
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...init });
  const text = await response.text();
  const durationMs = performance.now() - startedAt;
  try {
    return { status: response.status, body: JSON.parse(text), durationMs };
  } catch (error) {
    throw new Error(`${url} answered ${response.status} with something that is not JSON: ${text}`, { cause: error });
  }
}

export function waitForStatus(url: string, status: number, timeoutMs: number): Promise<StatusAnswer> {
  return waitFor(`${url} answers ${status}`, timeoutMs, async () => {
    const answer = await requestStatus(url);
    return answer.status === status ? answer : undefined;
  });
}

/** Reads `databaseTime` as milliseconds and checks that it is an ISO 8601 time in UTC. */
export function parseUtcTime(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|\+00:00)$/.test(value)) {
    throw new Error(`Expected an ISO 8601 time in UTC, got ${JSON.stringify(value)}`);
  }
  return Date.parse(value);
}

export function databaseTimeOf(answer: StatusAnswer): number {
  const { body } = answer;
  if (typeof body !== 'object' || body === null || !('databaseTime' in body)) {
    throw new Error(`Expected "databaseTime" in ${JSON.stringify(body)}`);
  }
  return parseUtcTime(body.databaseTime);
}
