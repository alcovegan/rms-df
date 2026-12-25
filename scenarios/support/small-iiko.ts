import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

import { type Mapping, mappingOf, parseObject, textOf } from './json.js';
import { sha1, type TillAccess, type TrainingLine, type TrainingShift } from './training-till.js';

const LOOPBACK = '127.0.0.1';
const DAY_MS = 24 * 3_600_000;
/** Sums and quantities are counted in millionths, so the exact ones stay exact. */
const DECIMAL_PLACES = 6;
const MONEY_PLACES = 2;
const WEIGHT_PLACES = 3;
const MAX_REPORT_DAYS = 31;
/** The smallest step between two numbers of JavaScript near one. */
const TAIL = Number.EPSILON;

const GROUPS = ['OpenDate.Typed', 'SessionNum', 'OrderNum', 'CloseTime', 'DishCode', 'DishName'];
const AGGREGATES = ['UniqOrderId', 'DishAmountInt', 'DishDiscountSumInt'];

/** A shift with what a real iiko might do to it and the training till never does. */
export interface IikoShift extends Omit<TrainingShift, 'number'> {
  /** Null: sales without a shift. */
  readonly number: number | null;
  /** What the list says about the money. The sum of the receipts, unless told otherwise. */
  readonly payOrders?: number;
  /** Its sales are in the report, but the list does not know it. */
  readonly isUnlisted?: boolean;
  /** The list knows it, but its sales are missing in the report. */
  readonly hasLostSales?: boolean;
  /** Added to the first line where the report names dishes, so it does not agree with the report without them. */
  readonly disagreement?: string;
  /** The report leaves the times of its receipts empty. */
  readonly hasNoCloseTimes?: boolean;
  /** The list does not say where the till works. */
  readonly hasNoPointOfSale?: boolean;
}

export interface IikoHabits {
  readonly places: number;
  readonly responseDelayMs: number;
  /** Every number of a report is rounded on its own: kopecks and grams. */
  readonly roundsEveryNumber: boolean;
  /** Numbers end differently every time, 0.30000000000000004, and the rows change their order. */
  readonly hasTails: boolean;
}
const USUAL_HABITS: IikoHabits = { places: 1, responseDelayMs: 0, roundsEveryNumber: false, hasTails: false };

/** One question about data, with the first and the last day that it covers. */
export interface Question {
  readonly errand: 'shifts' | 'sales';
  /** Counts the logins: questions with the same number belong to one poll. */
  readonly visit: number;
  readonly firstDay: string;
  readonly lastDay: string;
  /** Everything that a report is grouped by or adds up. */
  readonly fields?: readonly string[];
}

export function daysCovered({ firstDay, lastDay }: Question): number {
  return (Date.parse(lastDay) - Date.parse(firstDay)) / DAY_MS + 1;
}

interface Answer {
  readonly status: number;
  readonly text: string;
  readonly contentType?: string;
  readonly cookie?: string;
}

function toMillionths(text: string): bigint {
  const [, sign = '', whole = '', fraction = ''] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text) ?? [];
  if (whole === '') throw new Error(`Expected a decimal number as text, got "${text}"`);
  return BigInt(`${sign}${whole}${fraction.padEnd(DECIMAL_PLACES, '0').slice(0, DECIMAL_PLACES)}`);
}

function toNumber(millionths: bigint): number {
  return Number(millionths) / 10 ** DECIMAL_PLACES;
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function sumOf(lines: readonly TrainingLine[]): bigint {
  return lines.reduce((sum, line) => sum + toMillionths(line.sum), 0n);
}

interface Group {
  readonly key: Mapping;
  readonly receipts: Set<string>;
  quantity: bigint;
  sum: bigint;
}

/**
 * A small iiko inside the scenario: the documented format of docs/research/iiko-wire-format.md with the habits that the
 * training till does not have. It also remembers what period every question was about. It knows neither RMS nor the
 * training till.
 */
export class SmallIiko {
  readonly url: string;
  readonly questions: Question[] = [];
  readonly #port: number;
  readonly #access: TillAccess;
  readonly #server: Server;
  readonly #tokens = new Map<string, string>();
  #shifts: readonly IikoShift[] = [];
  #habits = USUAL_HABITS;
  #visits = 0;
  #reports = 0;
  /** Questions about data wait for each other. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(port: number, access: TillAccess) {
    this.#port = port;
    this.#access = access;
    this.url = `http://${LOOPBACK}:${port}`;
    this.#server = createServer((request, response) => {
      this.#answer(request).then(
        ({ status, text, contentType = 'text/plain;charset=utf-8', cookie }) => {
          response.writeHead(status, { 'content-type': contentType, ...(cookie === undefined ? {} : { 'set-cookie': cookie }) });
          response.end(text);
        },
        (error: unknown) => {
          response.writeHead(500, { 'content-type': 'text/plain' });
          response.end(String(error));
        },
      );
    });
  }

  /** How many logins it has accepted. */
  get visits(): number {
    return this.#visits;
  }

  async open(): Promise<void> {
    this.#server.listen(this.#port, LOOPBACK);
    await once(this.#server, 'listening');
  }

  async close(): Promise<void> {
    if (!this.#server.listening) return;
    this.#server.close();
    this.#server.closeAllConnections();
    await once(this.#server, 'close');
  }

  /** Replaces all shifts. */
  put(...shifts: readonly IikoShift[]): void {
    this.#shifts = shifts;
  }

  behave(habits: Partial<IikoHabits>): void {
    this.#habits = { ...this.#habits, ...habits };
  }

  /** No shifts, usual habits, no questions. Places that are taken stay taken. */
  reset(): void {
    this.#shifts = [];
    this.#habits = USUAL_HABITS;
    this.questions.length = 0;
  }

  async #answer(request: IncomingMessage): Promise<Answer> {
    const url = new URL(request.url ?? '/', this.url);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    if (url.pathname === '/resto/api/auth') return this.#logIn(request.method ?? '', body);

    const token = /(?:^|;\s*)key=([^;]*)/.exec(request.headers.cookie ?? '')?.[1] ?? '';
    if (!this.#tokens.has(token)) return { status: 401, text: 'Token is expired or invalid' };
    if (url.pathname === '/resto/api/logout') {
      this.#tokens.delete(token);
      return { status: 200, text: `Connection released: ${token}`, cookie: 'key=; Max-Age=0' };
    }
    const visit = this.#visits;
    const work = this.#queue.then(async () => {
      await sleep(this.#habits.responseDelayMs);
      if (url.pathname === '/resto/api/v2/cashshifts/list') return this.#list(url.searchParams, visit);
      if (url.pathname === '/resto/api/v2/reports/olap') return this.#report(parseObject(body), visit);
      return { status: 404, text: 'Not found' };
    });
    this.#queue = work.catch(() => undefined);
    return work;
  }

  #logIn(method: string, body: string): Answer {
    const form = new URLSearchParams(body);
    const { login, password } = this.#access;
    if (method !== 'POST' || form.get('login') !== login || form.get('pass') !== sha1(password)) {
      return { status: 401, text: 'Неверный логин или пароль' };
    }
    const requestId = form.get('licenseRequestId') ?? randomUUID();
    const [known] = [...this.#tokens].find(([, owner]) => owner === requestId) ?? [];
    if (known === undefined && this.#tokens.size >= this.#habits.places) {
      return { status: 403, text: 'License enhancement is required: no connections available for module 28008806' };
    }
    const token = known ?? randomUUID();
    this.#tokens.set(token, requestId);
    this.#visits += 1;
    return { status: 200, text: token, cookie: `key=${token}; Path=/` };
  }

  #list(query: URLSearchParams, visit: number): Answer {
    const [firstDay, lastDay, status] = ['openDateFrom', 'openDateTo', 'status'].map((name) => query.get(name));
    if (!firstDay || !lastDay || !status) return { status: 400, text: "Argument for @NotNull parameter 'status' must not be null" };
    this.questions.push({ errand: 'shifts', visit, firstDay, lastDay });
    const rows = this.#shifts
      .filter(({ isUnlisted }) => isUnlisted !== true)
      .filter(({ openedAt }) => openedAt.slice(0, 10) >= firstDay && openedAt.slice(0, 10) <= lastDay)
      .filter(({ closedAt }) => status === 'ANY' || (status === 'OPEN') === (closedAt === null))
      .map((shift) => {
        const payOrders = shift.payOrders ?? toNumber(sumOf(shift.receipts.flatMap(({ lines }) => lines)));
        const id = sha1(`${shift.openedAt} ${shift.number}`).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');
        return {
          id, sessionNumber: shift.number, fiscalNumber: null, cashRegNumber: 1, cashRegSerial: null,
          openDate: shift.openedAt, closeDate: shift.closedAt, acceptDate: null, managerId: id, responsibleUser: id,
          sessionStartCash: 0, payOrders, sumWriteoffOrders: 0, salesCash: payOrders, salesCredit: 0, salesCard: 0,
          payIn: 0, payOut: 0, payIncome: 0, cashRemain: 0, cashDiff: 0,
          sessionStatus: shift.closedAt === null ? 'OPEN' : 'UNACCEPTED', conception: null, pointOfSale: shift.hasNoPointOfSale === true ? null : (shift.pointOfSale ?? id),
        }; // prettier-ignore
      });
    return { status: 200, text: JSON.stringify(rows), contentType: 'application/json' };
  }

  #report(body: Mapping, visit: number): Answer {
    const groupBy = textList(body['groupByRowFields']);
    const aggregates = textList(body['aggregateFields']);
    const filters = mappingOf(body['filters']);
    const period = mappingOf(filters['OpenDate.Typed']);
    const [from, to] = [textOf(period['from']).slice(0, 10), textOf(period['to']).slice(0, 10)];
    const isUnknown = groupBy.some((field) => !GROUPS.includes(field)) || aggregates.some((field) => !AGGREGATES.includes(field));
    if (body['reportType'] !== 'SALES' || isUnknown || from === '' || to === '') return { status: 400, text: 'Wrong OLAP request' };
    // The end is outside of the period, unless it is asked for.
    const lastDay = period['includeHigh'] === true ? to : new Date(Date.parse(to) - DAY_MS).toISOString().slice(0, 10);
    const question: Question = { errand: 'sales', visit, firstDay: from, lastDay, fields: [...groupBy, ...aggregates] };
    this.questions.push(question);
    if (daysCovered(question) > MAX_REPORT_DAYS) return { status: 400, text: 'The period is longer than a month' };

    const numbers = mappingOf(filters['SessionNum']);
    const isWanted = ({ number, accountingDay, hasLostSales }: IikoShift): boolean => {
      if (hasLostSales === true || accountingDay < from || accountingDay > lastDay) return false;
      if (filters['SessionNum'] === undefined) return true;
      if (number === null || number < Number(numbers['from'])) return false;
      return numbers['includeHigh'] === true ? number <= Number(numbers['to']) : number < Number(numbers['to']);
    };
    const rows = this.#groupSales(this.#shifts.filter(isWanted), groupBy).map((group) => this.#toRow(group, aggregates));
    this.#reports += 1;
    if (this.#habits.hasTails && this.#reports % 2 === 0) rows.reverse();
    return { status: 200, text: JSON.stringify({ data: rows, summary: [] }), contentType: 'application/json' };
  }

  #groupSales(shifts: readonly IikoShift[], groupBy: readonly string[]): Group[] {
    const namesDishes = groupBy.includes('DishCode') || groupBy.includes('DishName');
    const groups = new Map<string, Group>();
    for (const [shiftIndex, shift] of shifts.entries()) {
      for (const [receiptIndex, { number, lines, closedAt }] of shift.receipts.entries()) {
        for (const [lineIndex, { dishCode, dishName, quantity, sum }] of lines.entries()) {
          const all: Mapping = {
            'OpenDate.Typed': shift.accountingDay,
            SessionNum: shift.number,
            OrderNum: number,
            CloseTime: shift.hasNoCloseTimes === true ? null : (closedAt ?? shift.closedAt ?? shift.openedAt),
            // The training till knows no dish without a code. A real one may.
            DishCode: dishCode === '' ? null : dishCode,
            DishName: dishName,
          };
          const key = Object.fromEntries(groupBy.map((field) => [field, all[field]]));
          const name = JSON.stringify(key);
          const group = groups.get(name) ?? { key, receipts: new Set(), quantity: 0n, sum: 0n };
          group.receipts.add(`${shiftIndex} ${receiptIndex}`);
          group.quantity += toMillionths(quantity);
          group.sum += toMillionths(sum);
          if (namesDishes && receiptIndex === 0 && lineIndex === 0) group.sum += toMillionths(shift.disagreement ?? '0');
          groups.set(name, group);
        }
      }
    }
    return [...groups.values()];
  }

  #toRow({ key, receipts, quantity, sum }: Group, aggregates: readonly string[]): Mapping {
    const shape = (millionths: bigint, places: number): number => {
      const value = toNumber(millionths);
      if (this.#habits.roundsEveryNumber) return Number(value.toFixed(places));
      return this.#habits.hasTails ? value * (1 + (this.#reports % 5) * TAIL) : value;
    };
    const all: Mapping = {
      UniqOrderId: receipts.size,
      DishAmountInt: shape(quantity, WEIGHT_PLACES),
      DishDiscountSumInt: shape(sum, MONEY_PLACES),
    };
    return { ...key, ...Object.fromEntries(aggregates.map((field) => [field, all[field]])) };
  }
}
