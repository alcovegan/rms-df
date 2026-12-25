import type { Leftover, Till, TillShift } from '../till/till.ts';
import { type IikoAccess, IikoVisit } from './iiko-visit.ts';
import { isOpenedIn, listedDays, type Period, periodsOf, reportedDays } from './periods.ts';
import { type Joined, joinSales } from './sales-of-shifts.ts';
import { type CashShift, lineReport, parseCashShifts, parseLineReport, parseReceiptReport, receiptReport } from './wire-format.ts';

const ANSWER_TIMEOUT_MS = 30_000;
/** Between two reports the till may sell something, three times in a row it hardly does. */
const MAX_REPORT_ATTEMPTS = 3;

export interface IikoTillOptions extends Omit<IikoAccess, 'answerTimeoutMs'> {
  /** Of the place where the till stands, for example `Europe/Moscow`. */
  readonly timeZone: string;
  readonly answerTimeoutMs?: number;
}

async function readList(visit: IikoVisit, { from, to }: Period): Promise<CashShift[]> {
  const query = new URLSearchParams({ openDateFrom: from, openDateTo: to, status: 'ANY' });
  const path = `/resto/api/v2/cashshifts/list?${query.toString()}`;
  return parseCashShifts(await visit.ask({ method: 'GET', path }, 'list of shifts'));
}

/** Only the shifts opened in the period. Their neighbours are read to tell the sales apart. */
async function readPeriod(visit: IikoVisit, period: Period, timeZone: string): Promise<Joined> {
  const listed = await readList(visit, listedDays(period, timeZone));
  if (!listed.some((shift) => isOpenedIn(shift, period))) return { shifts: [], leftovers: [] };

  const days = reportedDays(period);
  const ask = (json: string) => visit.ask({ method: 'POST', path: '/resto/api/v2/reports/olap', json }, 'report of sales');
  for (let attempt = 1; ; attempt += 1) {
    const receiptRows = parseReceiptReport(await ask(receiptReport(days)));
    const lineRows = parseLineReport(await ask(lineReport(days)));
    const { shifts: all, leftovers } = joinSales(listed, { receiptRows, lineRows }, timeZone);
    const shifts = all.filter(({ source }) => isOpenedIn(source, period));
    if (attempt === MAX_REPORT_ATTEMPTS || shifts.every(({ isConsistent }) => isConsistent)) return { shifts, leftovers };
  }
}

/** iiko as a till of RMS, over iikoServer API: docs/research/iiko-wire-format.md. */
export function createIikoTill({ timeZone, answerTimeoutMs = ANSWER_TIMEOUT_MS, ...access }: IikoTillOptions): Till {
  return {
    readShifts: ({ since, openShifts, ...options }) =>
      IikoVisit.make({ ...access, answerTimeoutMs }, options, async (visit) => {
        const shifts: TillShift[] = [];
        const refusedShifts: number[] = [];
        // Questions meet on their first and last days, so the same leftover may be seen twice.
        const leftovers = new Map<string, Leftover>();
        for (const period of periodsOf(since, openShifts, timeZone)) {
          const joined = await readPeriod(visit, period, timeZone);
          for (const { shift, isConsistent } of joined.shifts) {
            if (isConsistent) shifts.push(shift);
            else refusedShifts.push(shift.number);
          }
          for (const leftover of joined.leftovers) leftovers.set(`${leftover.accountingDay} ${leftover.shiftNumber}`, leftover);
        }
        return { shifts, refusedShifts, leftovers: [...leftovers.values()] };
      }),
  };
}
