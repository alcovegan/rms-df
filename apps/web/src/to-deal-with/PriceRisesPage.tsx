import { PackageCheck } from 'lucide-react';

import { correctionAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { mayCorrect } from '@/correction/may-correct.ts';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { ChoiceRow } from '@/reviews/ChoiceRow.tsx';
import type { ReviewedThings, RowProps } from '@/reviews/reviewed-things.ts';
import { PartReviewPage } from '@/reviews/PartReviewPage.tsx';
import { ReviewPage } from '@/reviews/ReviewPage.tsx';
import { describeChoice } from '@/reviews/worth.ts';

import { askToDealWith, pauseOfToDealWith, type PriceRise, type ToDealWith, toDealWithMemory, toDealWithOfVenues } from './ask-to-deal-with.ts';
import { describeExtraCost, describeGrowth, describeReceipts, groupByWarehouse, keyOfRise } from './describe-rise.ts';
import { type RiseReviewBody, riseReviewFormOf, type SeenRise } from './rise-review-form.ts';
import { describeMeaning, listTexts as texts, nothingDearerText, riseTexts } from './texts.ts';

const PRICE_RISES: ReviewedThings<ToDealWith, PriceRise, SeenRise, RiseReviewBody> = {
  reviewedIn: 'suppliers',
  formOf: riseReviewFormOf,
  memory: toDealWithMemory,
  ask: askToDealWith,
  pause: pauseOfToDealWith,
  keyOf: keyOfRise,
  warehousesOf: ({ priceRises }) => groupByWarehouse(priceRises),
  ofVenues: toDealWithOfVenues,
  withoutReviewed(list, { priceRises: reviewed }) {
    const gone = new Set(reviewed.map(keyOfRise));
    return { ...list, priceRises: list.priceRises.filter((rise) => !gone.has(keyOfRise(rise))) };
  },
  countReviewed: ({ priceRises }) => priceRises.length,
  describeMeaning: (may, own) => describeMeaning(own.some(({ venueId }) => mayCorrect(may, 'goods_receipt', venueId))),
  describeChoice: (chosen) => describeChoice(chosen.map(({ extraCost }) => extraCost)),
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

export function PartPriceRisesPage() {
  return <PartReviewPage things={PRICE_RISES} />;
}

function RiseRow({ one: rise, isChosen, hasChanged, now, onChoose }: RowProps<PriceRise>) {
  const { name, extraCost, supplierName, lastReceiptId, venueId } = rise;
  const { words, amount } = describeExtraCost(extraCost);
  return (
    <ChoiceRow
      name={name}
      isChosen={isChosen}
      onChoose={onChoose}
      figure={`${riseTexts.cameOut} ${words}`}
      worth={amount}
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
      beside={
        <AppLink href={correctionAddress(lastReceiptId)} where={venueId} className="ml-12 inline-flex min-h-11 shrink-0 items-center self-start font-medium underline underline-offset-4 md:mx-3">
          {riseTexts.correct}
        </AppLink>
      }
    />
  );
}
