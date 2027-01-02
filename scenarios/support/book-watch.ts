import { expect, type Page, type Request, type Response } from '@playwright/test';

import { plainSpaces } from './app-page.js';

/** Digits of ids and moments could look like a figure by chance. */
const ID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;
const MOMENT = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?/g;
/** What the server calls the figures of the books, wherever they stand in an answer. */
const BOOK_FIELD = /"(quantity|cost|averagePrice|price|bookQuantity|quantityDifference|costDifference|counted|shortageCost|surplusCost|atRecording|isBelowZero|belowZero)"/;
/** Without a number, but everybody knows then that the books have less than nothing. */
const BOOK_WORDS = /ниже нуля|продан[оы] больше|продали больше/i;
/** The place where the page keeps what it has seen of itself. */
const SEEN = 'scenarioBookFigures';

/**
 * Finds figures of the books in a text, whatever way they are written: `4.137`, «4,137», `3151.69071`, «3 151,69», and
 * rounded too, because «около 4,1 кг» or «762 ₽» tells enough.
 */
export function findFigures(text: string, figures: readonly string[]): string[] {
  const plain = plainSpaces(text.replaceAll(ID, '#').replaceAll(MOMENT, '#'));
  // Digits of a sum stand in groups.
  const joined = plain.replaceAll(/(?<=\d) (?=\d{3}(?!\d))/g, '');
  return figures.flatMap(spellings).flatMap(({ text: figure, isRounded }) => {
    // A rounded figure may have no comma, and random names like «Кладовая 547df7cd» have such digits too.
    const pattern = isRounded
      ? `(?<![\\d.,a-f])${figure.replace('.', '[.,]')}(?![.,]?\\d|[a-f])`
      : `(?<![\\d.,])${figure.replace('.', '[.,]')}`;
    return new RegExp(pattern).test(joined) ? [figure] : [];
  });
}

function spellings(figure: string): { readonly text: string; readonly isRounded: boolean }[] {
  const [whole = '', fraction = ''] = figure.split('.');
  // A small whole number says nothing: «4» may be the fourth of something.
  const places = [1, 2].filter((count) => count < fraction.length).concat(whole.length > 2 ? 0 : []);
  // More digits may follow the exact one: a cost has up to ten of them.
  return [{ text: figure, isRounded: false }, ...places.map((count) => ({ text: Number(figure).toFixed(count), isRounded: true }))];
}

/**
 * Listens to everything between the server and the page while somebody counts, and looks at the page itself all the time.
 * It has to be told the figures of the books, and they must occur nowhere else.
 */
export class BookWatch {
  readonly #page: Page;
  readonly #figures: readonly string[];
  readonly #requests = new Set<Request>();
  readonly #bodies: Promise<{ readonly url: string; readonly text: string }>[] = [];
  readonly #onRequest = (request: Request) => void this.#requests.add(request);
  readonly #onResponse = (response: Response) => {
    // What was asked before belongs to the page from before.
    if (!this.#requests.has(response.request())) return;
    const url = response.url();
    // The page may give up waiting for an answer. Then nobody has read it.
    this.#bodies.push(response.text().then((text) => ({ url, text }), () => ({ url, text: '' })));
  };

  constructor(page: Page, figures: readonly string[]) {
    this.#page = page;
    this.#figures = figures;
  }

  /** From now on. The page that is open now may still show the figures: it is looked at from the heading of the count on. */
  async start(heading: RegExp): Promise<void> {
    const context = this.#page.context();
    context.on('request', this.#onRequest);
    context.on('response', this.#onResponse);
    await this.#page.evaluate(
      ({ name, source, flags }) => {
        const seen = new Set<string>();
        Reflect.set(globalThis, name, seen);
        const title = new RegExp(source, flags);
        const look = () => {
          const main = document.querySelector('main');
          if (!main || !title.test(document.querySelector('h1')?.textContent ?? '')) return;
          seen.add(main.innerText);
          // And everything that only a screen reader says or that waits somewhere: hidden texts, attributes, fields.
          seen.add(main.textContent ?? '');
          for (const element of main.querySelectorAll('*')) {
            // The drawings of icons are made of numbers, and so are sizes.
            if (element instanceof SVGElement) continue;
            for (const { name: attribute, value } of element.attributes) if (attribute !== 'class' && attribute !== 'style') seen.add(value);
            if (element instanceof HTMLInputElement) seen.add(element.value);
          }
        };
        new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
        look();
      },
      { name: SEEN, source: heading.source, flags: heading.flags },
    );
  }

  /** Right before the answer to the count may come: that one has the figures, and it should. */
  stop(): void {
    const context = this.#page.context();
    context.off('request', this.#onRequest);
    context.off('response', this.#onResponse);
  }

  /** Addresses that the server has answered since the start. */
  async answered(): Promise<string[]> {
    return (await Promise.all(this.#bodies)).map(({ url }) => new URL(url).pathname);
  }

  /** Everything that has told what the books say. */
  async leaks(): Promise<string[]> {
    const answers = (await Promise.all(this.#bodies)).filter(({ url }) => new URL(url).pathname.startsWith('/api/') || !/\.(tsx?|css|js)(\?|$)/.test(url));
    const inAnswers = answers.flatMap(({ url, text }) => {
      const figures = findFigures(text, this.#figures).map((figure) => `${figure} in the answer of ${url}`);
      // Who is signed in (ticket 19): `cost` is the name of a section there, with a level and no figure.
      const isAboutPerson = new URL(url).pathname === '/api/session';
      return !isAboutPerson && BOOK_FIELD.test(text) ? [...figures, `${BOOK_FIELD.exec(text)?.[0]} in the answer of ${url}`] : figures;
    });
    const seen = await this.#page.evaluate((name) => {
      const texts: unknown = Reflect.get(globalThis, name);
      return texts instanceof Set ? [...texts].map(String) : undefined;
    }, SEEN);
    expect(seen, 'the page was not loaded again while it was looked at').toBeDefined();
    expect(seen?.length, 'the page of the count was seen').toBeGreaterThan(0);
    const onPage = (seen ?? []).flatMap((text) => {
      const words = BOOK_WORDS.exec(text)?.[0];
      return [...findFigures(text, this.#figures).map((figure) => `${figure} on the page`), ...(words === undefined ? [] : [`«${words}» on the page`])];
    });
    return [...new Set([...inAnswers, ...onPage])];
  }
}
