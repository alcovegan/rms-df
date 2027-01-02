import { ClipboardList, PackageCheck } from 'lucide-react';

import { COUNT_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import type { NoticeText } from '@/forms/texts.ts';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatCalendarDay, localDayOf } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import type { ReviewedThings } from '@/reviews/reviewed-things.ts';
import { PartReviewPage } from '@/reviews/PartReviewPage.tsx';
import { ReviewPage } from '@/reviews/ReviewPage.tsx';
import { describeWorth } from '@/reviews/worth.ts';

import { askShortages, pauseOfShortages, type Shortage, type Shortages, shortagesMemory } from './ask-shortages.ts';
import { describeChoice, keyOf, shortagesOfVenues, withoutReviewed } from './chosen-shortages.ts';
import { type ReviewBody, reviewFormOf, type SeenShortage } from './review-form.ts';
import { ShortageRow } from './ShortageRow.tsx';
import { listTexts as texts, neverCountedHereText, neverCountedText, nothingMissingText } from './texts.ts';

const SHORTAGES: ReviewedThings<Shortages, Shortage, SeenShortage, ReviewBody> = {
  reviewedIn: 'stock',
  formOf: reviewFormOf,
  memory: shortagesMemory,
  ask: askShortages,
  pause: pauseOfShortages,
  keyOf,
  warehousesOf: ({ warehouses }) => warehouses.map(({ cost, ...warehouse }) => ({ ...warehouse, worth: describeWorth(cost) })),
  ofVenues: shortagesOfVenues,
  withoutReviewed: (shortages, { shortages: reviewed }) => withoutReviewed(shortages, reviewed),
  countReviewed: ({ shortages: reviewed }) => reviewed.length,
  describeChoice,
  Row: ShortageRow,
  describeNothing: ({ lastCountAt }, now, isOfPart) => <NothingOpen lastCountAt={lastCountAt} now={now} neverCounted={isOfPart ? neverCountedHereText : neverCountedText} />,
  texts,
};

export function ShortagesPage() {
  return <ReviewPage things={SHORTAGES} />;
}

export function PartShortagesPage() {
  return <PartReviewPage things={SHORTAGES} />;
}

function NothingOpen({ lastCountAt, now, neverCounted }: { readonly lastCountAt: string | null; readonly now: Date; readonly neverCounted: NoticeText }) {
  return (
    <>
      {lastCountAt === null ? (
        <EmptyCard Icon={ClipboardList} heading={neverCounted.heading}>
          {neverCounted.explanation}
        </EmptyCard>
      ) : (
        <EmptyCard Icon={PackageCheck} heading={nothingMissingText.heading}>
          {nothingMissingText.lastCount} {formatCalendarDay(localDayOf(lastCountAt), localDayOf(now.toISOString()))}.
        </EmptyCard>
      )}
      <AppLink href={COUNT_ADDRESS} className={cn(lastCountAt === null ? mainButton : secondButton, 'sm:self-start')}>
        {texts.countGoods}
      </AppLink>
    </>
  );
}
