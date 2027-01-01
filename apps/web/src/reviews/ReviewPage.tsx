import { PackageCheck } from 'lucide-react';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { JOURNAL_ADDRESS, MORNING_ADDRESS, pageOfPartAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { BackLink } from '@/components/BackLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import type { NoticeText } from '@/forms/texts.ts';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { requestUntil } from '@/lib/request-until.ts';
import { useQuestion } from '@/lib/use-question.ts';
import type { PartOfGroup } from '@/morning/parts.ts';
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

interface ReviewPageProps<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }> {
  readonly things: ReviewedThings<List, One, Seen, Body>;
  /** Only the things of its venues are shown and sent. Undefined: everything. */
  readonly part?: PartOfGroup;
}

export function ReviewPage<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }>({ things, part }: ReviewPageProps<List, One, Seen, Body>) {
  const { formOf, warehousesOf, ofVenues, describeNothing, texts } = things;
  const form = usePersonalForm(formOf);
  const formState = useSyncExternalStore(form.subscribe, form.getState);
  useEffect(() => form.open(), [form]);
  const { phase } = formState;
  const { state, list: whole, now, doneCount } = useOpenList(things, phase);
  const people = usePeople();
  // The choice is one for all pages of these things, so it follows everything that is open: what was chosen on another one stays.
  const open = useMemo(() => whole && warehousesOf(whole), [whole, warehousesOf]);
  useEffect(() => {
    if (open) form.follow(open.flatMap(({ items }) => items));
  }, [form, open]);
  const list = whole && part ? ofVenues(whole, part.venueIds) : whole;
  const warehouses = list && part ? warehousesOf(list) : open;
  const morningAddress = part ? pageOfPartAddress(part) : MORNING_ADDRESS;

  const trouble = [state, people.data ? 'answered' : people.state].find((one) => one === 'server-down' || one === 'database-down');
  const isUnsettled = phase.name === 'unknown' || phase.name === 'sending';
  const isListed = warehouses !== undefined && warehouses.length > 0;
  return (
    <>
      <div>
        <BackLink href={morningAddress}>{part?.name ?? reviewTexts.toMorning}</BackLink>
        <PageHeading explanation={isListed && texts.explanation}>{part ? `${part.name}: ${texts.headingOfPart}` : texts.heading}</PageHeading>
      </div>
      <div aria-live="polite" className="empty:hidden">
        {trouble && <ConnectionNotice state={trouble}>{list && people.data ? reviewTexts.olderData : isUnsettled && reviewFate.unknownWithoutForm}</ConnectionNotice>}
      </div>
      {warehouses && (isListed || isUnsettled) && people.data && (
        <ReviewFields things={things} form={form} formState={formState} users={people.data.users} warehouses={warehouses} now={now} doneCount={doneCount} />
      )}
      {!(list && people.data) && !trouble && <LoadingCard text={texts.loading} />}
      {list && people.data && !isListed && !isUnsettled && (doneCount === undefined ? describeNothing(list, now, part !== undefined) : <AllReviewed text={texts.allReviewed} morningAddress={morningAddress} />)}
    </>
  );
}

function AllReviewed({ text: { heading, explanation }, morningAddress }: { readonly text: NoticeText; readonly morningAddress: string }) {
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
        <AppLink href={morningAddress} className={mainButton}>
          {reviewTexts.toMorning}
        </AppLink>
        <AppLink href={JOURNAL_ADDRESS} className={secondButton}>
          {reviewTexts.openJournal}
        </AppLink>
      </div>
    </>
  );
}
