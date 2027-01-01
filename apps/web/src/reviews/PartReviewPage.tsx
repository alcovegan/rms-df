import { partPageInAddress } from '@/addresses.ts';
import { useQuestion } from '@/lib/use-question.ts';
import { askMorning, morningMemory } from '@/morning/ask-morning.ts';
import { InsteadOfPart } from '@/morning/InsteadOfPart.tsx';
import { findPart } from '@/morning/parts.ts';
import { useAddress } from '@/use-address.ts';

import type { SeenFacts } from './review-form.ts';
import type { AskedList, ReviewedThings } from './reviewed-things.ts';
import { ReviewPage } from './ReviewPage.tsx';

const ask = () => askMorning(fetch);
/** The venues of a part change only if somebody changes the structure of the group. */
const USUAL_PAUSE_MS = 15_000;

/** The same list with the things of one part of the group. Which venues it has only the morning tells. */
export function PartReviewPage<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }>({ things }: { readonly things: ReviewedThings<List, One, Seen, Body> }) {
  const named = partPageInAddress(useAddress());
  const view = useQuestion(morningMemory, ask, USUAL_PAUSE_MS);
  // `App` opens this page only for such an address.
  if (!named) return undefined;
  const part = view.data && findPart(view.data, named);
  const { heading, loading } = things.texts;
  return part ? <ReviewPage things={things} part={part} /> : <InsteadOfPart grouping={named.grouping} view={view} heading={heading} loading={loading} />;
}
