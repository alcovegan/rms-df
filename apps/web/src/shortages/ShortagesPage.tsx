import { ArrowLeft, ClipboardList, PackageCheck } from 'lucide-react';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { COUNT_ADDRESS, JOURNAL_ADDRESS, MORNING_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatCalendarDay, localDayOf } from '@/lib/format.ts';
import { requestUntil } from '@/lib/request-until.ts';
import { useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { usePeople } from '@/stock/use-people.ts';

import { askShortages, pauseOfShortages, shortagesMemory } from './ask-shortages.ts';
import { withoutReviewed } from './chosen-shortages.ts';
import { reviewForm, type ReviewFormState } from './review-form.ts';
import { ReviewFields } from './ReviewFields.tsx';
import { allReviewedText, listTexts as texts, neverCountedText, nothingMissingText, reviewFate } from './texts.ts';

const askUsual = (signal: AbortSignal) => askShortages(requestUntil(signal));

/**
 * What is open, asked for again at once after a recording and after a refusal: then the person has seen a list that is not
 * true any more. Until the answer comes, what was just reviewed is taken out of it here.
 */
function useOpenShortages(phase: ReviewFormState['phase']) {
  const news = phase.name === 'recorded' || (phase.name === 'editing' && phase.refusal !== undefined) ? phase : undefined;
  const recorded = news?.name === 'recorded' ? news.sent.body : undefined;
  // Another question for every news, also for two refusals one after the other.
  const ask = useMemo(() => (news ? (signal: AbortSignal) => askShortages(requestUntil(signal), recorded?.id) : askUsual), [news, recorded]);
  const { state, data, now } = useQuestion(shortagesMemory, ask, pauseOfShortages);
  const isOutdated = data !== undefined && recorded !== undefined && data.askedAfter !== recorded.id;
  const shortages = useMemo(() => (isOutdated ? withoutReviewed(data, recorded.shortages) : data), [isOutdated, data, recorded]);
  return { state, shortages, now, doneCount: recorded?.shortages.length };
}

export function ShortagesPage() {
  const formState = useSyncExternalStore(reviewForm.subscribe, reviewForm.getState);
  useEffect(() => reviewForm.open(), []);
  const { phase } = formState;
  const { state, shortages, now, doneCount } = useOpenShortages(phase);
  const people = usePeople();
  useEffect(() => {
    if (shortages) reviewForm.follow(shortages.warehouses.flatMap(({ items }) => items));
  }, [shortages]);

  const trouble = [state, people.data ? 'answered' : people.state].find((one) => one === 'server-down' || one === 'database-down');
  const isUnsettled = phase.name === 'unknown' || phase.name === 'sending';
  const isListed = shortages !== undefined && shortages.warehouses.length > 0;
  return (
    <>
      <div>
        <AppLink href={MORNING_ADDRESS} className="ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-[15px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />
          {texts.toMorning}
        </AppLink>
        <PageHeading explanation={isListed && texts.explanation}>{texts.heading}</PageHeading>
      </div>
      <div aria-live="polite" className="empty:hidden">
        {trouble && <ConnectionNotice state={trouble}>{shortages && people.data ? texts.olderData : isUnsettled && reviewFate.unknownWithoutForm}</ConnectionNotice>}
      </div>
      {shortages && (isListed || isUnsettled) && people.data && (
        <ReviewFields form={reviewForm} formState={formState} users={people.data.users} shortages={shortages} now={now} doneCount={doneCount} />
      )}
      {!(shortages && people.data) && !trouble && <LoadingCard text={texts.loading} />}
      {shortages && people.data && !isListed && !isUnsettled && (doneCount === undefined ? <NothingOpen lastCountAt={shortages.lastCountAt} now={now} /> : <AllReviewed />)}
    </>
  );
}

function AllReviewed() {
  useEffect(() => {
    // Without a returned value: newer browsers return a promise, and React would take it for a cleanup.
    window.scrollTo(0, 0);
  }, []);
  return (
    <>
      <div aria-live="polite">
        <EmptyCard Icon={PackageCheck} heading={allReviewedText.heading}>
          {allReviewedText.explanation}
        </EmptyCard>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <AppLink href={MORNING_ADDRESS} className={mainButton}>
          {texts.toMorning}
        </AppLink>
        <AppLink href={JOURNAL_ADDRESS} className={secondButton}>
          {texts.openJournal}
        </AppLink>
      </div>
    </>
  );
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
