import type { ApiError } from './api-errors.ts';
import type { TargetRefusal } from './morning/target-store.ts';
import type { OrderRefusal } from './purchases/order-store.ts';
import type { PriceRefusal } from './purchases/price-store.ts';
import type { RecipeRefusal } from './recipes/recipe-store.ts';
import type { ReviewRefusal } from './shortages/review-store.ts';
import type { CookingRefusal } from './stock/cooking-store.ts';
import type { CorrectionRefusal } from './stock/correction-store.ts';
import type { DocumentRefusal } from './stock/document-store.ts';
import type { StructureRefusal } from './structure/structure-rules.ts';
import type { InvitationRefusal } from './users/invitation-store.ts';
import type { PersonRefusal } from './users/person-rules.ts';

export const CREATED = 201;
export const REPEATED = 200;

export type Refusal = DocumentRefusal | CookingRefusal | CorrectionRefusal | RecipeRefusal | PriceRefusal | OrderRefusal | TargetRefusal | ReviewRefusal | StructureRefusal['reason'] | PersonRefusal['reason'] | InvitationRefusal['reason'];

interface RefusalAnswer {
  readonly status: 400 | 404 | 409;
  readonly error: ApiError['error'];
}

const WRONG: RefusalAnswer = { status: 400, error: 'invalid_request' };

function conflict(error: ApiError['error']): RefusalAnswer {
  return { status: 409, error };
}

/** What the API says if something is not recorded. */
export const REFUSALS: Readonly<Record<Refusal, RefusalAnswer>> = {
  happens_later: WRONG,
  wrong_kind_of_item: WRONG,
  nothing_to_correct: WRONG,
  not_found: { status: 404, error: 'not_found' },
  recorded_differently: conflict('recorded_differently'),
  not_first_stocktake: conflict('not_first_stocktake'),
  before_first_stocktake: conflict('before_first_stocktake'),
  no_opening_balance: conflict('no_opening_balance'),
  not_enough: conflict('not_enough'),
  no_recipe: conflict('no_recipe'),
  recipe_changed: conflict('recipe_changed'),
  recipe_in_circle: conflict('recipe_in_circle'),
  changed_meanwhile: conflict('changed_meanwhile'),
  not_goods: conflict('not_goods'),
  agreed_price_changed: conflict('agreed_price_changed'),
  order_of_another_warehouse: conflict('order_of_another_warehouse'),
  name_taken: conflict('name_taken'),
  umbrella_has_umbrella: conflict('umbrella_has_umbrella'),
  phone_taken: conflict('phone_taken'),
  phone_missing: conflict('phone_missing'),
  owner_keeps_role: conflict('owner_keeps_role'),
};
