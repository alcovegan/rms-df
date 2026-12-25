import { decimal, sumOf } from '@rms/domain';
import { desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import { auditLog, saleLines, shifts, shiftVersions, tillExchange } from '../database/schema.ts';
import type { Costing } from '../sales/shift-details.ts';
import type { ShiftStore } from './exchange.ts';
import { chooseChange, type StoredVersion } from './shift-change.ts';
import { completeWith, type ShiftContent } from './shift-content.ts';
import type { TillShift } from './till.ts';

/** One statement of PostgreSQL takes 65 535 values, a line has eight of them. */
const LINES_PER_INSERT = 5_000;

interface CurrentVersion extends StoredVersion {
  readonly shiftId: string;
  readonly versionId: string;
  readonly total: string;
}

/** The last version of every shift: the one in force. */
export function lastVersions(database: NodePgDatabase) {
  return database
    .selectDistinctOn([shiftVersions.shiftId])
    .from(shiftVersions)
    .orderBy(shiftVersions.shiftId, desc(shiftVersions.version))
    .as('last_versions');
}

/** A shift as people see it: its last version. */
export interface LoadedShift {
  readonly id: string;
  readonly number: number;
  readonly accountingDay: string | null;
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly receiptCount: number;
  /** Exact, as text. */
  readonly total: string;
  /** What the sales cost. The till knows nothing about it, it is calculated here. */
  readonly costing?: Costing;
}

export interface LoadedShifts {
  /** Undefined if RMS has never had an answer of the till. */
  readonly lastSuccessAt: string | undefined;
  /** The newest first. */
  readonly shifts: readonly LoadedShift[];
}

async function readCurrentVersions(
  transaction: NodePgDatabase,
  tillShiftIds: readonly string[],
): Promise<Map<string, CurrentVersion>> {
  const versions = await transaction
    .selectDistinctOn([shiftVersions.shiftId], { tillShiftId: shifts.tillShiftId, row: shiftVersions })
    .from(shiftVersions)
    .innerJoin(shifts, eq(shifts.id, shiftVersions.shiftId))
    .where(inArray(shifts.tillShiftId, [...tillShiftIds]))
    .orderBy(shiftVersions.shiftId, desc(shiftVersions.version));
  const lines = await transaction
    .select()
    .from(saleLines)
    .where(inArray(saleLines.shiftVersionId, versions.map(({ row }) => row.id)));
  const linesByVersion = Map.groupBy(lines, ({ shiftVersionId }) => shiftVersionId);
  return new Map(
    versions.map(({ tillShiftId, row }) => {
      const content: ShiftContent = {
        ...row,
        openedAt: row.openedAt.toISOString(),
        closedAt: row.closedAt?.toISOString() ?? null,
        saleLines: (linesByVersion.get(row.id) ?? []).map((line) => ({
          ...line,
          quantity: decimal(line.quantity),
          sum: decimal(line.sum),
          soldAt: line.soldAt?.toISOString() ?? null,
        })),
      };
      return [tillShiftId, { shiftId: row.shiftId, versionId: row.id, version: row.version, total: decimal(row.total).toString(), content }];
    }),
  );
}

async function createShift(transaction: NodePgDatabase, tillShiftId: string): Promise<string> {
  const [created] = await transaction.insert(shifts).values({ tillShiftId }).returning({ id: shifts.id });
  if (!created) throw new Error('The database has not returned the new shift');
  return created.id;
}

function toVersionRow(shift: TillShift) {
  return {
    number: shift.number,
    accountingDay: shift.accountingDay,
    openedAt: new Date(shift.openedAt),
    closedAt: shift.closedAt === null ? null : new Date(shift.closedAt),
    pointOfSaleId: shift.pointOfSaleId ?? null,
    receiptCount: shift.receiptCount,
    total: sumOf(shift.saleLines.map(({ sum }) => sum)).toString(),
  };
}

async function writeLines(transaction: NodePgDatabase, shiftVersionId: string, { saleLines: loaded }: TillShift): Promise<void> {
  const lines = loaded.map(({ receiptNumber, dishCode, dishName, quantity, sum, soldAt }) => ({
    shiftVersionId,
    receiptNumber,
    dishCode,
    dishName,
    quantity: quantity.toString(),
    sum: sum.toString(),
    soldAt: soldAt ? new Date(soldAt) : null,
  }));
  for (let start = 0; start < lines.length; start += LINES_PER_INSERT) {
    await transaction.insert(saleLines).values(lines.slice(start, start + LINES_PER_INSERT));
  }
}

async function addVersion(transaction: NodePgDatabase, shift: TillShift, current: CurrentVersion | undefined): Promise<void> {
  const shiftId = current?.shiftId ?? (await createShift(transaction, shift.tillShiftId));
  const row = toVersionRow(shift);
  const [created] = await transaction
    .insert(shiftVersions)
    .values({ shiftId, version: (current?.version ?? 0) + 1, ...row })
    .returning({ id: shiftVersions.id });
  if (!created) throw new Error('The database has not returned the new version');
  await writeLines(transaction, created.id, shift);
  if (!current) return;
  // A shift that was closed is another one now. No person has done it, so nobody would hear of it otherwise.
  await transaction.insert(auditLog).values({
    action: 'shift_corrected',
    content: {
      shift: { id: shiftId, number: shift.number, accountingDay: shift.accountingDay },
      total: row.total,
      previousTotal: current.total,
      receiptCount: shift.receiptCount,
      previousReceiptCount: current.content.receiptCount,
      lines: [],
    },
  });
}

/** The costs of the shift do not belong to it any more, until they are calculated again. */
const NEXT_REVISION = sql`${shiftVersions.revision} + 1`;

async function rewriteVersion(transaction: NodePgDatabase, shift: TillShift, { versionId }: CurrentVersion): Promise<void> {
  await transaction
    .update(shiftVersions)
    .set({ ...toVersionRow(shift), loadedAt: sql`now()`, revision: NEXT_REVISION })
    .where(eq(shiftVersions.id, versionId));
  await transaction.delete(saleLines).where(eq(saleLines.shiftVersionId, versionId));
  await writeLines(transaction, versionId, shift);
}

/** The shift is still the one that was loaded then, RMS only knows more about it. */
async function fillVersion(transaction: NodePgDatabase, loaded: TillShift, { versionId, content }: CurrentVersion): Promise<void> {
  const shift = completeWith(loaded, content);
  await transaction
    .update(shiftVersions)
    .set({ pointOfSaleId: shift.pointOfSaleId ?? null, revision: NEXT_REVISION })
    .where(eq(shiftVersions.id, versionId));
  await transaction.delete(saleLines).where(eq(saleLines.shiftVersionId, versionId));
  await writeLines(transaction, versionId, shift);
}

/** Shifts of the till in the database, with every version they have ever had. */
export function createShiftStore(database: Pick<Database, 'inTransaction'>): ShiftStore {
  return {
    readMemory: () =>
      database.inTransaction(async (transaction) => {
        const memory = {
          visitorId: tillExchange.visitorId,
          lastSuccessAt: tillExchange.lastSuccessAt,
          asksAgainSince: tillExchange.asksAgainSince,
        };
        let [row] = await transaction.select(memory).from(tillExchange);
        // Written once in a lifetime: a database that takes nothing any more must not keep RMS from asking.
        if (!row) [row] = await transaction.insert(tillExchange).values({}).returning(memory);
        if (!row) throw new Error('There is no row about the exchange');
        const last = lastVersions(transaction);
        const open = await transaction.select({ openedAt: last.openedAt }).from(last).where(isNull(last.closedAt));
        return {
          visitorId: row.visitorId,
          lastSuccessAt: row.lastSuccessAt?.toISOString(),
          asksAgainSince: row.asksAgainSince?.toISOString(),
          openShifts: open.map(({ openedAt }) => openedAt.toISOString()),
        };
      }),

    save: (answer) =>
      database.inTransaction(async (transaction) => {
        const current = await readCurrentVersions(transaction, answer.shifts.map(({ tillShiftId }) => tillShiftId));
        const refusedShifts: number[] = [];
        let changedShifts = 0;
        for (const shift of answer.shifts) {
          const known = current.get(shift.tillShiftId);
          const change = chooseChange(known, shift);
          if (change === 'refuse') refusedShifts.push(shift.number);
          if (change === 'refuse' || change === 'none') continue;
          changedShifts += 1;
          if (known && change === 'rewrite') await rewriteVersion(transaction, shift, known);
          else if (known && change === 'fill') await fillVersion(transaction, shift, known);
          else await addVersion(transaction, shift, known);
        }
        const isSuccess = answer.refusedShifts.length + refusedShifts.length === 0;
        // The next period is counted from the last success. A refused shift must not slip out of it.
        const lastSuccessAt = isSuccess ? sql`clock_timestamp()` : tillExchange.lastSuccessAt;
        const [row] = await transaction
          .update(tillExchange)
          .set({ lastSuccessAt, ...(isSuccess && { asksAgainSince: null }) })
          .returning({ savedAt: sql`clock_timestamp()`.mapWith(tillExchange.lastSuccessAt) });
        if (!row) throw new Error('There is no row about the exchange');
        return { savedAt: row.savedAt.toISOString(), changedShifts, refusedShifts };
      }),
  };
}
