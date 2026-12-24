import type * as tables from '../database/schema.ts';

/** Everything one training group consists of. */
export interface TrainingGroup {
  readonly legalEntities: readonly (typeof tables.legalEntities.$inferInsert)[];
  /** The umbrella brand goes before its members. */
  readonly brands: readonly (typeof tables.brands.$inferInsert)[];
  readonly venues: readonly (typeof tables.venues.$inferInsert)[];
  readonly venueBrands: readonly (typeof tables.venueBrands.$inferInsert)[];
  readonly warehouses: readonly (typeof tables.warehouses.$inferInsert)[];
  readonly users: readonly (typeof tables.users.$inferInsert)[];
  readonly stockItems: readonly (typeof tables.stockItems.$inferInsert)[];
}

export const STRUCTURE = ['legalEntities', 'brands', 'venues', 'venueBrands', 'warehouses'] as const;
export const PEOPLE_AND_GOODS = ['users', 'stockItems'] as const;

export type MissingPart = Pick<TrainingGroup, (typeof PEOPLE_AND_GOODS)[number]>;

/** The same text for the same row: a column without a value may be null or left out. */
function describeRow(row: object): string {
  const columns = Object.entries(row).filter(([, value]) => value !== undefined && value !== null);
  return JSON.stringify(columns.toSorted(([one], [other]) => one.localeCompare(other)));
}

function hasSameRows(one: readonly object[], other: readonly object[]): boolean {
  const [rows, others] = [one, other].map((all) => all.map(describeRow).toSorted().join('\n'));
  return rows === others;
}

export function isEmpty(stored: TrainingGroup): boolean {
  return [...STRUCTURE, ...PEOPLE_AND_GOODS].every((part) => stored[part].length === 0);
}

/**
 * People and goods that a group from an earlier version of RMS does not have yet. Undefined if there is nothing to add or
 * if the structure is not exactly this group: then it is somebody's work.
 */
export function findMissingPart(stored: TrainingGroup, group: TrainingGroup): MissingPart | undefined {
  if (!STRUCTURE.every((part) => hasSameRows(stored[part], group[part]))) return undefined;
  const isMissing = (known: readonly { readonly id?: string | undefined }[]) => {
    const ids = new Set(known.map(({ id }) => id));
    return ({ id }: { readonly id?: string | undefined }) => !ids.has(id);
  };
  const users = group.users.filter(isMissing(stored.users));
  const stockItems = group.stockItems.filter(isMissing(stored.stockItems));
  return users.length + stockItems.length === 0 ? undefined : { users, stockItems };
}
