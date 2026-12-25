import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

import { listCashShifts } from './cash-shift-list.ts';
import { MENU } from './default-shifts.ts';
import { LicencePlaces } from './licence-places.ts';
import { Refusal } from './refusal.ts';
import { RequestJournal } from './request-journal.ts';
import { reportSales } from './sales-report.ts';
import { type Shift, ShiftRegister } from './shifts.ts';
import { DEFAULT_SETTINGS, readSale, readSettings, readShifts } from './training-data.ts';

const IIKO = '/resto/api/';
/** Only to read the path. */
const ANY_HOST = 'http://till/';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const COOKIE_WITH_TOKEN = /(?:^|;\s*)key=([^;]*)/;

export interface TillOptions {
  readonly login?: string;
  readonly password?: string;
  /** What has happened at the till before its start. */
  readonly shifts?: readonly Shift[];
}

interface Reply {
  readonly status: number;
  readonly type?: string;
  readonly text?: string;
  readonly cookie?: string;
}

interface Question {
  /** Method and path, for example `GET /health`. */
  readonly errand: string;
  readonly query: URLSearchParams;
  /** From the cookie. */
  readonly token: string | undefined;
  readonly body: string;
  /** In small letters, without the charset. */
  readonly type: string;
}

type Handler = (question: Question) => Reply | Promise<Reply>;

function plainText(text: string, status = 200, cookie?: string): Reply {
  return { status, type: 'text/plain;charset=utf-8', text, ...(cookie === undefined ? {} : { cookie }) };
}

function json(value: unknown, status = 200): Reply {
  return { status, type: 'application/json;charset=utf-8', text: JSON.stringify(value) };
}

function nameOf({ number, accountingDay }: Shift): object {
  return { number, accountingDay };
}

const DONE: Reply = { status: 204 };

function sha1(text: string): string {
  return createHash('sha1').update(text, 'utf8').digest('hex');
}

const FORM = 'application/x-www-form-urlencoded';
const JSON_TYPE = 'application/json';

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new Refusal(400, 'The body is not JSON');
  }
}

async function readQuestion(request: IncomingMessage, url: URL): Promise<Question> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return {
    errand: `${request.method} ${url.pathname}`,
    query: url.searchParams,
    token: COOKIE_WITH_TOKEN.exec(request.headers.cookie ?? '')?.[1],
    body: Buffer.concat(chunks).toString('utf8'),
    type: (request.headers['content-type'] ?? '').split(';', 1).join('').trim().toLowerCase(),
  };
}

function send(response: ServerResponse, { status, type, text, cookie }: Reply): void {
  response.writeHead(status, {
    ...(type === undefined ? {} : { 'content-type': type }),
    ...(cookie === undefined ? {} : { 'set-cookie': cookie }),
  });
  response.end(text);
}

/**
 * The part of iikoServer API that RMS needs, with its inconveniences (docs/adr/0006), and `/training/...` to prepare what
 * happens at the till. README.md of this program tells what is documented and what is only assumed.
 */
export function createTill({ login = '', password = '', shifts = [] }: TillOptions = {}): Server {
  const register = new ShiftRegister(shifts);
  const places = new LicencePlaces();
  const journal = new RequestJournal();
  let settings = DEFAULT_SETTINGS;
  let lastDataRequest: Promise<unknown> = Promise.resolve();

  /** One request after another, each of them takes its time. */
  function answerInTurn(answer: () => Reply): Promise<Reply> {
    const turn = lastDataRequest.then(async () => {
      await sleep(settings.responseDelayMs);
      return answer();
    });
    // A refused request must not stop those behind it. The one who has asked gets the refusal from `turn`.
    lastDataRequest = turn.catch(() => undefined);
    return turn;
  }

  function logIn({ query, body, type }: Question): Reply {
    if (query.has('login') || query.has('pass')) throw new Refusal(400, 'Передача login и pass в URL не поддерживается');
    const form = new URLSearchParams(type === FORM ? body : '');
    const pass = form.get('pass');
    if (!form.get('login')) throw new Refusal(401, 'Не указан логин');
    if (!pass) throw new Refusal(401, 'Не указан hash пароля');
    if (pass === sha1('')) throw new Refusal(401, 'Не указан пароль');
    if (form.get('login') !== login || pass !== sha1(password)) throw new Refusal(401, 'Неверный логин или пароль');
    const requestId = form.get('licenseRequestId') ?? undefined;
    if (requestId !== undefined && !UUID.test(requestId)) throw new Refusal(400, `Invalid UUID string: ${requestId}`);
    const token = places.take(requestId, settings);
    return plainText(token, 200, `key=${token}; Path=/resto; HttpOnly`);
  }

  function logOut({ token, body, type }: Question): Reply {
    const given = token ?? (type === FORM ? (new URLSearchParams(body).get('key') ?? undefined) : undefined);
    if (given !== undefined && !UUID.test(given)) throw new Refusal(400, 'Токен в неверном формате');
    places.free(given);
    return plainText(`Connection released: ${given}`, 200, 'key=; Max-Age=0');
  }

  const handlers = new Map<string, Handler>([
    ['GET /health', () => json({ status: 'ok' })],
    ['GET /resto/api/auth', logIn],
    ['POST /resto/api/auth', logIn],
    ['GET /resto/api/logout', logOut],
    ['POST /resto/api/logout', logOut],
    [
      'GET /resto/api/v2/cashshifts/list',
      ({ token, query }) =>
        answerInTurn(() => {
          places.check(token);
          return json(listCashShifts(register.shifts, query));
        }),
    ],
    [
      'POST /resto/api/v2/reports/olap',
      ({ token, body, type }) =>
        answerInTurn(() => {
          places.check(token);
          if (type !== JSON_TYPE) throw new Refusal(400, `A report must be sent as ${JSON_TYPE}`);
          return json(reportSales(register.reportedShifts, parseJson(body)));
        }),
    ],
    [
      'PUT /training/shifts',
      ({ body }) => {
        register.replace(readShifts(parseJson(body), new Date()), settings.salesDelaySeconds * 1_000);
        return DONE;
      },
    ],
    [
      'POST /training/sales',
      ({ body }) => {
        const { shift, receipt } = register.sell(readSale(parseJson(body)), new Date(), settings.salesDelaySeconds * 1_000);
        return json({ shift: nameOf(shift), receipt: { number: receipt.number } });
      },
    ],
    [
      'POST /training/close-shift',
      () => {
        const shift = register.close(new Date());
        return shift ? json({ shift: nameOf(shift) }) : json({ error: 'no_open_shift' }, 409);
      },
    ],
    ['GET /training/menu', () => json({ dishes: MENU })],
    [
      'PUT /training/settings',
      ({ body }) => {
        settings = readSettings(parseJson(body), settings);
        return DONE;
      },
    ],
    ['GET /training/requests', () => json(journal.read())],
    [
      'DELETE /training/requests',
      () => {
        journal.empty();
        return DONE;
      },
    ],
  ]);

  async function answer(request: IncomingMessage, url: URL): Promise<Reply> {
    const question = await readQuestion(request, url);
    const isIiko = url.pathname.startsWith(IIKO);
    try {
      const handler = handlers.get(question.errand);
      if (handler) return await handler(question);
      return isIiko ? plainText('Объект не найден, некорректный путь', 404) : json({ error: 'not_found' }, 404);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return isIiko ? plainText(error.message, error.status) : json({ error: error.message }, error.status);
    }
  }

  return createServer((request, response) => {
    const url = URL.parse(request.url ?? '/', ANY_HOST) ?? new URL(ANY_HOST);
    const finish = url.pathname.startsWith(IIKO) ? journal.begin(request.method ?? '', request.url ?? '') : undefined;
    answer(request, url).then(
      (reply) => {
        // Before the answer leaves: the next request may arrive right after it.
        finish?.(reply.status);
        send(response, reply);
      },
      (error: unknown) => {
        // A client that has gone in the middle of its request ends up here too.
        if (!request.destroyed || request.complete) console.error(error);
        finish?.(500);
        response.destroy();
      },
    );
  });
}
