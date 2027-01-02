import { pageOfPartAddress, PRICE_RISES_ADDRESS, SHORTAGES_ADDRESS } from '@/addresses.ts';
import { useQuestion } from '@/lib/use-question.ts';
import { useRights } from '@/session/person-context.ts';
import { askShortages, isNothingMissing, pauseOfShortages, shortagesMemory } from '@/shortages/ask-shortages.ts';
import { shortagesOfVenues } from '@/shortages/chosen-shortages.ts';
import { ShortagesCard } from '@/shortages/ShortagesCard.tsx';
import { ToDealWithCard } from '@/to-deal-with/ToDealWithCard.tsx';

import type { PartOfGroup } from './parts.ts';

const ask = () => askShortages(fetch);

interface OpenMattersProps {
  readonly part: PartOfGroup | undefined;
}

/**
 * What waits for a person. Another matter than the overspend, so the shortages are a question of their own: without an answer
 * to it the rest of the morning stands. The second card has to know the answer too: beside a shortage it is not true that there is
 * nothing to deal with. On the page of a part both are only about its venues.
 */
export function OpenMatters({ part }: OpenMattersProps) {
  const { may } = useRights();
  // Whoever does not see the stock of these venues hears nothing of it, also not that something is hidden.
  return may('stock', 'sees', part?.venueIds) ? <WithShortages part={part} /> : <ToDealWithCard isNothingMissing venueIds={part?.venueIds} risesAddress={part ? pageOfPartAddress(part, 'price-rises') : PRICE_RISES_ADDRESS} />;
}

function WithShortages({ part }: OpenMattersProps) {
  const whole = useQuestion(shortagesMemory, ask, pauseOfShortages);
  const shortages = part && whole.data ? { ...whole, data: shortagesOfVenues(whole.data, part.venueIds) } : whole;
  return (
    <>
      <ShortagesCard {...shortages} venueIds={part?.venueIds} listAddress={part ? pageOfPartAddress(part, 'shortages') : SHORTAGES_ADDRESS} />
      <ToDealWithCard isNothingMissing={isNothingMissing(shortages)} venueIds={part?.venueIds} risesAddress={part ? pageOfPartAddress(part, 'price-rises') : PRICE_RISES_ADDRESS} />
    </>
  );
}
