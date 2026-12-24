import { type Call, isLineReport, json, LIST, RecordedIiko, REPORT } from './recorded-iiko.ts';

export interface Sale {
  /** Accounting day. */
  readonly day: string;
  readonly receipt?: number | null;
  readonly dish?: string;
  readonly quantity?: number;
  readonly sum: number;
}

export interface DifficultShift {
  /** Null for sales outside of any shift: they are in the report only. */
  readonly number: number | null;
  readonly openDate: string;
  readonly closeDate?: string | null;
  /** The sum of the sales, unless told otherwise. */
  readonly payOrders?: number | null;
  readonly sales: readonly Sale[];
  /** The sales are in the report, but the list does not know the shift. */
  readonly isUnlisted?: boolean;
}

export interface Difficulties {
  readonly shifts: readonly DifficultShift[];
  /** Every cell of a report is rounded to kopecks and grams on its own. */
  readonly roundsCells?: boolean;
  /** What the report by dish leaves out. */
  readonly losesLine?: (shift: DifficultShift, sale: Sale) => boolean;
}

interface Entry {
  readonly shift: DifficultShift;
  readonly sale: Sale;
}

interface Question {
  readonly groupByRowFields: readonly string[];
  readonly filters: { readonly 'OpenDate.Typed': { readonly from: string; readonly to: string } };
}

const DAY_LENGTH = 10;
const dayPart = (moment: string): string => moment.slice(0, DAY_LENGTH);

export function idOf({ number, openDate }: DifficultShift): string {
  const digits = `${number ?? 0}${openDate.replaceAll(/\D/g, '')}`.padStart(32, '0').slice(-32);
  return digits.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

/**
 * iiko as its documents allow it to be, which is less convenient than our training till: another order of the rows at every
 * question, sums added up in binary numbers in that order, cells rounded on their own, rows that belong to no shift.
 */
export class DifficultIiko extends RecordedIiko {
  readonly #turns: { count: number };

  constructor({ shifts, roundsCells = false, losesLine = () => false }: Difficulties) {
    const turns = { count: 0 };
    const cell = (value: number, places: number) => (roundsCells ? Number(value.toFixed(places)) : value);
    /** Every question gets its own order, the same one in every run of the test. */
    const inAnotherOrder = <T>(items: readonly T[]): T[] => {
      const start = turns.count % Math.max(items.length, 1);
      const turned = [...items.slice(start), ...items.slice(0, start)];
      return turns.count % 2 === 0 ? turned : turned.toReversed();
    };

    const list = ({ query }: Call) => {
      turns.count += 1;
      const [from, to] = [query.get('openDateFrom') ?? '', query.get('openDateTo') ?? ''];
      const found = shifts.filter(({ openDate, isUnlisted }) => !isUnlisted && dayPart(openDate) >= from && dayPart(openDate) <= to);
      return json(
        JSON.stringify(
          inAnotherOrder(found).map((shift) => ({
            id: idOf(shift),
            sessionNumber: shift.number,
            openDate: shift.openDate,
            closeDate: shift.closeDate ?? null,
            payOrders: shift.payOrders === undefined ? shift.sales.reduce((sum, sale) => sum + sale.sum, 0) : shift.payOrders,
          })),
        ),
      );
    };

    const report = (call: Call) => {
      turns.count += 1;
      const { groupByRowFields, filters } = JSON.parse(call.body) as Question;
      const { from, to } = filters['OpenDate.Typed'];
      const entries = shifts
        .flatMap((shift) => shift.sales.map((sale): Entry => ({ shift, sale })))
        .filter(({ sale }) => sale.day >= dayPart(from) && sale.day < dayPart(to))
        .filter(({ shift, sale }) => !isLineReport(call) || !losesLine(shift, sale));
      const groupOf = ({ shift, sale }: Entry) => {
        const all: Readonly<Record<string, unknown>> = {
          'OpenDate.Typed': sale.day,
          SessionNum: shift.number,
          OrderNum: sale.receipt ?? null,
          DishCode: sale.dish ?? 'Чай',
          DishName: sale.dish ?? 'Чай',
        };
        return Object.fromEntries(groupByRowFields.map((field) => [field, all[field]]));
      };
      const groups = Map.groupBy(inAnotherOrder(entries), (entry) => JSON.stringify(groupOf(entry)));
      const data = [...groups].map(([group, members]) => ({
        ...(JSON.parse(group) as object),
        UniqOrderId: new Set(members.map(({ sale }) => sale.receipt ?? sale)).size,
        DishAmountInt: cell(members.reduce((total, { sale }) => total + (sale.quantity ?? 1), 0), 3),
        DishDiscountSumInt: cell(members.reduce((total, { sale }) => total + sale.sum, 0), 2),
      }));
      return json(JSON.stringify({ data, summary: [] }));
    };

    super({ [LIST]: list, [REPORT]: report });
    this.#turns = turns;
  }

  /** How many questions about data were asked. */
  get questions(): number {
    return this.#turns.count;
  }
}
