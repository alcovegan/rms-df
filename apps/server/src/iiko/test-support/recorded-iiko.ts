import type { SaleLine, TillShift } from '../../till/till.ts';

/*
 * Answers in the format of docs/research/iiko-wire-format.md. The list of shifts is the example of iiko word for word,
 * the reports are put together from the documented fields the way its examples are written.
 */

export const TOKEN = 'b354d18c-3d3a-e1a6-c3b9-9ef7b5055318';

export const SHIFT_LIST = `[
   {
      "id":"1c81b65a-1b8a-428f-8a74-2c994a928a86",
      "sessionNumber":583,
      "fiscalNumber":1003,
      "cashRegNumber":1,
      "cashRegSerial":"115744 ",
      "openDate":"2017-02-21T09:56:32.937",
      "closeDate":"2017-02-21T22:28:18.63",
      "acceptDate":null,
      "managerId":"173f155b-48e5-4da0-a9e7-3caa58cfa9d0",
      "responsibleUser":"173f155b-48e5-4da0-a9e7-3caa58cfa9d0",
      "sessionStartCash":0,
      "payOrders":21351,
      "sumWriteoffOrders":0,
      "salesCash":9787,
      "salesCredit":0,
      "salesCard":11564,
      "payIn":2000,
      "payOut":0,
      "payIncome":-11787,
      "cashRemain":0,
      "cashDiff":-11787,
      "sessionStatus":"UNACCEPTED",
      "conception":"bd6daa35-12ce-4117-af8f-816d99720eeb",
      "pointOfSale":"1b17ee6b-c499-4916-9347-fe854d3067b4"
   },
   {
      "id":"43aab17c-ab23-4d5a-91f0-9fa39fac8612",
      "sessionNumber":145,
      "fiscalNumber":306,
      "cashRegNumber":3,
      "cashRegSerial":"115731 ",
      "openDate":"2017-02-21T10:00:51.733",
      "closeDate":"2017-02-21T23:16:59.13",
      "acceptDate":null,
      "managerId":"173f155b-48e5-4da0-a9e7-3caa58cfa9d0",
      "responsibleUser":"173f155b-48e5-4da0-a9e7-3caa58cfa9d0",
      "sessionStartCash":0,
      "payOrders":34885,
      "sumWriteoffOrders":0,
      "salesCash":0,
      "salesCredit":0,
      "salesCard":34885,
      "payIn":0,
      "payOut":0,
      "payIncome":0,
      "cashRemain":0,
      "cashDiff":0,
      "sessionStatus":"UNACCEPTED",
      "conception":"bd6daa35-12ce-4117-af8f-816d99720eeb",
      "pointOfSale":"e49cda0d-f3b1-4a8a-901e-7c44ee09c5a2"
   }
]`;

/** By shift. */
export const SHIFT_REPORT = `{
    "data": [
        { "DishAmountInt": 1, "DishDiscountSumInt": 0.1, "OpenDate.Typed": "2017-02-21", "SessionNum": 145, "UniqOrderId": 1 },
        { "DishAmountInt": 6.35, "DishDiscountSumInt": 21351.3, "OpenDate.Typed": "2017-02-21", "SessionNum": 583, "UniqOrderId": 4 }
    ],
    "summary": []
}`;

/** By receipt and dish. Two receipts without a number have become one row. */
export const LINE_REPORT = `{
    "data": [
        { "DishAmountInt": 1, "DishCode": "0012", "DishDiscountSumInt": 0.1, "DishName": "Соус", "OpenDate.Typed": "2017-02-21", "OrderNum": 1, "SessionNum": 145 },
        { "DishAmountInt": 3, "DishCode": "0012", "DishDiscountSumInt": 0.2, "DishName": "Соус", "OpenDate.Typed": "2017-02-21", "OrderNum": null, "SessionNum": 583 },
        { "DishAmountInt": 0.35, "DishCode": null, "DishDiscountSumInt": 0.1, "DishName": "Пицца ", "OpenDate.Typed": "2017-02-21", "OrderNum": 1, "SessionNum": 583 },
        { "DishAmountInt": 3, "DishCode": "0031", "DishDiscountSumInt": 21351, "DishName": "Стейк", "OpenDate.Typed": "2017-02-21", "OrderNum": 2, "SessionNum": 583 }
    ],
    "summary": []
}`;

/** The clock of the machine while the answers above were being recorded. */
export const RECORDED_AT = new Date('2017-02-22T06:00:00Z');

export interface Call {
  readonly errand: string;
  readonly query: URLSearchParams;
  readonly headers: Headers;
  readonly body: string;
}

type Answers = Readonly<Record<string, (call: Call) => Response | Promise<Response>>>;

export const text = (body: string, status = 200): Response => new Response(body, { status, headers: { 'content-type': 'text/plain' } });
export const json = (body: string): Response => new Response(body, { headers: { 'content-type': 'application/json' } });

export const LOG_IN = 'POST /resto/api/auth';
export const LOG_OUT = 'POST /resto/api/logout';
export const LIST = 'GET /resto/api/v2/cashshifts/list';
export const REPORT = 'POST /resto/api/v2/reports/olap';

export function isLineReport({ body }: Call): boolean {
  return body.includes('DishName');
}

const RECORDED: Answers = {
  [LOG_IN]: () => text(TOKEN),
  [LOG_OUT]: () => text(`Connection released: ${TOKEN}`),
  [LIST]: () => json(SHIFT_LIST),
  [REPORT]: (call) => json(isLineReport(call) ? LINE_REPORT : SHIFT_REPORT),
};

/** Takes the place of the network. Remembers what it was asked for. */
export class RecordedIiko {
  readonly calls: Call[] = [];
  readonly #answers: Answers;

  constructor(answers: Answers = {}) {
    this.#answers = { ...RECORDED, ...answers };
  }

  get errands(): string[] {
    return this.calls.map(({ errand }) => errand);
  }

  readonly request: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    init?.signal?.throwIfAborted();
    const body = typeof init?.body === 'string' ? init.body : '';
    const call: Call = {
      errand: `${init?.method ?? 'GET'} ${url.pathname}`,
      query: url.searchParams,
      headers: new Headers(init?.headers),
      body,
    };
    this.calls.push(call);
    const answer = this.#answers[call.errand];
    if (!answer) throw new Error(`Nothing is recorded for ${call.errand}`);
    const { promise: aborted, reject } = Promise.withResolvers<never>();
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error), { once: true });
    return Promise.race([answer(call), aborted]);
  };
}

/** The lines as plain texts, so that a wrong number is easy to see. */
export function linesOf({ saleLines }: TillShift): string[] {
  return saleLines.map(({ receiptNumber, dishCode, dishName, quantity, sum }: SaleLine) =>
    [receiptNumber, dishCode, dishName, quantity.toString(), sum.toString()].map(String).join(' | '),
  );
}
