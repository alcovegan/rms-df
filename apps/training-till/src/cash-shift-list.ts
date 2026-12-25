import { toJsonNumber } from './amount.ts';
import { isDay } from './days.ts';
import { Refusal } from './refusal.ts';
import { idOf, type Shift, totalOf } from './shifts.ts';

const CASHIER = '173f155b-48e5-4da0-a9e7-3caa58cfa9d0';
/** Where the till works unless a shift says otherwise. */
const POINT_OF_SALE = '1b17ee6b-c499-4916-9347-fe854d3067b4';

const isOpen = ({ closedAt }: Shift): boolean => closedAt === null;
const isClosed = (shift: Shift): boolean => !isOpen(shift);

/** Nobody accepts shifts in this till, so every closed one is waiting for that. */
const STATUSES = new Map<string | null, (shift: Shift) => boolean>([
  ['ANY', () => true],
  ['OPEN', isOpen],
  ['CLOSED', isClosed],
  ['UNACCEPTED', isClosed],
  ['ACCEPTED', () => false],
  ['HASWARNINGS', () => false],
]);

/** iiko would answer them. Passed over in silence, they would look as if they worked. */
const UNSUPPORTED_FILTERS = ['departmentId', 'groupId', 'revisionFrom'];

function readDay(query: URLSearchParams, name: string): string {
  const day = query.get(name);
  if (!isDay(day)) throw new Refusal(400, `Wrong date format: ${day ?? ''}`);
  return day;
}

function describe(shift: Shift): Readonly<Record<string, unknown>> {
  const total = toJsonNumber(totalOf(shift));
  return {
    id: idOf(shift),
    sessionNumber: shift.number,
    fiscalNumber: shift.number,
    cashRegNumber: 1,
    // The space at the end is in the documentation too.
    cashRegSerial: '115744 ',
    openDate: shift.openedAt,
    closeDate: shift.closedAt,
    acceptDate: null,
    managerId: CASHIER,
    responsibleUser: CASHIER,
    sessionStartCash: 0,
    payOrders: total,
    sumWriteoffOrders: 0,
    salesCash: 0,
    salesCredit: 0,
    salesCard: total,
    payIn: 0,
    payOut: 0,
    payIncome: 0,
    cashRemain: 0,
    cashDiff: 0,
    sessionStatus: isOpen(shift) ? 'OPEN' : 'UNACCEPTED',
    conception: null,
    pointOfSale: shift.pointOfSale ?? POINT_OF_SALE,
  };
}

/** `GET /resto/api/v2/cashshifts/list`. */
export function listCashShifts(shifts: readonly Shift[], query: URLSearchParams): unknown {
  const unsupported = UNSUPPORTED_FILTERS.find((name) => query.has(name));
  if (unsupported !== undefined) throw new Refusal(400, `The training till cannot filter by ${unsupported}`);
  const from = readDay(query, 'openDateFrom');
  const to = readDay(query, 'openDateTo');
  const status = query.get('status');
  const hasStatus = STATUSES.get(status);
  if (!hasStatus) throw new Refusal(400, `Wrong status of a cash shift: ${status ?? ''}`);
  return shifts
    .filter(({ openedAt }) => openedAt.slice(0, from.length) >= from && openedAt.slice(0, to.length) <= to)
    .filter(hasStatus)
    .map(describe);
}
