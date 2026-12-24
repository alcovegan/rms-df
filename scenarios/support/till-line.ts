import { once } from 'node:events';
import { createServer, type IncomingMessage, request as sendRequest, type Server, type ServerResponse } from 'node:http';

const LOOPBACK = '127.0.0.1';

/** What RMS wants from the till. */
export type Errand = 'log in' | 'log out' | 'shifts' | 'sales' | 'other';

const ERRANDS: Readonly<Record<string, Errand>> = {
  '/resto/api/auth': 'log in',
  '/resto/api/logout': 'log out',
  '/resto/api/v2/cashshifts/list': 'shifts',
  '/resto/api/v2/reports/olap': 'sales',
};

export interface LineRecord {
  readonly errand: Errand;
  /** Milliseconds, only to compare the records with each other. */
  readonly startedAt: number;
  finishedAt?: number;
  /** Stays empty if RMS did not wait for the answer. */
  status?: number;
  /** How many requests were on their way at that moment, this one included. */
  readonly atOnce: number;
}

export interface Reply {
  readonly status: number;
  readonly contentType: string;
  readonly text: string;
}

export interface LineRequest {
  readonly errand: Errand;
  readonly token: string | undefined;
}

/**
 * What goes wrong with a request: another answer instead of the one of the till, no answer at all, or another body on
 * its way to the till. Undefined lets it pass.
 */
export type Trouble = (
  request: LineRequest,
) => Promise<TroubleResult | undefined> | TroubleResult | undefined;
type TroubleResult = { readonly reply: Reply } | { readonly newBody: string } | 'hang';

/** `errand` gets this answer, everything else reaches the till. */
export function answerInstead(errand: Errand, reply: Reply): Trouble {
  return (request) => (request.errand === errand ? { reply } : undefined);
}

async function readAll(message: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of message) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

interface TillReply {
  readonly status: number;
  readonly headers: IncomingMessage['headers'];
  readonly body: Buffer;
}

/**
 * The line between RMS and the training till. It belongs to the scenario, so the till looks broken to RMS while the
 * training till itself stays simple. It also sees every request of RMS, which the journal of the till could forget.
 */
export class TillLine {
  readonly url: string;
  readonly #port: number;
  #tillUrl: string;
  readonly #server: Server;
  #records: LineRecord[] = [];
  #trouble: Trouble | undefined;

  constructor(port: number, tillUrl: string) {
    this.#port = port;
    this.url = `http://${LOOPBACK}:${port}`;
    this.#tillUrl = tillUrl;
    this.#server = createServer((request, response) => {
      this.#serve(request, response).catch(() => {
        // The till or RMS has gone in the middle of the request. For the other side the connection simply breaks.
        response.destroy();
      });
    });
  }

  /** Requests of RMS in the order of their arrival. */
  get records(): readonly LineRecord[] {
    return this.#records;
  }

  forgetRecords(): void {
    this.#records = [];
  }

  /** Requests of this kind that are waiting for an answer right now. */
  underWay(...errands: readonly Errand[]): LineRecord[] {
    return this.#records.filter(({ errand, finishedAt }) => finishedAt === undefined && errands.includes(errand));
  }

  breakWith(trouble: Trouble): void {
    this.#trouble = trouble;
  }

  /** From now on everything reaches the till again. */
  repair(): void {
    this.#trouble = undefined;
  }

  /** Puts another till at the far end. RMS does not notice anything. */
  leadTo(tillUrl: string): void {
    this.#tillUrl = tillUrl;
  }

  async connect(): Promise<void> {
    this.#server.listen(this.#port, LOOPBACK);
    await once(this.#server, 'listening');
  }

  /** As if the till were switched off: nobody listens at its address. */
  async cut(): Promise<void> {
    if (!this.#server.listening) return;
    this.#server.close();
    this.#server.closeAllConnections();
    await once(this.#server, 'close');
  }

  async #serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { pathname } = new URL(request.url ?? '/', this.url);
    const errand = ERRANDS[pathname] ?? 'other';
    const atOnce = this.#records.filter(({ finishedAt }) => finishedAt === undefined).length + 1;
    const record: LineRecord = { errand, startedAt: performance.now(), atOnce };
    this.#records.push(record);
    response.once('close', () => {
      record.finishedAt ??= performance.now();
    });

    const body = await readAll(request);
    const token = /(?:^|;\s*)key=([^;]*)/.exec(request.headers.cookie ?? '')?.[1];
    const trouble = await this.#trouble?.({ errand, token });
    if (trouble === 'hang') return;
    if (trouble !== undefined && 'reply' in trouble) {
      const { status, contentType, text } = trouble.reply;
      this.#finish(record, response, { status, headers: { 'content-type': contentType }, body: Buffer.from(text) });
      return;
    }
    this.#finish(record, response, await this.#askTill(request, trouble ? Buffer.from(trouble.newBody) : body));
  }

  #finish(record: LineRecord, response: ServerResponse, { status, headers, body }: TillReply): void {
    // Before the answer leaves: the next request of RMS may arrive before this one is reported as closed.
    record.finishedAt = performance.now();
    if (response.destroyed) return;
    record.status = status;
    response.writeHead(status, { ...headers, 'content-length': body.length });
    response.end(body);
  }

  #askTill(request: IncomingMessage, body: Buffer): Promise<TillReply> {
    const { 'transfer-encoding': _encoding, connection: _connection, ...headers } = request.headers;
    return new Promise((resolve, reject) => {
      const outgoing = sendRequest(
        new URL(request.url ?? '/', this.#tillUrl),
        { method: request.method, headers: { ...headers, 'content-length': body.length } },
        (answer) => {
          readAll(answer).then((answerBody) => {
            const { 'transfer-encoding': _answerEncoding, connection: _answerConnection, ...kept } = answer.headers;
            resolve({ status: answer.statusCode ?? 502, headers: kept, body: answerBody });
          }, reject);
        },
      );
      outgoing.once('error', reject);
      outgoing.end(body);
    });
  }
}
