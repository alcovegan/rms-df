import { type Till, TillFailure } from '../till/till.ts';
import { type IikoAccess, IikoVisit } from './iiko-visit.ts';
import { addDays, todayIn } from './local-time.ts';
import { areSameSales, type Reports, toTillShifts } from './sales-of-shifts.ts';
import {
  lineReport,
  parseCashShifts,
  parseLineReport,
  parseShiftReport,
  type SalesPeriod,
  shiftReport,
} from './wire-format.ts';

const ANSWER_TIMEOUT_MS = 30_000;
/** Late sales and corrections still get in. iiko advises to ask for a week at most. */
const DAYS_BACK = 7;
/** Between two reports the till may sell something, three times in a row it hardly does. */
const MAX_REPORT_ATTEMPTS = 3;

export interface IikoTillOptions extends Omit<IikoAccess, 'answerTimeoutMs'> {
  /** Of the place where the till stands, for example `Europe/Moscow`. */
  readonly timeZone: string;
  readonly answerTimeoutMs?: number;
}

async function readReports(visit: IikoVisit, period: SalesPeriod): Promise<Reports> {
  const ask = (json: string) => visit.ask({ method: 'POST', path: '/resto/api/v2/reports/olap', json }, 'report of sales');
  for (let attempt = 1; attempt <= MAX_REPORT_ATTEMPTS; attempt += 1) {
    const shiftRows = parseShiftReport(await ask(shiftReport(period)));
    const lineRows = parseLineReport(await ask(lineReport(period)));
    if (areSameSales(shiftRows, lineRows)) return { shiftRows, lineRows };
  }
  throw new TillFailure('till_answer_wrong', 'the report by shift and the report by dish do not agree');
}

/** iiko as a till of RMS, over iikoServer API: docs/research/iiko-wire-format.md. */
export function createIikoTill({ timeZone, answerTimeoutMs = ANSWER_TIMEOUT_MS, ...access }: IikoTillOptions): Till {
  return {
    readRecentShifts: (options) =>
      IikoVisit.make({ ...access, answerTimeoutMs }, options, async (visit) => {
        const today = todayIn(timeZone);
        const firstDay = addDays(today, -DAYS_BACK);
        const query = new URLSearchParams({ openDateFrom: firstDay, openDateTo: today, status: 'ANY' });
        const path = `/resto/api/v2/cashshifts/list?${query.toString()}`;
        const shifts = parseCashShifts(await visit.ask({ method: 'GET', path }, 'list of shifts'));
        if (shifts.length === 0) return [];
        // The accounting day of a shift may be the day before its opening or the day after it. The end is outside.
        const reports = await readReports(visit, { from: addDays(firstDay, -1), to: addDays(today, 2) });
        return toTillShifts(shifts, reports, timeZone);
      }),
  };
}
