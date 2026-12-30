import { ArrowLeft, PackageCheck } from 'lucide-react';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { JOURNAL_ADDRESS, MORNING_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import type { NoticeText } from '@/forms/texts.ts';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { requestUntil } from '@/lib/request-until.ts';
import { useQuestion } from '@/lib/use-question.ts';
import { usePeople } from '@/stock/use-people.ts';

import type { ReviewFormState, SeenFacts } from './review-form.ts';
import type { AskedList, ReviewedThings } from './reviewed-things.ts';
import { ReviewFields } from './ReviewFields.tsx';
import { reviewFate, reviewTexts } from './texts.ts';

/**
 * What is open, asked for again at once after a recording and after a refusal: then the person has seen a list that is not
 * true any more. Until the answer comes, what was just reviewed is taken out of it here.
 */
function useOpenList<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }>(things: ReviewedThings<List, One, Seen, Body>, phase: ReviewFormState<Seen, Body>['phase']) {
  const { memory, ask: askList, pause, withoutReviewed, countReviewed } = things;
  const news = phase.name === 'recorded' || (phase.name === 'editing' && phase.refusal !== undefined) ? phase : undefined;
  const recorded = news?.name === 'recorded' ? news.sent.body : undefined;
  // Another question for every news, also for two refusals one after the other.
  const ask = useMemo(() => (signal: AbortSignal) => askList(requestUntil(signal), news && recorded?.id), [askList, news, recorded]);
  const { state, data, now } = useQuestion(memory, ask, pause);
  const isOutdated = data !== undefined && recorded !== undefined && data.askedAfter !== recorded.id;
  const list = useMemo(() => (isOutdated ? withoutReviewed(data, recorded) : data), [isOutdated, data, recorded, withoutReviewed]);
  return { state, list, now, doneCount: recorded && countReviewed(recorded) };
}

export function ReviewPage<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }>({ things }: { readonly things: ReviewedThings<List, One, Seen, Body> }) {
  const { form, warehousesOf, describeNothing, texts } = things;
  const formState = useSyncExternalStore(form.subscribe, form.getState);
  useEffect(() => form.open(), [form]);
  const { phase } = formState;
  const { state, list, now, doneCount } = useOpenList(things, phase);
  const people = usePeople();
  const warehouses = useMemo(() => list && warehousesOf(list), [list, warehousesOf]);
  useEffect(() => {
    if (warehouses) form.follow(warehouses.flatMap(({ items }) => items));
  }, [form, warehouses]);

  const trouble = [state, people.data ? 'answered' : people.state].find((one) => one === 'server-down' || one === 'database-down');
  const isUnsettled = phase.name === 'unknown' || phase.name === 'sending';
  const isListed = warehouses !== undefined && warehouses.length > 0;
  return (
    <>
      <div>
        <AppLink href={MORNING_ADDRESS} className="ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-[15px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />
          {reviewTexts.toMorning}
        </AppLink>
        <PageHeading explanation={isListed && texts.explanation}>{texts.heading}</PageHeading>
      </div>
      <div aria-live="polite" className="empty:hidden">
        {trouble && <ConnectionNotice state={trouble}>{list && people.data ? reviewTexts.olderData : isUnsettled && reviewFate.unknownWithoutForm}</ConnectionNotice>}
      </div>
      {warehouses && (isListed || isUnsettled) && people.data && (
        <ReviewFields things={things} formState={formState} users={people.data.users} warehouses={warehouses} now={now} doneCount={doneCount} />
      )}
      {!(list && people.data) && !trouble && <LoadingCard text={texts.loading} />}
      {list && people.data && !isListed && !isUnsettled && (doneCount === undefined ? describeNothing(list, now) : <AllReviewed text={texts.allReviewed} />)}
    </>
  );
}

function AllReviewed({ text: { heading, explanation } }: { readonly text: NoticeText }) {
  useEffect(() => {
    // Without a returned value: newer browsers return a promise, and React would take it for a cleanup.
    window.scrollTo(0, 0);
  }, []);
  return (
    <>
      <div aria-live="polite">
        <EmptyCard Icon={PackageCheck} heading={heading}>
          {explanation}
        </EmptyCard>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <AppLink href={MORNING_ADDRESS} className={mainButton}>
          {reviewTexts.toMorning}
        </AppLink>
        <AppLink href={JOURNAL_ADDRESS} className={secondButton}>
          {reviewTexts.openJournal}
        </AppLink>
      </div>
    </>
  );
}
