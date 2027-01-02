import type { Scope } from '@rms/domain';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { venueInScope } from '../access/scope.ts';
import { pointsOfSale, shiftCosts, shiftVersions, warehouses } from '../database/schema.ts';
import { type CostedShift, describeShift } from '../sales/shift-reader.ts';

export interface DayShift {
  readonly shift: CostedShift;
  /** The one of the till. */
  readonly accountingDay: string;
  /** Null if RMS does not know where the till works, or if it takes from a warehouse of the whole group. */
  readonly venueId: string | null;
  /** The version in force. */
  readonly versionId: string;
  readonly closedAt: Date | null;
  readonly loadedAt: Date;
}

/** Of every version there is, only the one in force counts. An index answers it for every single shift. */
const IS_IN_FORCE = sql`not exists (
  select from ${shiftVersions} as newer
  where newer.shift_id = ${shiftVersions.shiftId} and newer.version > ${shiftVersions.version})`;

/**
 * All shifts of these accounting days in the order of opening, with their sums and their costs. A shift knows both, so
 * nobody reads its sales for that. Those without a venue only belong to the whole group.
 */
export async function readDayShifts(transaction: NodePgDatabase, days: readonly string[], scope: Scope): Promise<DayShift[]> {
  const rows = await transaction
    .select({ version: shiftVersions, costs: shiftCosts, venueId: warehouses.venueId })
    .from(shiftVersions)
    .leftJoin(shiftCosts, eq(shiftCosts.shiftId, shiftVersions.shiftId))
    .leftJoin(pointsOfSale, eq(pointsOfSale.id, shiftVersions.pointOfSaleId))
    .leftJoin(warehouses, eq(warehouses.id, pointsOfSale.warehouseId))
    .where(and(inArray(shiftVersions.accountingDay, [...days]), venueInScope(warehouses.venueId, scope), IS_IN_FORCE))
    .orderBy(asc(shiftVersions.openedAt), asc(shiftVersions.shiftId));
  return rows.flatMap(({ version, costs, venueId: owner }) => {
    const { accountingDay, id: versionId, closedAt, loadedAt } = version;
    return accountingDay === null ? [] : [{ shift: describeShift(version, costs), accountingDay, venueId: owner, versionId, closedAt, loadedAt }];
  });
}
