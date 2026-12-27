import { ArrowLeft, FileQuestionMark } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';

import { MORNING_ADDRESS, venueInAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { mainButton } from '@/lib/button-look.ts';
import { decodeId } from '@/lib/decode-id.ts';
import { type Memory, useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { askMorning, morningMemory } from '@/morning/ask-morning.ts';
import { askUsers, type Choices } from '@/stock/ask-stock.ts';
import { NoGroup } from '@/stock/NoGroup.tsx';
import { openAddress, useAddress } from '@/use-address.ts';

import { planFormOf } from './plan-form.ts';
import { PlanFields } from './PlanFields.tsx';
import { planFate, planTexts as texts, unknownVenueTexts } from './texts.ts';

const usersMemory: Memory<Pick<Choices, 'users'>> = { data: undefined };
const askPeople = () => askUsers(fetch);
const askVenues = () => askMorning(fetch);
/** What stands on this page changes only if somebody else sets a target or if the day ends. */
const USUAL_PAUSE_MS = 15_000;

export function PlanPage() {
  const venueId = decodeId(venueInAddress(useAddress())?.venueId ?? '');
  // Every venue has a form of its own.
  return <PlanOf key={venueId} venueId={venueId} />;
}

function PlanOf({ venueId }: { readonly venueId: string }) {
  const form = planFormOf(venueId);
  const formState = useSyncExternalStore(form.subscribe, form.getState);
  useEffect(() => form.open(), [form]);
  const isRecorded = formState.phase.name === 'recorded';
  useEffect(() => {
    // What the target changes stands there.
    if (isRecorded) openAddress(MORNING_ADDRESS);
  }, [isRecorded]);
  const morning = useQuestion(morningMemory, askVenues, USUAL_PAUSE_MS);
  const people = useQuestion(usersMemory, askPeople, USUAL_PAUSE_MS);
  const venue = morning.data?.venues.find(({ id }) => id === venueId);
  const state = morning.state === 'answered' ? people.state : morning.state;

  return (
    <>
      <div>
        <AppLink href={MORNING_ADDRESS} className="ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-[15px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />
          {texts.toMorning}
        </AppLink>
        <PageHeading
          explanation={
            venue && (
              <>
                <span className="block text-lg font-medium text-foreground wrap-anywhere">{venue.name}</span>
                {texts.explanation}
              </>
            )
          }
        >
          {texts.heading}
        </PageHeading>
      </div>
      {venue && morning.data && people.data && people.data.users.length > 0 ? (
        <PlanFields form={form} formState={formState} users={people.data.users} venue={venue} yesterday={morning.data.day} />
      ) : (
        <Instead state={state} isVenueUnknown={morning.state === 'answered' && !venue} hasNoPeople={people.data?.users.length === 0} isUnsettled={formState.phase.name === 'unknown'} />
      )}
    </>
  );
}

interface InsteadProps {
  readonly state: 'loading' | 'answered' | 'server-down' | 'database-down';
  readonly isVenueUnknown: boolean;
  readonly hasNoPeople: boolean;
  /** Something was sent from here, and nobody knows what has become of it. */
  readonly isUnsettled: boolean;
}

/** In the place of the form while something for it is missing. */
function Instead({ state, isVenueUnknown, hasNoPeople, isUnsettled }: InsteadProps) {
  if (state === 'server-down' || state === 'database-down') {
    return (
      <div aria-live="polite">
        <ConnectionNotice state={state}>{isUnsettled && planFate.unknownWithoutForm}</ConnectionNotice>
      </div>
    );
  }
  if (isVenueUnknown) {
    return (
      <>
        <EmptyCard Icon={FileQuestionMark} heading={unknownVenueTexts.heading}>
          {unknownVenueTexts.explanation}
        </EmptyCard>
        <AppLink href={MORNING_ADDRESS} className={cn(mainButton, 'sm:self-start')}>
          {texts.toMorning}
        </AppLink>
      </>
    );
  }
  return hasNoPeople ? <NoGroup /> : <LoadingCard text={texts.loading} />;
}
