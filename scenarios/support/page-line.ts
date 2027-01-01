import type { Page, Route } from '@playwright/test';

import { type Mapping, mappingOf } from './json.js';

export type PageTrouble =
  /** Nobody listens at the address of the server. */
  | 'server silent'
  /** The answer never comes. */
  | 'server hangs'
  /** The development server of Vite answers like this when the API server behind it is dead. */
  | 'proxy answers'
  | 'database down'
  /** The server has done everything, only the page never hears about it. */
  | 'answer lost';

const SESSION_PATH = '/api/session';

/** Reading or recording: they are broken separately. */
type Errand = 'questions' | 'documents';

export interface SentDocument {
  readonly path: string;
  readonly userId: string | undefined;
  readonly body: Mapping;
}

function errandOf(route: Route): Errand {
  return route.request().method() === 'GET' ? 'questions' : 'documents';
}

async function spoil(route: Route, trouble: PageTrouble): Promise<void> {
  switch (trouble) {
    case 'server silent':
      return route.abort('connectionrefused');
    case 'server hangs':
      return;
    case 'proxy answers':
      return route.fulfill({ status: 502, contentType: 'text/plain', body: '' });
    case 'database down':
      return route.fulfill({ status: 503, json: { error: 'database_unavailable' } });
    case 'answer lost':
      await route.fetch();
      return route.abort('connectionreset');
  }
}

/**
 * The way from the page to the server. It belongs to the scenario, so it can be broken, and it remembers what the page
 * has sent. The requests leave from Node and not from the browser: Docker on Linux changes the network of the machine
 * all the time, and Chromium drops its own requests then (see `open-page.ts`).
 */
export class PageLine {
  /** Documents that the page has sent, whatever has become of them. Signing in and out is not among them. */
  readonly sent: SentDocument[] = [];
  /** Addresses that the page has asked for, with everything after the question mark. */
  readonly asked: string[] = [];
  readonly #page: Page;
  readonly #troubles = new Map<Errand, PageTrouble>();
  readonly #answers = new Map<string, unknown>();
  readonly #heldQuestions = new Map<string, Promise<void>>();
  #barrier: Promise<void> | undefined;
  #refusal: { readonly status: number; readonly json: unknown } | undefined;

  constructor(page: Page) {
    this.#page = page;
  }

  async connect(): Promise<void> {
    await this.#page.route(
      ({ pathname }) => pathname.startsWith('/api/'),
      async (route) => {
        try {
          await this.#handle(route);
        } catch (error) {
          // The page may give up waiting or go away at any moment. Then there is nobody to answer.
          if (!this.#page.isClosed() && route.request().failure() === null) throw error;
        }
      },
    );
  }

  async disconnect(): Promise<void> {
    await this.#page.unrouteAll({ behavior: 'ignoreErrors' });
  }

  breakFor(errand: Errand, trouble: PageTrouble): void {
    this.#troubles.set(errand, trouble);
  }

  repair(): void {
    this.#troubles.clear();
  }

  /**
   * Answers for the server. `/api/session` is answered so only if it is named. An address ending with `*` stands for everything that begins like it. `POST /api/…` is only
   * the answer to a document, for addresses that also answer questions.
   */
  answerWith(answers: Readonly<Record<string, unknown>>): void {
    for (const [path, json] of Object.entries(answers)) this.#answers.set(path, json);
  }

  /** The server answers for itself again. */
  forgetAnswers(): void {
    this.#answers.clear();
  }

  /** Every document is refused with this answer. */
  refuseWith(status: number, json: unknown): void {
    this.#refusal = { status, json };
  }

  /** Every request waits until the returned function is called. */
  hold(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.#barrier = promise;
    return () => {
      this.#barrier = undefined;
      resolve();
    };
  }

  /** Only questions to this address wait until the returned function is called. */
  holdQuestions(path: string): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.#heldQuestions.set(path, promise);
    return () => {
      this.#heldQuestions.delete(path);
      resolve();
    };
  }

  async #handle(route: Route): Promise<void> {
    const request = route.request();
    const errand = errandOf(route);
    const { pathname, search } = new URL(request.url());
    // Who is signed in is asked past everything: a broken, held or prepared server would show «Вход» instead of the
    // state that the scenario is about. Only an answer for exactly this address replaces it.
    if (pathname === SESSION_PATH && errand === 'questions') {
      const prepared = this.#answers.get(pathname);
      return route.fulfill(prepared === undefined ? { response: await route.fetch() } : { json: prepared });
    }
    if (errand === 'documents' && pathname !== SESSION_PATH) {
      const body: unknown = request.postDataJSON();
      this.sent.push({ path: pathname, userId: request.headers()['x-rms-user'], body: mappingOf(body) });
    }
    if (errand === 'questions') this.asked.push(`${pathname}${search}`);
    await this.#barrier;
    if (errand === 'questions') await this.#heldQuestions.get(pathname);
    const trouble = this.#troubles.get(errand);
    if (trouble) return spoil(route, trouble);
    if (errand === 'documents' && this.#refusal) return route.fulfill(this.#refusal);
    const answer = (errand === 'documents' ? this.#answers.get(`POST ${pathname}`) : undefined) ?? this.#findAnswer(pathname);
    if (answer !== undefined) return route.fulfill({ json: answer });
    return route.fulfill({ response: await route.fetch() });
  }

  #findAnswer(pathname: string): unknown {
    const exact = this.#answers.get(pathname);
    if (exact !== undefined) return exact;
    const pattern = [...this.#answers.keys()].find((key) => key.endsWith('*') && pathname.startsWith(key.slice(0, -1)));
    return pattern === undefined ? undefined : this.#answers.get(pattern);
  }
}
