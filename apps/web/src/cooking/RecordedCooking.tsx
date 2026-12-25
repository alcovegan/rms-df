import { decimal } from '@rms/domain';

import { STOCK_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { RecordedCard, RecordedItem, RecordedItems, RecordedValue } from '@/forms/RecordedCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatMoney } from '@/lib/format.ts';
import type { PreparationsReport } from '@/recipes/ask-preparations.ts';
import { toExactNumber } from '@/stock/entered-document.ts';
import { formatAveragePrice, formatQuantity } from '@/stock/format.ts';

import type { RecordedAnswer, SentCooking } from './cooking-form.ts';
import { takenBy } from './entered-cooking.ts';
import { cookingTexts as texts } from './texts.ts';

interface RecordedCookingProps extends RecordedAnswer {
  readonly sent: SentCooking;
  /** Has the recipe: recipes never change. */
  readonly report: PreparationsReport | undefined;
  readonly onNext: () => void;
}

/** What has been made, at what price, and what it has taken. */
export function RecordedCooking({ sent: { body }, cost, items, report, onNext }: RecordedCookingProps) {
  const made = decimal(body.quantity);
  const preparation = items.find(({ stockItemId }) => stockItemId === body.preparationId);
  const recipe = report?.preparations.find(({ id }) => id === body.preparationId)?.recipes.find(({ id }) => id === body.recipeId);
  const taken = recipe && takenBy(recipe, made);

  return (
    <RecordedCard
      heading={texts.recorded}
      actions={
        <>
          <button type="button" onClick={onNext} className={mainButton}>
            {texts.next}
          </button>
          <AppLink href={STOCK_ADDRESS} className={secondButton}>
            {texts.openStock}
          </AppLink>
        </>
      }
    >
      {preparation && (
        <div className="flex flex-col gap-1 border-t border-current/15 pt-4">
          <p className="text-lg leading-snug font-medium wrap-anywhere">{preparation.name}</p>
          <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
            <span className="num text-3xl leading-tight font-medium tracking-tight max-sm:text-2xl">{formatQuantity(toExactNumber(made), preparation.unit)}</span>
            <span className="num text-xl leading-tight font-medium">
              {formatAveragePrice(toExactNumber(decimal(cost).dividedBy(made)), preparation.unit)}
            </span>
          </p>
          <p className="text-[15px]">
            {texts.cost} <span className="num font-medium">{formatMoney(cost)}</span>. {texts.total}:{' '}
            <span className="num font-medium">{formatQuantity(preparation.quantity, preparation.unit)}</span>
          </p>
        </div>
      )}
      <RecordedItems>
        {items
          .filter(({ stockItemId }) => stockItemId !== body.preparationId)
          .map(({ stockItemId, name, unit, quantity }) => {
            const own = taken?.get(stockItemId);
            return (
              <RecordedItem key={stockItemId} name={name}>
                {own && <RecordedValue name={texts.taken} value={formatQuantity(toExactNumber(own), unit)} />}
                <RecordedValue name={texts.left} value={formatQuantity(quantity, unit)} />
              </RecordedItem>
            );
          })}
      </RecordedItems>
    </RecordedCard>
  );
}
