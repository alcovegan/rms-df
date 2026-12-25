import { z } from 'zod';

import { TillFailure } from '../till/till.ts';
import { JsonNumber, parseExactJson } from './exact-json.ts';

/*
 * What RMS reads from the answers of iiko, see docs/research/iiko-wire-format.md. The rest is ignored. Whatever does not
 * fit is refused as a whole: a guess about a sum is worse than a sum that comes later.
 */

/** iiko adds up in binary numbers, so a sum may come as 0.30000000000000004. The tail depends on the order of the rows. */
const MEANINGFUL_PLACES = 9;
/** What an `integer` of PostgreSQL holds. */
const MAX_INTEGER = 2_147_483_647;
const MAX_QUOTED_LENGTH = 200;

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?$/;

const exactDecimal = z.instanceof(JsonNumber).transform(({ value }, context) => {
  if (value !== undefined) return value.roundedTo(MEANINGFUL_PLACES);
  context.addIssue('the number is too large');
  return z.NEVER;
});
const integer = exactDecimal
  .transform((value) => Number(value.toString()))
  .pipe(z.int().min(-MAX_INTEGER).max(MAX_INTEGER));
/**
 * PostgreSQL keeps any text except one with a zero byte. Half of a cut emoji it would keep as another sign, and at the next
 * visit the dish would look renamed.
 */
const text = z
  .string()
  .refine((value) => !value.includes('\0'), 'a zero byte')
  .transform((value) => value.toWellFormed());
const day = z.iso.date();
/** The day itself is checked too: there is no February 30. */
const localTime = z.string().regex(LOCAL_TIME).refine((value) => day.safeParse(value.slice(0, 10)).success, 'no such day');

const cashShiftsSchema = z
  .array(
    z.object({
      // Not `z.uuid()`: ids of iiko do not always follow the versions of the standard.
      id: z.guid(),
      sessionNumber: integer,
      openDate: localTime,
      closeDate: localTime.nullish(),
      payOrders: exactDecimal.nullish(),
      pointOfSale: z.guid().nullish(),
    }),
  )
  .refine((shifts) => new Set(shifts.map(({ id }) => id)).size === shifts.length, 'one shift comes twice');

const salesGroup = {
  'OpenDate.Typed': day,
  // Whether iiko has sales outside of any shift is not documented. One such row must not stop the others.
  SessionNum: integer.nullish(),
  DishAmountInt: exactDecimal,
  DishDiscountSumInt: exactDecimal,
};
const reportOf = <T extends z.ZodType>(row: T) => z.object({ data: z.array(row) }).transform(({ data }) => data);
const receiptReportSchema = reportOf(
  z.object({ ...salesGroup, OrderNum: integer.nullish(), CloseTime: localTime.nullish(), UniqOrderId: integer.pipe(z.int().min(0)) }),
);
const lineReportSchema = reportOf(
  z.object({ ...salesGroup, OrderNum: integer.nullish(), DishCode: text.nullish(), DishName: text.nullish() }),
);

export type CashShift = z.infer<typeof cashShiftsSchema>[number];
/** Receipts with the same number and the same time of payment. */
export type ReceiptReportRow = z.infer<typeof receiptReportSchema>[number];
export type LineReportRow = z.infer<typeof lineReportSchema>[number];

function parse<T>(schema: z.ZodType<T>, body: string, what: string): T {
  let json: unknown;
  try {
    json = parseExactJson(body);
  } catch {
    throw new TillFailure('till_answer_wrong', `${what} is not JSON: ${body.slice(0, MAX_QUOTED_LENGTH)}`);
  }
  const { success, data, error } = schema.safeParse(json);
  if (success) return data;
  throw new TillFailure('till_answer_wrong', `${what} has another format: ${z.prettifyError(error).slice(0, MAX_QUOTED_LENGTH)}`);
}

export const parseCashShifts = (body: string): CashShift[] => parse(cashShiftsSchema, body, 'the list of shifts');
export const parseReceiptReport = (body: string): ReceiptReportRow[] => parse(receiptReportSchema, body, 'the report by receipt');
export const parseLineReport = (body: string): LineReportRow[] => parse(lineReportSchema, body, 'the report by dish');

export interface SalesPeriod {
  readonly from: string;
  /** The first day outside. */
  readonly to: string;
}

const SHIFT_FIELDS = ['OpenDate.Typed', 'SessionNum'];
const RECEIPT_FIELDS = [...SHIFT_FIELDS, 'OrderNum', 'CloseTime'];
const LINE_FIELDS = [...SHIFT_FIELDS, 'OrderNum', 'DishCode', 'DishName'];
const SUMS = ['DishAmountInt', 'DishDiscountSumInt'];

/** The question for `POST /resto/api/v2/reports/olap`. Together at most seven fields, as iiko recommends. */
function salesReport(groups: readonly string[], aggregates: readonly string[], { from, to }: SalesPeriod): string {
  return JSON.stringify({
    reportType: 'SALES',
    buildSummary: false,
    groupByRowFields: groups,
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
    },
  });
}

/**
 * Receipts can be counted only here: in the report by dish those without a number fall together. The time of payment does
 * not fit into the other report, it would be the eighth field.
 */
export const receiptReport = (period: SalesPeriod): string => salesReport(RECEIPT_FIELDS, ['UniqOrderId', ...SUMS], period);
export const lineReport = (period: SalesPeriod): string => salesReport(LINE_FIELDS, SUMS, period);
