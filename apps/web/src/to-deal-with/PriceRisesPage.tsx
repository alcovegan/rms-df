import { PackageCheck } from 'lucide-react';

import { EmptyCard } from '@/components/EmptyCard.tsx';
import type { ReviewedThings, RowProps } from '@/reviews/reviewed-things.ts';
import { ReviewPage } from '@/reviews/ReviewPage.tsx';
import { ChoiceRow } from '@/reviews/WarehouseCard.tsx';
import { describeChoice } from '@/shortages/chosen-shortages.ts';
import { describeWorth } from '@/shortages/describe-shortage.ts';

import { askToDealWith, pauseOfToDealWith, type PriceRise, type ToDealWith, toDealWithMemory } from './ask-to-deal-with.ts';
import { describeGrowth, describeReceipts, groupByWarehouse, keyOfRise } from './describe-rise.ts';
import { type RiseReviewBody, riseReviewForm, type SeenRise } from './rise-review-form.ts';
import { listTexts as texts, nothingDearerText, riseTexts } from './texts.ts';

const PRICE_RISES: ReviewedThings<ToDealWith, PriceRise, SeenRise, RiseReviewBody> = {
  form: riseReviewForm,
  memory: toDealWithMemory,
  ask: askToDealWith,
  pause: pauseOfToDealWith,
  keyOf: keyOfRise,
  warehousesOf: ({ priceRises }) => groupByWarehouse(priceRises),
  withoutReviewed(list, { priceRises: reviewed }) {
    const gone = new Set(reviewed.map(keyOfRise));
    return { ...list, priceRises: list.priceRises.filter((rise) => !gone.has(keyOfRise(rise))) };
  },
  countReviewed: ({ priceRises }) => priceRises.length,
  describeChoice: (chosen) => describeChoice(chosen.map(({ extraCost }) => ({ cost: extraCost }))),
  Row: RiseRow,
  describeNothing: () => (
    <EmptyCard Icon={PackageCheck} heading={nothingDearerText.heading}>
      {nothingDearerText.explanation}
    </EmptyCard>
  ),
  texts,
};

export function PriceRisesPage() {
  return <ReviewPage things={PRICE_RISES} />;
}

function RiseRow({ one: rise, isChosen, hasChanged, now, onChoose }: RowProps<PriceRise>) {
  const { name, extraCost, supplierName } = rise;
  return (
    <ChoiceRow
      name={name}
      isChosen={isChosen}
      onChoose={onChoose}
      figure={riseTexts.dearerBy}
      worth={describeWorth(extraCost)}
      changedText={hasChanged ? texts.changed : undefined}
      details={
        <>
          <span className="text-[15px] text-foreground">{describeGrowth(rise)}</span>
          <span>{describeReceipts(rise, now)}</span>
          {supplierName !== null && (
            <span className="wrap-anywhere">
              {riseTexts.supplier} {supplierName}
            </span>
          )}
        </>
      }
    />
  );
}
