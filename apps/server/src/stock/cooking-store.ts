import { type Decimal, decimal, type RecordedCooking, recipeInForce, recordMovements, type Scope, takeForCooking } from '@rms/domain';

import { mayUseWarehouse } from '../access/scope.ts';
import type { VenueDay } from '../calendar-day.ts';
import { documents } from '../database/schema.ts';
import { waitForDocument, waitForWarehouse } from '../database/turns.ts';
import { readRecipesOf } from '../recipes/recipe-store.ts';
import { describeStock, type StockRow, toStoredBalances } from './balances.ts';
import { type CookingToRecord, isSameCooking } from './document-content.ts';
import { type DocumentRefusal, LAST, nameShortages, type RecorderOptions, refuse, type Refused } from './document-store.ts';
import { type CookingVersion, type DocumentVersion, FIRST_VERSION, nameItems, readItems, readVersionNumber } from './document-versions.ts';
import { readWarehouse, writeChange } from './document-writer.ts';
import { readHistory } from './warehouse-states.ts';
import { readBalances } from './warehouse-writer.ts';

export type CookingRefusal =
  | DocumentRefusal
  /** No recipe has begun by the day of the cooking. */
  | 'no_recipe'
  /** The author has seen another recipe than the one in force on that day. */
  | 'recipe_changed';

export type CookingOutcome =
  | {
      readonly state: 'recorded' | 'repeated';
      /** The money of this cooking when it was recorded. */
      readonly cost: Decimal;
      /** The preparation and all ingredients. */
      readonly items: readonly StockRow[];
    }
  | Refused<CookingRefusal>;

/** Records a cooking like any other document: everything that follows from it or nothing at all, see `RecordDocument`. */
export type RecordCooking = (cooking: CookingToRecord, scope: Scope) => Promise<CookingOutcome>;

export interface CookingRecorderOptions extends RecorderOptions {
  readonly dayOf: VenueDay;
}

function isRepeated(earlier: DocumentVersion, cooking: CookingToRecord): earlier is CookingVersion {
  return earlier.kind === 'cooking' && isSameCooking(earlier, cooking);
}

export function createCookingRecorder({ inShortTransaction, onUselessState, dayOf }: CookingRecorderOptions): RecordCooking {
  return (cooking, scope) =>
    inShortTransaction(async (transaction): Promise<CookingOutcome> => {
      const { id, warehouseId, authorId, happenedAt, preparationId, quantity, recipeId } = cooking;

      if (!(await mayUseWarehouse(transaction, warehouseId, scope))) return refuse('not_found');
      await waitForDocument(transaction, id);
      const earlier = await readVersionNumber(transaction, id, FIRST_VERSION);
      if (earlier) {
        if (!isRepeated(earlier, cooking)) return refuse('recorded_differently');
        const known = await readItems(transaction, [preparationId, ...earlier.lines.map(({ stockItemId }) => stockItemId)]);
        return { state: 'repeated', cost: decimal(earlier.answeredCost), items: describeStock(known, earlier.answeredStock) };
      }

      await waitForWarehouse(transaction, warehouseId);
      const { isTooLate, warehouseName } = await readWarehouse(transaction, warehouseId, happenedAt);
      if (isTooLate) return refuse('happens_later');
      const [preparation] = await readItems(transaction, [preparationId]);
      if (warehouseName === null || !preparation) return refuse('not_found');
      if (preparation.kind !== 'preparation') return refuse('wrong_kind_of_item');

      const recipe = recipeInForce(await readRecipesOf(transaction, preparationId), dayOf(happenedAt));
      if (!recipe) return refuse('no_recipe');
      if (recipe.id !== recipeId) return refuse('recipe_changed');

      const taken = takeForCooking(recipe, quantity);
      const items = await readItems(transaction, [preparationId, ...taken.map(({ stockItemId }) => stockItemId)]);
      const itemOf = nameItems(items);
      const entry: RecordedCooking = {
        kind: 'cooking',
        happenedAt,
        recordingOrder: LAST,
        lineNumber: 1,
        stockItemId: preparationId,
        quantity,
        ingredients: taken,
      };
      const history = await readHistory(transaction, warehouseId, happenedAt, onUselessState);
      const result = recordMovements(history.entries, [entry], { start: history.start });
      if (result.refusal !== undefined) {
        return { ...refuse(result.refusal), ...(result.shortages && { shortages: nameShortages(result.shortages, itemOf) }) };
      }

      const answeredStock = toStoredBalances(result.balances);
      await transaction.insert(documents).values({ id, kind: 'cooking' });
      await writeChange(transaction, {
        version: {
          documentId: id,
          version: FIRST_VERSION,
          warehouseId,
          happenedAt,
          authorId,
          answeredStock,
          lines: taken,
          cooking: { preparationId, quantity, recipeId, answeredCost: result.cost },
        },
        warehouse: { ...result, balances: result.warehouse, history, stored: await readBalances(transaction, warehouseId) },
        action: 'cooking_recorded',
        audited: {
          warehouseName,
          preparation: { name: preparation.name, unit: preparation.unit, quantity: quantity.toString() },
          lines: taken.map((ingredient) => {
            const { name, unit } = itemOf(ingredient.stockItemId);
            return { stockItemId: ingredient.stockItemId, name, unit, quantity: ingredient.quantity.toString() };
          }),
        },
      });
      return { state: 'recorded', cost: result.cost, items: describeStock(items, answeredStock) };
    });
}
