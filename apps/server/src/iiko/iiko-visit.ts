import { createHash } from 'node:crypto';

import { TillFailure, type VisitOptions } from '../till/till.ts';

/** While RMS is stopping, a login or a logout gets this long. Together they fit into the time the server has. */
const FAREWELL_LIMIT_MS = 1_500;
const MAX_QUOTED_LENGTH = 200;
/** The 36 characters of a UUID. Not every token of iiko follows the versions of the standard. */
const TOKEN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** With the same code iiko refuses a missing right or module, and there waiting does not help. */
const NO_FREE_PLACE = /no connections available/i;

const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_SERVER_ERROR = 500;

export interface IikoAccess {
  /** Without a path, for example `https://iiko.example`. */
  readonly url: string;
  readonly login: string;
  readonly password: string;
  readonly request: typeof fetch;
  /** The longest wait for one answer. */
  readonly answerTimeoutMs: number;
  /** RMS could not say goodbye. The place is taken until the next visit, which gets the same one. */
  readonly onPlaceLost: (error: unknown) => void;
}

interface Answer {
  readonly status: number;
  readonly text: string;
}

export interface DataQuestion {
  readonly method: 'GET' | 'POST';
  /** With the query. */
  readonly path: string;
  readonly json?: string;
}

function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message;
}

/** An answer that is neither the expected one nor an expired token. */
function failureOf({ status, text }: Answer, what: string): TillFailure {
  const message = `${what}: the till answered ${status}: ${text.slice(0, MAX_QUOTED_LENGTH)}`;
  if (status >= HTTP_SERVER_ERROR) return new TillFailure('till_unavailable', message);
  return new TillFailure(status === HTTP_FORBIDDEN ? 'login_refused' : 'till_answer_wrong', message);
}

/**
 * One visit to iiko: from the login to the logout. In between it holds one place of the licence, and there may be only
 * one. Questions go one after another, iiko demands it.
 */
export class IikoVisit {
  readonly #access: IikoAccess;
  readonly #visitorId: string;
  /** Ends questions about data. */
  readonly #stopping: AbortSignal;
  /** Ends everything, a moment after `#stopping`. */
  readonly #leaving = new AbortController();
  #leavingTimer: ReturnType<typeof setTimeout> | undefined;
  #token: string | undefined;
  #hasReturned = false;

  private constructor(access: IikoAccess, { visitorId, stopping }: VisitOptions) {
    this.#access = access;
    this.#visitorId = visitorId;
    this.#stopping = stopping;
  }

  /** Logs in, does the work and logs out, whatever happens in between. */
  static async make<T>(access: IikoAccess, options: VisitOptions, work: (visit: IikoVisit) => Promise<T>): Promise<T> {
    const visit = new IikoVisit(access, options);
    const hurry = () => visit.#limitFarewell();
    options.stopping.throwIfAborted();
    options.stopping.addEventListener('abort', hurry, { once: true });
    try {
      await visit.#logIn();
      return await work(visit);
    } finally {
      // A login that took a part of the time must not leave too little of it for the logout.
      if (options.stopping.aborted) visit.#limitFarewell();
      await visit.#logOut();
      options.stopping.removeEventListener('abort', hurry);
      clearTimeout(visit.#leavingTimer);
    }
  }

  /** The text of a successful answer. A token that has ended costs one more login and one more question. */
  async ask(question: DataQuestion, what: string): Promise<string> {
    const answer = await this.#askOnce(question);
    if (answer.status === HTTP_OK) return answer.text;
    if (answer.status !== HTTP_UNAUTHORIZED || this.#hasReturned) throw failureOf(answer, what);
    this.#hasReturned = true;
    await this.#logIn();
    return this.ask(question, what);
  }

  #askOnce({ method, path, json }: DataQuestion): Promise<Answer> {
    const headers = { cookie: `key=${this.#token}`, ...(json === undefined ? {} : { 'content-type': 'application/json' }) };
    return this.#send(path, { method, headers, ...(json === undefined ? {} : { body: json }) }, this.#stopping);
  }

  async #logIn(): Promise<void> {
    const { login, password } = this.#access;
    const form = new URLSearchParams({
      login,
      pass: createHash('sha1').update(password, 'utf8').digest('hex'),
      // With the same id iiko returns the token of a visit that was cut off, instead of taking one more place.
      licenseRequestId: this.#visitorId,
    });
    const { status, text } = await this.#send(
      '/resto/api/auth',
      { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() },
      this.#leaving.signal,
    );
    if (status === HTTP_FORBIDDEN) {
      throw new TillFailure(
        NO_FREE_PLACE.test(text) ? 'no_free_place' : 'login_refused',
        `login: the till answered ${status}: ${text.slice(0, MAX_QUOTED_LENGTH)}`,
      );
    }
    // Other texts may name the user, so only the code goes into the message.
    if (status === HTTP_UNAUTHORIZED) throw new TillFailure('login_refused', `login: the till answered ${status}`);
    if (status !== HTTP_OK) throw failureOf({ status, text: '' }, 'login');
    const token = text.trim();
    if (!TOKEN.test(token)) throw new TillFailure('till_answer_wrong', 'login: the answer is not a token');
    this.#token = token;
  }

  async #logOut(): Promise<void> {
    if (this.#token === undefined) return;
    try {
      const request = { method: 'POST', headers: { cookie: `key=${this.#token}` } };
      const answer = await this.#send('/resto/api/logout', request, this.#leaving.signal);
      // A token that has ended holds no place any more.
      if (answer.status !== HTTP_OK && answer.status !== HTTP_UNAUTHORIZED) throw failureOf(answer, 'logout');
    } catch (error) {
      this.#access.onPlaceLost(error);
    }
  }

  #limitFarewell(): void {
    clearTimeout(this.#leavingTimer);
    this.#leavingTimer = setTimeout(() => this.#leaving.abort(), FAREWELL_LIMIT_MS);
  }

  async #send(path: string, init: RequestInit, end: AbortSignal): Promise<Answer> {
    const silence = new AbortController();
    const timer = setTimeout(() => silence.abort(new Error('no answer in time')), this.#access.answerTimeoutMs);
    try {
      const response = await this.#access.request(new URL(path, this.#access.url), {
        ...init,
        // Another address must not get the password.
        redirect: 'manual',
        signal: AbortSignal.any([silence.signal, end]),
      });
      return { status: response.status, text: await response.text() };
    } catch (error) {
      end.throwIfAborted();
      const { pathname } = new URL(path, this.#access.url);
      throw new TillFailure('till_unavailable', `${pathname}: ${describeFailure(error)}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
