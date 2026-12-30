import { useQuestion } from '@/lib/use-question.ts';
import { askShortages, isNothingMissing, pauseOfShortages, shortagesMemory } from '@/shortages/ask-shortages.ts';
import { ShortagesCard } from '@/shortages/ShortagesCard.tsx';
import { ToDealWithCard } from '@/to-deal-with/ToDealWithCard.tsx';

const ask = () => askShortages(fetch);

/**
 * What waits for a person. Another matter than the overspend, so the shortages are a question of their own: without an answer
 * to it the rest of the morning stands. The second card has to know the answer too: beside a shortage it is not true that there is
 * nothing to deal with.
 */
export function OpenMatters() {
  const shortages = useQuestion(shortagesMemory, ask, pauseOfShortages);
  return (
    <>
      <ShortagesCard {...shortages} />
      <ToDealWithCard isNothingMissing={isNothingMissing(shortages)} />
    </>
  );
}
