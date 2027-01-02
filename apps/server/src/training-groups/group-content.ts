import type { GivenRole } from '@rms/domain';

import type * as tables from '../database/schema.ts';

interface RecipeContent extends Omit<typeof tables.recipes.$inferInsert, 'id' | 'preparationId' | 'dishId'> {
  readonly id: string;
  readonly ingredients: readonly Pick<typeof tables.recipeIngredients.$inferInsert, 'stockItemId' | 'quantity'>[];
}
export interface TrainingRecipe extends RecipeContent {
  readonly preparationId: string;
}
export interface TrainingDishRecipe extends RecipeContent {
  readonly dishId: string;
}

interface TrainingCity {
  readonly id: string;
  readonly name: string;
}

interface TrainingVenue extends Omit<typeof tables.venues.$inferInsert, 'cityId'> {
  readonly city: string;
}

/** How somebody of the group signs in, all of them with `TRAINING_PASSWORD`. */
export interface TrainingAccess {
  readonly userId: string;
  /** A number that nobody can have. */
  readonly phone: string;
  readonly isOwner?: boolean;
}

/** What somebody of the group may do, and where: at least one city or one venue. Somebody with several roles has one of these for each. */
export interface TrainingRole {
  readonly userId: string;
  readonly role: GivenRole;
  /** By name, as the venues name their city. */
  readonly cities?: readonly string[];
  readonly venueIds?: readonly string[];
}

/** Known to everybody, and so are the numbers. Only the people of a training group have it. */
export const TRAINING_PASSWORD = 'rms-training';

/** Everything one training group consists of. */
export interface TrainingGroup {
  readonly cities?: readonly TrainingCity[];
  readonly legalEntities: readonly (typeof tables.legalEntities.$inferInsert)[];
  /** The umbrella brand goes before its members. */
  readonly brands: readonly (typeof tables.brands.$inferInsert)[];
  /** With the name of the city: a group from before the list of cities got the id of its city only by the migration. */
  readonly venues: readonly TrainingVenue[];
  readonly venueBrands: readonly (typeof tables.venueBrands.$inferInsert)[];
  readonly warehouses: readonly (typeof tables.warehouses.$inferInsert)[];
  readonly users: readonly (typeof tables.users.$inferInsert)[];
  readonly access?: readonly TrainingAccess[];
  /** An owner needs none. */
  readonly roles?: readonly TrainingRole[];
  /** Goods and preparations. */
  readonly stockItems: readonly (typeof tables.stockItems.$inferInsert)[];
  readonly recipes?: readonly TrainingRecipe[];
  readonly dishes?: readonly (typeof tables.dishes.$inferInsert)[];
  readonly dishPrices?: readonly (typeof tables.dishPrices.$inferInsert)[];
  readonly dishRecipes?: readonly TrainingDishRecipe[];
  readonly pointsOfSale?: readonly (typeof tables.pointsOfSale.$inferInsert)[];
  readonly dishMatches?: readonly (typeof tables.dishMatches.$inferInsert)[];
  readonly suppliers?: readonly (typeof tables.suppliers.$inferInsert)[];
  readonly agreedPrices?: readonly (typeof tables.agreedPrices.$inferInsert)[];
}

type StoredRecipe = Pick<RecipeContent, 'id'>;
/** A group as the database has it. Whatever a recipe there says, it is not written again. */
export type StoredGroup = Omit<TrainingGroup, 'access' | 'roles' | 'recipes' | 'dishRecipes' | 'agreedPrices'> & {
  readonly recipes?: readonly StoredRecipe[];
  readonly dishRecipes?: readonly StoredRecipe[];
  readonly agreedPrices?: readonly Pick<typeof tables.agreedPrices.$inferSelect, 'id'>[];
};

const STRUCTURE = ['legalEntities', 'brands', 'venues', 'venueBrands', 'warehouses'] as const;
const PEOPLE_AND_GOODS = ['users', 'stockItems'] as const;

/** What has been added to the group since its first version. A part that lacks nothing is left out. */
export type MissingPart = Pick<
  TrainingGroup,
  (typeof PEOPLE_AND_GOODS)[number] | 'recipes' | 'dishes' | 'dishPrices' | 'dishRecipes' | 'pointsOfSale' | 'dishMatches' | 'suppliers' | 'agreedPrices'
>;

/** The same text for the same row: a column without a value may be null or left out. */
function describeRow(row: object): string {
  const columns = Object.entries(row).filter(([, value]) => value !== undefined && value !== null);
  return JSON.stringify(columns.toSorted(([one], [other]) => one.localeCompare(other)));
}

function hasSameRows(one: readonly object[], other: readonly object[]): boolean {
  const [rows, others] = [one, other].map((all) => all.map(describeRow).toSorted().join('\n'));
  return rows === others;
}

/**
 * Whether there is no group yet. People alone are none: the first owner comes before everything else. Nobody can write a recipe
 * without preparations, so it need not be looked for.
 */
export function isWithoutGroup(stored: StoredGroup): boolean {
  return [stored.cities ?? [], stored.stockItems, ...STRUCTURE.map((part) => stored[part])].every((rows) => rows.length === 0);
}

/** Not even a person. */
export function isEmpty(stored: StoredGroup): boolean {
  return isWithoutGroup(stored) && stored.users.length === 0;
}

/** The rows whose key is not there yet. Undefined if there is none. */
function findNew<Row, Stored>(rows: readonly Row[] = [], stored: readonly Stored[] = [], keyOf: (row: Row | Stored) => unknown): readonly Row[] | undefined {
  const known = new Set(stored.map(keyOf));
  const missing = rows.filter((row) => !known.has(keyOf(row)));
  return missing.length > 0 ? missing : undefined;
}
const namesOf = ({ cities = [] }: Pick<StoredGroup, 'cities'>) => cities.map(({ name }) => ({ name }));
const idOf = ({ id }: { readonly id?: string | undefined }) => id;

/** Whether the structure is exactly this group. Otherwise it is somebody's work. */
export function isStructureOf(stored: StoredGroup, group: TrainingGroup): boolean {
  return hasSameRows(namesOf(stored), namesOf(group)) && STRUCTURE.every((part) => hasSameRows(stored[part], group[part]));
}

/**
 * Everything that a group from an earlier version of RMS does not have yet. Undefined if there is nothing to add or if the
 * structure is not exactly this group: then it is somebody's work. Of the access and the roles of its people only the
 * database knows what is missing, `training-access.ts` and `training-roles.ts` look after them.
 */
export function findMissingPart(stored: StoredGroup, group: TrainingGroup): MissingPart | undefined {
  if (!isStructureOf(stored, group)) return undefined;
  const parts = {
    users: findNew(group.users, stored.users, idOf),
    stockItems: findNew(group.stockItems, stored.stockItems, idOf),
    recipes: findNew(group.recipes, stored.recipes, idOf),
    dishes: findNew(group.dishes, stored.dishes, idOf),
    dishPrices: findNew(group.dishPrices, stored.dishPrices, ({ dishId, validFrom }) => `${dishId} ${validFrom}`),
    dishRecipes: findNew(group.dishRecipes, stored.dishRecipes, idOf),
    pointsOfSale: findNew(group.pointsOfSale, stored.pointsOfSale, idOf),
    dishMatches: findNew(group.dishMatches, stored.dishMatches, ({ tillDishCode }) => tillDishCode),
    suppliers: findNew(group.suppliers, stored.suppliers, idOf),
    agreedPrices: findNew(group.agreedPrices, stored.agreedPrices, idOf),
  };
  const missing = Object.fromEntries(Object.entries(parts).filter(([, rows]) => rows !== undefined));
  return Object.keys(missing).length > 0 ? { users: [], stockItems: [], ...missing } : undefined;
}
