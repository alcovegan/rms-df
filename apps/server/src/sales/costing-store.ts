import { ENTRIES_BETWEEN_STATES } from '@rms/domain';
import { sql } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import { costedSales, documentVersions } from '../database/schema.ts';
import { outdateShifts } from '../stock/costed-sales.ts';
import { findState, type OnUselessState } from '../stock/warehouse-states.ts';
import { costPlace, findPlaces, findShiftsWithOldFacts, readFactsChecksum } from './costing.ts';
import type { CostingStore } from './write-off.ts';

export interface CostingStoreOptions extends Pick<Database, 'inCostingTransaction'> {
  readonly onUselessState: OnUselessState;
}

export function createCostingStore({ inCostingTransaction, onUselessState }: CostingStoreOptions): CostingStore {
  /** Of the facts that all shifts have been compared with. Undefined after a start: then nobody knows. */
  let known: string | undefined;

  return {
    noticeNewFacts: async () => {
      const compared = await inCostingTransaction(async (transaction) => {
        // Before the shifts are looked at: whatever comes in between is another text the next time.
        const checksum = await readFactsChecksum(transaction);
        if (checksum !== known) await outdateShifts(transaction, await findShiftsWithOldFacts(transaction));
        return checksum;
      });
      // Only after the commit: without it nothing was compared.
      known = compared;
    },

    findPlaces: () => inCostingTransaction(findPlaces),

    cost: async (place) => {
      await inCostingTransaction((transaction) => costPlace(transaction, place, { onUselessState }));
    },

    findWithoutStates: () =>
      inCostingTransaction(async (transaction) => {
        // A shorter history has no states, and it is calculated in no time without them.
        const { rows } = await transaction.execute<{ id: string }>(sql`
          select warehouse_id as id from (
            select ${documentVersions.warehouseId} as warehouse_id from ${documentVersions}
            union all
            select ${costedSales.warehouseId} as warehouse_id from ${costedSales} where ${costedSales.warehouseId} is not null
          ) as history
          group by warehouse_id having count(*) >= ${ENTRIES_BETWEEN_STATES} order by warehouse_id`);
        const without: string[] = [];
        for (const { id } of rows) {
          if (!(await findState(transaction, id, undefined, () => {}))) without.push(id);
        }
        return without;
      }),

    makeStates: async (warehouseId) => {
      await inCostingTransaction((transaction) => costPlace(transaction, warehouseId, { isEverything: true, onUselessState }));
    },
  };
}
