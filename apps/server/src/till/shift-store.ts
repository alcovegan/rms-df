import { decimal, sumOf } from '@rms/domain';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import { saleLines, shifts, shiftVersions, tillExchange } from '../database/schema.ts';
import type { ShiftStore } from './exchange.ts';
import { hasSameContent, type ShiftContent } from './shift-content.ts';
import type { TillShift } from './till.ts';

/** One statement of PostgreSQL takes 65 535 values, a line has six of them. */
const LINES_PER_INSERT = 5_000;

interface CurrentVersion {
  readonly shiftId: string;
  readonly version: number;
  readonly content: ShiftContent;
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
        })),
      };
      return [tillShiftId, { shiftId: row.shiftId, version: row.version, content }];
    }),
  );
}

async function createShift(transaction: NodePgDatabase, tillShiftId: string): Promise<string> {
  const [created] = await transaction.insert(shifts).values({ tillShiftId }).returning({ id: shifts.id });
  if (!created) throw new Error('The database has not returned the new shift');
  return created.id;
}

async function writeVersion(
  transaction: NodePgDatabase,
  shift: TillShift,
  current: CurrentVersion | undefined,
): Promise<void> {
  const shiftId = current?.shiftId ?? (await createShift(transaction, shift.tillShiftId));
  const [created] = await transaction
    .insert(shiftVersions)
    .values({
      shiftId,
      version: (current?.version ?? 0) + 1,
      number: shift.number,
      accountingDay: shift.accountingDay,
      openedAt: new Date(shift.openedAt),
      closedAt: shift.closedAt === null ? null : new Date(shift.closedAt),
      receiptCount: shift.receiptCount,
      total: sumOf(shift.saleLines.map(({ sum }) => sum)).toString(),
    })
    .returning({ id: shiftVersions.id });
  if (!created) throw new Error('The database has not returned the new version');
  const lines = shift.saleLines.map(({ receiptNumber, dishCode, dishName, quantity, sum }) => ({
    shiftVersionId: created.id,
    receiptNumber,
    dishCode,
    dishName,
    quantity: quantity.toString(),
    sum: sum.toString(),
  }));
  for (let start = 0; start < lines.length; start += LINES_PER_INSERT) {
    await transaction.insert(saleLines).values(lines.slice(start, start + LINES_PER_INSERT));
  }
}

export interface ShiftReader {
  readShifts(): Promise<LoadedShifts>;
}

/** Shifts of the till in the database, with every version they have ever had. */
export function createShiftStore(database: Pick<Database, 'api' | 'inTransaction'>): ShiftStore & ShiftReader {
  return {
    readVisitorId: () =>
      database.inTransaction(async (transaction) => {
        await transaction.insert(tillExchange).values({}).onConflictDoNothing();
        const [row] = await transaction.select({ visitorId: tillExchange.visitorId }).from(tillExchange);
        if (!row) throw new Error('There is no row about the exchange');
        return row.visitorId;
      }),

    save: (loaded) =>
      database.inTransaction(async (transaction) => {
        const current = await readCurrentVersions(transaction, loaded.map(({ tillShiftId }) => tillShiftId));
        const changed = loaded.filter((shift) => {
          const known = current.get(shift.tillShiftId);
          return !known || !hasSameContent(known.content, shift);
        });
        for (const shift of changed) await writeVersion(transaction, shift, current.get(shift.tillShiftId));
        const [row] = await transaction
          .update(tillExchange)
          .set({ lastSuccessAt: sql`clock_timestamp()` })
          .returning({ savedAt: tillExchange.lastSuccessAt });
        if (!row?.savedAt) throw new Error('The database has not returned the time');
        return { savedAt: row.savedAt.toISOString(), newVersions: changed.length };
      }),

    async readShifts() {
      const current = database.api
        .selectDistinctOn([shiftVersions.shiftId])
        .from(shiftVersions)
        .orderBy(shiftVersions.shiftId, desc(shiftVersions.version))
        .as('current');
      const [rows, [exchange]] = await Promise.all([
        database.api.select().from(current).orderBy(desc(current.openedAt), desc(current.shiftId)),
        database.api.select({ lastSuccessAt: tillExchange.lastSuccessAt }).from(tillExchange),
      ]);
      return {
        lastSuccessAt: exchange?.lastSuccessAt?.toISOString(),
        shifts: rows.map(({ shiftId, number, accountingDay, openedAt, closedAt, receiptCount, total }) => ({
          id: shiftId,
          number,
          accountingDay,
          openedAt: openedAt.toISOString(),
          closedAt: closedAt?.toISOString() ?? null,
          receiptCount,
          total: decimal(total).toString(),
        })),
      };
    },
  };
}
