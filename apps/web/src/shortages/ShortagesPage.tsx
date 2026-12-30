import { ClipboardList, PackageCheck } from 'lucide-react';

import { COUNT_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatCalendarDay, localDayOf } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import type { ReviewedThings } from '@/reviews/reviewed-things.ts';
import { ReviewPage } from '@/reviews/ReviewPage.tsx';

import { askShortages, pauseOfShortages, type Shortage, type Shortages, shortagesMemory } from './ask-shortages.ts';
import { describeChoice, keyOf, withoutReviewed } from './chosen-shortages.ts';
import { describeWorth } from './describe-shortage.ts';
import { type ReviewBody, reviewForm, type SeenShortage } from './review-form.ts';
import { ShortageRow } from './ShortageRow.tsx';
import { listTexts as texts, neverCountedText, nothingMissingText } from './texts.ts';

const SHORTAGES: ReviewedThings<Shortages, Shortage, SeenShortage, ReviewBody> = {
  form: reviewForm,
  memory: shortagesMemory,
  ask: askShortages,
  pause: pauseOfShortages,
  keyOf,
  warehousesOf: ({ warehouses }) => warehouses.map(({ cost, ...warehouse }) => ({ ...warehouse, worth: describeWorth(cost) })),
  withoutReviewed: (shortages, { shortages: reviewed }) => withoutReviewed(shortages, reviewed),
  countReviewed: ({ shortages: reviewed }) => reviewed.length,
  describeChoice,
  Row: ShortageRow,
  describeNothing: ({ lastCountAt }, now) => <NothingOpen lastCountAt={lastCountAt} now={now} />,
  texts,
};

export function ShortagesPage() {
  return <ReviewPage things={SHORTAGES} />;
}

function NothingOpen({ lastCountAt, now }: { readonly lastCountAt: string | null; readonly now: Date }) {
  return (
    <>
      {lastCountAt === null ? (
        <EmptyCard Icon={ClipboardList} heading={neverCountedText.heading}>
          {neverCountedText.explanation}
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
