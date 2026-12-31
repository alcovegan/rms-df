import { and, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { VenueDay } from '../calendar-day.ts';
import type { Database } from '../database/database.ts';
import { auditLog, brands, cities, legalEntities, type StructureAddition, venueBrands, venues, warehouses } from '../database/schema.ts';
import { waitForStructure } from '../database/turns.ts';
import { readToday } from '../purchases/read-today.ts';
import { refuse } from '../stock/document-store.ts';
import { isKnown, isSameAddition, planAddition, planCorrection, type Structure, type StructureCorrection, type StructureRefusal } from './structure-rules.ts';

export type StructureOutcome = { readonly state: 'recorded' | 'repeated' } | StructureRefusal;

/** Adds something together with its entry of the audit log or nothing at all. The same thing may be sent again. */
export type AddToStructure = (addition: StructureAddition, authorId: string) => Promise<StructureOutcome>;

/** The same for a correction. One that is there already is `repeated` and changes nothing. */
export type CorrectStructure = (correction: StructureCorrection, authorId: string) => Promise<StructureOutcome>;

export interface StructureEditorOptions extends Pick<Database, 'inShortTransaction'> {
  readonly dayOf: VenueDay;
}

export interface StructureEditor {
  readonly addToStructure: AddToStructure;
  readonly correctStructure: CorrectStructure;
}

async function readStructure(transaction: NodePgDatabase): Promise<Structure> {
  return {
    cities: await transaction.select().from(cities),
    brands: await transaction.select().from(brands),
    legalEntities: await transaction.select().from(legalEntities),
    venues: await transaction.select().from(venues),
    warehouses: await transaction.select().from(warehouses),
  };
}

/**
 * What was added under the id is asked of the audit log: the thing itself may have been corrected since. A part of a training
 * group has no entry, nobody has sent it.
 */
async function isRepeated(transaction: NodePgDatabase, addition: StructureAddition, authorId: string): Promise<boolean> {
  const { kind, id } = addition;
  const entries = await transaction
    .select({ userId: auditLog.userId, content: auditLog.content })
    .from(auditLog)
    .where(and(eq(auditLog.action, 'structure_added'), sql`${auditLog.content} -> 'sent' @> ${JSON.stringify({ kind, id })}::jsonb`));
  return entries.some(({ userId, content }) => userId === authorId && 'sent' in content && isSameAddition(content.sent, addition));
}

async function insertAddition(transaction: NodePgDatabase, addition: StructureAddition, dayOf: VenueDay): Promise<void> {
  const { id, name } = addition;
  switch (addition.kind) {
    case 'city':
      await transaction.insert(cities).values({ id, name });
      return;
    case 'legal_entity':
      await transaction.insert(legalEntities).values({ id, name });
      return;
    case 'brand':
      await transaction.insert(brands).values({ id, name, umbrellaBrandId: addition.umbrellaBrandId });
      return;
    case 'warehouse':
      await transaction.insert(warehouses).values({ id, name, venueId: addition.venueId, legalEntityId: addition.legalEntityId });
      return;
    case 'venue': {
      const startsOn = await readToday(transaction, dayOf);
      await transaction.insert(venues).values({ id, name, cityId: addition.cityId, address: addition.address });
      await transaction.insert(venueBrands).values(addition.brandIds.map((brandId) => ({ venueId: id, brandId, startsOn })));
      await transaction.insert(warehouses).values({ ...addition.warehouse, venueId: id });
    }
  }
}

const TABLES = { city: cities, brand: brands, legal_entity: legalEntities, venue: venues, warehouse: warehouses } as const;

export function createStructureEditor({ inShortTransaction, dayOf }: StructureEditorOptions): StructureEditor {
  return {
    addToStructure: (addition, authorId) =>
      inShortTransaction(async (transaction): Promise<StructureOutcome> => {
        await waitForStructure(transaction);
        const structure = await readStructure(transaction);
        if (isKnown(structure, addition)) return (await isRepeated(transaction, addition, authorId)) ? { state: 'repeated' } : refuse('recorded_differently');
        const plan = planAddition(structure, addition);
        if (plan.state === 'refused') return plan;
        await insertAddition(transaction, addition, dayOf);
        await transaction.insert(auditLog).values({ userId: authorId, action: 'structure_added', content: plan.content });
        return { state: 'recorded' };
      }),

    correctStructure: (correction, authorId) =>
      inShortTransaction(async (transaction): Promise<StructureOutcome> => {
        await waitForStructure(transaction);
        const plan = planCorrection(await readStructure(transaction), correction);
        if (plan.state === 'refused') return plan;
        if (plan.state === 'unchanged') return { state: 'repeated' };
        const { kind, id, wanted } = correction;
        const table = TABLES[kind];
        await transaction.update(table).set(wanted).where(eq(table.id, id));
        await transaction.insert(auditLog).values({ userId: authorId, action: 'structure_changed', content: plan.content });
        return { state: 'recorded' };
      }),
  };
}
