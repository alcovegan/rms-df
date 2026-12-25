import { add, type Amount, toJsonNumber, ZERO } from './amount.ts';
import { addDays, daysBetween, isDay } from './days.ts';
import { Refusal } from './refusal.ts';
import { closeTimeOf, type Line, type Receipt, type Shift } from './shifts.ts';
import { type Fields, isFields, isTextList } from './unknown-data.ts';

const LONGEST_PERIOD_DAYS = 31;
const DATE_FIELD = 'OpenDate.Typed';
const MIDNIGHT = /^(\d{4}-\d{2}-\d{2})(T00:00:00(\.0{1,3})?)?$/;

interface Sale {
  readonly shift: Shift;
  readonly receipt: Receipt;
  readonly line: Line;
}

type GroupValue = string | number | null;

const GROUPS = new Map<string, (sale: Sale) => GroupValue>([
  [DATE_FIELD, ({ shift }) => shift.accountingDay],
  ['SessionNum', ({ shift }) => shift.number],
  ['OrderNum', ({ receipt }) => receipt.number],
  ['CloseTime', ({ shift, receipt }) => closeTimeOf(shift, receipt)],
  ['DishCode', ({ line }) => line.dishCode],
  ['DishName', ({ line }) => line.dishName],
]);

function addUp(sales: readonly Sale[], amountOf: (line: Line) => Amount): unknown {
  return toJsonNumber(sales.reduce((total, { line }) => add(total, amountOf(line)), ZERO));
}

const AGGREGATES = new Map<string, (sales: readonly Sale[]) => unknown>([
  ['UniqOrderId', (sales) => new Set(sales.map(({ receipt }) => receipt)).size],
  ['DishAmountInt', (sales) => addUp(sales, ({ quantity }) => quantity)],
  ['DishDiscountSumInt', (sales) => addUp(sales, ({ sum }) => sum)],
]);

type Filter = (shift: Shift) => boolean;

function refuse(reason: string): never {
  throw new Refusal(400, reason);
}

function readFilter(value: unknown, field: string, type: string): Fields {
  if (!isFields(value) || value['filterType'] !== type) refuse(`Filter of ${field} must have the type ${type}`);
  return value;
}

/** The lower end is inside and the upper one outside, unless the filter says otherwise. */
function readEnds({ includeLow = true, includeHigh = false }: Fields): { low: boolean; high: boolean } {
  return { low: includeLow === true, high: includeHigh === true };
}

function filterByDay(value: unknown): Filter {
  const filter = readFilter(value, DATE_FIELD, 'DateRange');
  if (filter['periodType'] !== 'CUSTOM') refuse('Only the period CUSTOM is supported');
  const [from, to] = ['from', 'to'].map((name) => {
    const day = MIDNIGHT.exec(String(filter[name]))?.[1];
    return isDay(day) ? day : refuse(`Wrong date format: ${String(filter[name])}`);
  }) as [string, string];
  const { low, high } = readEnds(filter);
  const [first, end] = [low ? from : addDays(from, 1), high ? addDays(to, 1) : to];
  if (daysBetween(first, end) > LONGEST_PERIOD_DAYS) refuse('The period of a report must not be longer than a month');
  return ({ accountingDay }) => accountingDay >= first && accountingDay < end;
}

function filterByNumber(value: unknown): Filter {
  const filter = readFilter(value, 'SessionNum', 'Range');
  const { from, to } = filter;
  if (typeof from !== 'number' || typeof to !== 'number') refuse('Range of SessionNum needs the numbers "from" and "to"');
  const { low, high } = readEnds(filter);
  return ({ number }) => (low ? number >= from : number > from) && (high ? number <= to : number < to);
}

/** Nothing is ever deleted in this till, so the answer is the same for all shifts. */
function filterByDeletion(value: unknown, field: string): Filter {
  const type = isFields(value) && value['filterType'] === 'ExcludeValues' ? 'ExcludeValues' : 'IncludeValues';
  const { values } = readFilter(value, field, type);
  if (!isTextList(values)) refuse(`Filter of ${field} needs a list of values`);
  const isNamed = values.includes('NOT_DELETED');
  return () => (type === 'IncludeValues' ? isNamed : !isNamed);
}

const FILTERS = new Map<string, (value: unknown, field: string) => Filter>([
  [DATE_FIELD, filterByDay],
  ['SessionNum', filterByNumber],
  ['DeletedWithWriteoff', filterByDeletion],
  ['OrderDeleted', filterByDeletion],
]);

function readFilters(filters: unknown): Filter[] {
  if (!isFields(filters) || !(DATE_FIELD in filters)) refuse(`A report needs a filter by ${DATE_FIELD}`);
  return Object.entries(filters).map(([field, value]) => {
    const read = FILTERS.get(field) ?? refuse(`Unknown OLAP field ${field}`);
    return read(value, field);
  });
}

function readFields<T>(names: unknown, known: ReadonlyMap<string, T>): (readonly [string, T])[] {
  if (!isTextList(names)) refuse('Fields of a report must be a list of names');
  return names.map((name) => [name, known.get(name) ?? refuse(`Unknown OLAP field ${name}`)] as const);
}

/** An empty value goes first. All values of one field have the same type. */
function compare(one: GroupValue | undefined, other: GroupValue | undefined): number {
  if (one === other) return 0;
  return (one ?? '') < (other ?? '') ? -1 : 1;
}

/** By the first field, then by the second one and so on. */
function compareLists(one: readonly GroupValue[], other: readonly GroupValue[]): number {
  return one.map((value, index) => compare(value, other[index])).find((order) => order !== 0) ?? 0;
}

/** `POST /resto/api/v2/reports/olap`. */
export function reportSales(shifts: readonly Shift[], question: unknown): unknown {
  if (!isFields(question)) refuse('The body of a report must be an object');
  if (question['reportType'] !== 'SALES') refuse(`Unknown type of report ${String(question['reportType'])}`);
  if (![undefined, null, false, 'false'].some((off) => off === question['buildSummary'])) refuse('Totals are not supported');
  const columns = question['groupByColFields'] ?? [];
  if (!isTextList(columns) || columns.length > 0) refuse('Groups in columns are not supported');
  const groups = readFields(question['groupByRowFields'], GROUPS);
  const aggregates = readFields(question['aggregateFields'], AGGREGATES);
  const filters = readFilters(question['filters']);

  const sales = shifts
    .filter((shift) => filters.every((isWanted) => isWanted(shift)))
    .flatMap((shift) => shift.receipts.flatMap((receipt) => receipt.lines.map((line): Sale => ({ shift, receipt, line }))));
  const groupsOfSale = (sale: Sale) => groups.map(([, valueOf]) => valueOf(sale));
  const rows = [...Map.groupBy(sales, (sale) => JSON.stringify(groupsOfSale(sale))).values()]
    .map((members) => ({ members, values: members.slice(0, 1).flatMap(groupsOfSale) }))
    .toSorted((one, other) => compareLists(one.values, other.values));
  const data = rows.map(({ members, values }) => {
    const cells: (readonly [string, unknown])[] = [
      ...groups.map(([name], index) => [name, values[index]] as const),
      ...aggregates.map(([name, calculate]) => [name, calculate(members)] as const),
    ];
    // iiko sorts the names, whatever the order in the question is.
    return Object.fromEntries(cells.toSorted(([one], [other]) => compare(one, other)));
  });
  return { data, summary: [] };
}
