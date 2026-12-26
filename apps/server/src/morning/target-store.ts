import { decimal, foodCostTargetOn } from '@rms/domain';
import { eq } from 'drizzle-orm';

import { addDays, type VenueDay } from '../calendar-day.ts';
import type { Database } from '../database/database.ts';
import { auditLog, foodCostTargets, venues } from '../database/schema.ts';
import { waitForDocument, waitForTargetsOf } from '../database/turns.ts';
import { readToday } from '../purchases/read-today.ts';
import { refuse, type Refused } from '../stock/document-store.ts';
import { isSameTarget, type TargetToRecord } from './target-body.ts';

export type TargetRefusal = 'recorded_differently' | 'not_found';

export interface RecordedTarget {
  readonly id: string;
  readonly venueId: string;
  readonly percent: string;
  readonly validFrom: string;
}

export type TargetOutcome = { readonly state: 'recorded' | 'repeated'; readonly target: RecordedTarget } | Refused<TargetRefusal>;

/** Records a target together with its entry of the audit log or nothing at all. The same one may be sent again. */
export type RecordTarget = (target: TargetToRecord) => Promise<TargetOutcome>;

export interface TargetRecorderOptions extends Pick<Database, 'inShortTransaction'> {
  readonly dayOf: VenueDay;
}

export function createTargetRecorder({ inShortTransaction, dayOf }: TargetRecorderOptions): RecordTarget {
  return (wanted) =>
    inShortTransaction(async (transaction): Promise<TargetOutcome> => {
      const { id, venueId, authorId } = wanted;
      const percent = wanted.percent.toString();

      await waitForDocument(transaction, id);
      const [known] = await transaction.select().from(foodCostTargets).where(eq(foodCostTargets.id, id));
      if (known) {
        if (!isSameTarget({ ...known, percent: decimal(known.percent) }, wanted)) return refuse('recorded_differently');
        return { state: 'repeated', target: { id, venueId, percent, validFrom: known.validFrom } };
      }

      const [venue] = await transaction.select({ id: venues.id, name: venues.name }).from(venues).where(eq(venues.id, venueId));
      if (!venue) return refuse('not_found');
      await waitForTargetsOf(transaction, venueId);
      // The owner looks at yesterday while they decide, and what they decide has to be seen there at once.
      const validFrom = addDays(await readToday(transaction, dayOf), -1);
      const earlier = await transaction.select().from(foodCostTargets).where(eq(foodCostTargets.venueId, venueId));
      const previous = foodCostTargetOn(earlier, validFrom);

      await transaction.insert(foodCostTargets).values({ id, venueId, percent, validFrom, authorId });
      await transaction.insert(auditLog).values({
        userId: authorId,
        action: 'food_cost_target_recorded',
        content: { foodCostTargetId: id, venue, percent, previousPercent: previous ? decimal(previous.percent).toString() : null, validFrom, lines: [] },
      });
      return { state: 'recorded', target: { id, venueId, percent, validFrom } };
    });
}
