import { ClipboardList, PackageCheck } from 'lucide-react';

import { COUNT_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatCalendarDay, localDayOf } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import type { ReviewedThings } from '@/reviews/reviewed-things.ts';
import { PartReviewPage } from '@/reviews/PartReviewPage.tsx';
import { ReviewPage } from '@/reviews/ReviewPage.tsx';
import { describeWorth } from '@/reviews/worth.ts';
import { useOpens } from '@/use-opens.ts';
import { whoDoesIt } from '@/who-does-it.ts';

import { askShortages, pauseOfShortages, type Shortage, type Shortages, shortagesMemory } from './ask-shortages.ts';
import { describeChoice, keyOf, shortagesOfVenues, withoutReviewed } from './chosen-shortages.ts';
import { type ReviewBody, reviewFormOf, type SeenShortage } from './review-form.ts';
import { ShortageRow } from './ShortageRow.tsx';
import { describeNeverCounted, listTexts as texts, nothingMissingText } from './texts.ts';

const SHORTAGES: ReviewedThings<Shortages, Shortage, SeenShortage, ReviewBody> = {
  reviewedIn: 'stock',
  formOf: reviewFormOf,
  memory: shortagesMemory,
  ask: askShortages,
  pause: pauseOfShortages,
  keyOf,
  warehousesOf: ({ warehouses }) => warehouses.map(({ cost, ...warehouse }) => ({ ...warehouse, venueId: warehouse.venueId, worth: describeWorth(cost) })),
  ofVenues: shortagesOfVenues,
  withoutReviewed: (shortages, { shortages: reviewed }) => withoutReviewed(shortages, reviewed),
  countReviewed: ({ shortages: reviewed }) => reviewed.length,
  describeChoice,
  Row: ShortageRow,
  describeNothing: ({ lastCountAt }, now, venueIds) => <NothingOpen lastCountAt={lastCountAt} now={now} venueIds={venueIds} />,
  texts,
};

export function ShortagesPage() {
  return <ReviewPage things={SHORTAGES} />;
}

export function PartShortagesPage() {
  return <PartReviewPage things={SHORTAGES} />;
}

interface NothingOpenProps {
  readonly lastCountAt: string | null;
  readonly now: Date;
  /** The page is about these alone. */
  readonly venueIds: readonly string[] | undefined;
}

function NothingOpen({ lastCountAt, now, venueIds }: NothingOpenProps) {
  const neverCounted = describeNeverCounted(venueIds !== undefined, useOpens()(COUNT_ADDRESS, venueIds) ? undefined : whoDoesIt.count);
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
      <AppLink href={COUNT_ADDRESS} where={venueIds} className={cn(lastCountAt === null ? mainButton : secondButton, 'sm:self-start')}>
        {texts.countGoods}
      </AppLink>
    </>
  );
}
