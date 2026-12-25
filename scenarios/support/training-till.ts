import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

import { type Mapping, mappingOf, parseObjects } from './json.js';
import { waitFor } from './waiting.js';

const ANSWER_TIMEOUT_MS = 30_000;
const FIRST_POLL_TIMEOUT_MS = 20_000;
const TOKEN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** What `PUT /training/shifts` takes. Quantities and sums are decimal texts, times are local times of the till. */
export interface TrainingLine {
  readonly dishCode: string;
  readonly dishName: string;
  readonly quantity: string;
  readonly sum: string;
}
export interface TrainingReceipt {
  readonly number: number | null;
  /** Local time of the payment. By default that of the closing of the shift, or now while the shift is open. */
  readonly closedAt?: string;
  readonly lines: readonly TrainingLine[];
}
export interface TrainingShift {
  readonly number: number;
  readonly accountingDay: string;
  readonly openedAt: string;
  readonly closedAt: string | null;
  /** UUID. The training till has one of its own if none is given. */
  readonly pointOfSale?: string;
  readonly receipts: readonly TrainingReceipt[];
}

export interface TillSettings {
  readonly licensePlaces: number;
  readonly tokenLifetimeSeconds: number;
  readonly responseDelayMs: number;
  readonly salesDelaySeconds: number;
}
export const DEFAULT_TILL_SETTINGS: TillSettings = {
  licensePlaces: 1,
  tokenLifetimeSeconds: 3600,
  responseDelayMs: 0,
  salesDelaySeconds: 0,
};

export interface TillAccess {
  readonly login: string;
  readonly password: string;
}

/** The training till accepts the login that `.env.example` names: nothing else tells a person what it is. */
export function readTillAccess(directory: string): TillAccess {
  const { TILL_LOGIN: login, TILL_PASSWORD: password } = parseEnv(readFileSync(join(directory, '.env.example'), 'utf8'));
  if (!login || !password) throw new Error('.env.example must name TILL_LOGIN and TILL_PASSWORD of the training till');
  return { login, password };
}

export function sha1(text: string): string {
  return createHash('sha1').update(text, 'utf8').digest('hex');
}

export interface TillAnswer {
  readonly status: number;
  /** Without the charset. */
  readonly contentType: string;
  readonly cookies: readonly string[];
  readonly text: string;
}

export interface JournalEntry {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  /** Milliseconds since the epoch. */
  readonly startedAt: number;
  readonly finishedAt: number;
}

function toMilliseconds(value: unknown): number {
  const time = typeof value === 'number' ? value : Date.parse(String(value));
  if (!Number.isFinite(time)) throw new Error(`Expected a time in the journal of the till, got ${JSON.stringify(value)}`);
  return time;
}

export interface SalesQuestion {
  readonly groupBy: readonly string[];
  readonly aggregates: readonly string[];
  /** Accounting days, `to` is the first day outside. */
  readonly from: string;
  readonly to: string;
  readonly filters?: Mapping;
}

/** The body of an OLAP report, written as in docs/research/iiko-wire-format.md. */
export function salesReport({ groupBy, aggregates, from, to, filters }: SalesQuestion): Mapping {
  return {
    reportType: 'SALES',
    buildSummary: false,
    groupByRowFields: groupBy,
    groupByColFields: [],
    aggregateFields: aggregates,
    filters: {
      'OpenDate.Typed': {
        filterType: 'DateRange',
        periodType: 'CUSTOM',
        from: `${from}T00:00:00.000`,
        to: `${to}T00:00:00.000`,
      },
      DeletedWithWriteoff: { filterType: 'IncludeValues', values: ['NOT_DELETED'] },
      OrderDeleted: { filterType: 'IncludeValues', values: ['NOT_DELETED'] },
      ...filters,
    },
  };
}

export function rowsOf(answer: TillAnswer): Mapping[] {
  if (answer.status !== 200) throw new Error(`The till answered ${answer.status}: ${answer.text}`);
  return parseObjects(JSON.stringify(mappingOf(JSON.parse(answer.text))['data']));
}

/** The training till as a client of iiko and as a teacher (`/training/...`) see it. */
export class TrainingTill {
  readonly url: string;
  readonly access: TillAccess;

  constructor(url: string, access: TillAccess) {
    this.url = url;
    this.access = access;
  }

  async putShifts(...shifts: readonly TrainingShift[]): Promise<void> {
    await this.#control('PUT', '/training/shifts', { shifts });
  }

  /** One more receipt in the open shift of today, `POST /training/sales`. */
  async sell(sale: TrainingLine): Promise<void> {
    await this.#control('POST', '/training/sales', sale);
  }

  async closeShift(): Promise<void> {
    await this.#control('POST', '/training/close-shift');
  }

  async configure(settings: Partial<TillSettings>): Promise<void> {
    await this.#control('PUT', '/training/settings', settings);
  }

  /** No shifts, usual settings, an empty journal. Places that are taken stay taken. */
  async reset(): Promise<void> {
    await this.configure(DEFAULT_TILL_SETTINGS);
    await this.putShifts();
    await this.forgetRequests();
  }

  async requests(): Promise<JournalEntry[]> {
    return parseObjects(await this.#control('GET', '/training/requests')).map((entry) => ({
      method: String(entry['method']),
      path: String(entry['path']),
      status: Number(entry['status']),
      startedAt: toMilliseconds(entry['startedAt']),
      finishedAt: toMilliseconds(entry['finishedAt']),
    }));
  }

  async forgetRequests(): Promise<void> {
    await this.#control('DELETE', '/training/requests');
  }

  /**
   * RMS asks its till as soon as it starts and then leaves it alone for five minutes, see `QUIET_TILL`. Before that the only place could be
   * taken from under a scenario.
   */
  async waitForFirstPollOfRms(): Promise<void> {
    await waitFor('RMS has asked its till for the first time and logged out', FIRST_POLL_TIMEOUT_MS, async () =>
      (await this.requests()).some(({ path }) => path.startsWith('/resto/api/logout')) ? true : undefined,
    );
  }

  /** Any request to the iiko side. */
  async ask(method: string, path: string, { token, form, json }: AskOptions = {}): Promise<TillAnswer> {
    const headers: Record<string, string> = {};
    if (token !== undefined) headers['cookie'] = `key=${token}`;
    if (json !== undefined) headers['content-type'] = 'Application/json; charset=utf-8';
    if (form !== undefined) headers['content-type'] = 'application/x-www-form-urlencoded';
    const response = await fetch(`${this.url}${path}`, {
      method,
      headers,
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
      ...(json === undefined ? {} : { body: JSON.stringify(json) }),
      ...(form === undefined ? {} : { body: new URLSearchParams(form).toString() }),
    });
    return {
      status: response.status,
      contentType: (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '',
      cookies: response.headers.getSetCookie(),
      text: await response.text(),
    };
  }

  /** Every call asks for a place of its own, unless it repeats a `requestId`. */
  logIn({ login = this.access.login, password = this.access.password, requestId = randomUUID() as string } = {}) {
    return this.ask('POST', '/resto/api/auth', { form: { login, pass: sha1(password), licenseRequestId: requestId } });
  }

  /** Returns the token, or undefined if all places are taken. */
  async tryToTakePlace(requestId?: string): Promise<string | undefined> {
    const answer = await this.logIn(requestId === undefined ? {} : { requestId });
    if (answer.status === 403) return undefined;
    const token = answer.text;
    if (answer.status !== 200 || !TOKEN.test(token)) {
      throw new Error(`Expected a token as plain text, the till answered ${answer.status}: ${answer.text}`);
    }
    return token;
  }

  async takePlace(requestId?: string): Promise<string> {
    const token = await this.tryToTakePlace(requestId);
    if (token === undefined) throw new Error('The till has no free place for the scenario');
    return token;
  }

  logOut(token: string, method: 'GET' | 'POST' = 'POST'): Promise<TillAnswer> {
    return this.ask(method, '/resto/api/logout', { token });
  }

  /** Takes a place for the time of the action. */
  async withPlace<T>(action: (token: string) => Promise<T>): Promise<T> {
    const token = await this.takePlace();
    try {
      return await action(token);
    } finally {
      await this.logOut(token);
    }
  }

  listShifts(token: string, from: string, to: string, status = 'ANY'): Promise<TillAnswer> {
    const query = new URLSearchParams({ openDateFrom: from, openDateTo: to, status });
    return this.ask('GET', `/resto/api/v2/cashshifts/list?${query.toString()}`, { token });
  }

  reportSales(token: string, body: Mapping): Promise<TillAnswer> {
    return this.ask('POST', '/resto/api/v2/reports/olap', { token, json: body });
  }

  async #control(method: string, path: string, body?: unknown): Promise<string> {
    const response = await fetch(`${this.url}${path}`, {
      method,
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`The training till answered ${response.status} to ${method} ${path}: ${text}`);
    return text;
  }
}

interface AskOptions {
  readonly token?: string;
  readonly form?: Readonly<Record<string, string>>;
  readonly json?: unknown;
}
