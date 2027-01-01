import { type Mapping, mappingOf, parseObjects } from './json.js';
import { readerHeaders } from './sessions.js';
import { requestStatus, type StatusAnswer } from './status-api.js';
import { waitFor } from './waiting.js';

/** The till is asked every second in the scenarios, the rest is for a slow machine. */
export const EXCHANGE_TIMEOUT_MS = 20_000;

export const EXCHANGE_STATES = [
  'waiting',
  'ok',
  'no_free_place',
  'login_refused',
  'till_unavailable',
  'till_answer_wrong',
  'not_saved',
] as const;
export type ExchangeState = (typeof EXCHANGE_STATES)[number];

export interface ExchangeReport {
  readonly state: ExchangeState;
  readonly lastSuccessAt: string | null;
  readonly nextAttemptAt: string | null;
}

export interface ShownShift {
  readonly id: string;
  readonly number: number;
  /** Null until the first sale of the shift arrives. */
  readonly accountingDay: string | null;
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly receiptCount: number;
  readonly total: string;
}

export interface ShiftsReport {
  readonly exchange: ExchangeReport;
  readonly shifts: readonly ShownShift[];
}

const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Reader<T> = (value: unknown) => value is T;
const isText: Reader<string> = (value) => typeof value === 'string';
const isWhole: Reader<number> = (value): value is number => Number.isInteger(value);
const isDay: Reader<string> = (value): value is string => isText(value) && DAY.test(value);
const isDayOrNull: Reader<string | null> = (value): value is string | null => value === null || isDay(value);
const isTime: Reader<string> = (value): value is string => isText(value) && UTC_TIME.test(value);
const isTimeOrNull: Reader<string | null> = (value): value is string | null => value === null || isTime(value);
const isState: Reader<ExchangeState> = (value): value is ExchangeState =>
  EXCHANGE_STATES.some((state) => state === value);

function read<T>(source: Mapping, name: string, isRight: Reader<T>): T {
  const value = source[name];
  if (!isRight(value)) throw new Error(`Wrong "${name}" in ${JSON.stringify(source)} of /api/shifts`);
  return value;
}

function readShift(source: Mapping): ShownShift {
  return {
    id: read(source, 'id', isText),
    number: read(source, 'number', isWhole),
    accountingDay: read(source, 'accountingDay', isDayOrNull),
    openedAt: read(source, 'openedAt', isTime),
    closedAt: read(source, 'closedAt', isTimeOrNull),
    receiptCount: read(source, 'receiptCount', isWhole),
    total: read(source, 'total', isText),
  };
}

/** `GET /api/shifts` of one system. */
export class ShiftsApi {
  readonly url: string;

  constructor(serverPort: number) {
    this.url = `http://127.0.0.1:${serverPort}/api/shifts`;
  }

  /** Whatever the server says, also a refusal. */
  async request(): Promise<StatusAnswer> {
    return requestStatus(this.url, { headers: await readerHeaders(this.url) });
  }

  async read(): Promise<ShiftsReport> {
    const { status, body } = await this.request();
    if (status !== 200) throw new Error(`${this.url} answered ${status}: ${JSON.stringify(body)}`);
    const report = mappingOf(body);
    const exchange = mappingOf(report['exchange']);
    return {
      exchange: {
        state: read(exchange, 'state', isState),
        lastSuccessAt: read(exchange, 'lastSuccessAt', isTimeOrNull),
        nextAttemptAt: read(exchange, 'nextAttemptAt', isTimeOrNull),
      },
      shifts: parseObjects(JSON.stringify(report['shifts'] ?? null)).map(readShift),
    };
  }

  /** The shifts with this number: it repeats, so there may be several of them. */
  async shiftsWithNumber(number: number): Promise<ShownShift[]> {
    return (await this.read()).shifts.filter((shift) => shift.number === number);
  }

  async waitForShift(
    number: number,
    description = 'is loaded',
    isExpected: (shift: ShownShift) => boolean = () => true,
  ): Promise<ShownShift> {
    let last: ShownShift[] = [];
    return waitFor(`shift ${number} ${description}`, EXCHANGE_TIMEOUT_MS, async () => {
      last = await this.shiftsWithNumber(number);
      return last.find(isExpected);
    }).catch((error: unknown) => {
      throw new Error(`Shift ${number} never ${description}. The last answer: ${JSON.stringify(last)}`, { cause: error });
    });
  }

  async waitForState(
    states: ExchangeState | readonly ExchangeState[],
    timeoutMs = EXCHANGE_TIMEOUT_MS,
  ): Promise<ExchangeReport> {
    const expected = [states].flat();
    let last: ExchangeReport | undefined;
    return waitFor(`the exchange is ${expected.join(' or ')}`, timeoutMs, async () => {
      last = (await this.read()).exchange;
      return expected.includes(last.state) ? last : undefined;
    }).catch((error: unknown) => {
      throw new Error(`The exchange never was ${expected.join(' or ')}: ${JSON.stringify(last)}`, { cause: error });
    });
  }

  /**
   * Costs are calculated right after a shift is saved. Until then something is still going to be written. A shift that
   * says nothing about its cost has nothing to wait for.
   */
  async waitUntilCalculated(): Promise<void> {
    await waitFor('the costs of all shifts are calculated', EXCHANGE_TIMEOUT_MS, async () => {
      const { status, body } = await this.request();
      if (status !== 200) return undefined;
      const states = parseObjects(JSON.stringify(mappingOf(body)['shifts'] ?? [])).map(({ costing }) => mappingOf(costing)['state']);
      return states.includes('calculating') ? undefined : true;
    });
  }

  /** Waits until RMS has asked the till successfully, beginning not earlier than now. */
  async waitForSuccesses(count = 1): Promise<void> {
    let previous = (await this.read()).exchange.lastSuccessAt;
    // The one that may be on its way now has begun too early, so it does not count.
    for (let index = 0; index <= count; index += 1) {
      previous = await waitFor('RMS asks the till once more and succeeds', EXCHANGE_TIMEOUT_MS, async () => {
        const { state, lastSuccessAt } = (await this.read()).exchange;
        return state === 'ok' && lastSuccessAt !== null && lastSuccessAt !== previous ? lastSuccessAt : undefined;
      });
    }
  }
}
