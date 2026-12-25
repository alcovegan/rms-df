import { loadEnvironmentFile, readDevSettings } from './settings.ts';

/** The till answers at once, it works on this machine. */
const ANSWER_TIMEOUT_MS = 5_000;

export interface TillReply {
  readonly status: number;
  readonly body: unknown;
}

/** Talks to the training till over the network only: it is a stranger to RMS (docs/adr/0006). */
export async function askTrainingTill(method: 'GET' | 'POST', path: string, json?: unknown): Promise<TillReply> {
  loadEnvironmentFile();
  const address = `http://127.0.0.1:${readDevSettings(process.env).ports.TRAINING_TILL_PORT}`;
  try {
    const response = await fetch(`${address}${path}`, {
      method,
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
      ...(json !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(json) }),
    });
    return { status: response.status, body: await response.json() };
  } catch {
    // Whatever the network calls it, for a person there is one reason and one thing to do.
    throw new Error(`учебная касса не отвечает по адресу ${address}. Запустите систему командой pnpm dev и повторите.`);
  }
}

/** The page of RMS where a person sees what has come from the till. */
export function shiftsPageUrl(): string {
  loadEnvironmentFile();
  return `http://127.0.0.1:${readDevSettings(process.env).ports.WEB_PORT}/shifts`;
}

/** A field of an answer, however deep. Undefined if the answer looks different. */
export function readField(body: unknown, ...path: readonly string[]): unknown {
  return path.reduce<unknown>((value, name) => (typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined), body);
}
