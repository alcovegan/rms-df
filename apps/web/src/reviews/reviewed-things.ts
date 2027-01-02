import type { GroupSection } from '@rms/domain';
import type { ComponentType, ReactNode } from 'react';

import type { PersonalForm } from '../forms/personal-forms.ts';
import type { ServerAnswer } from '../lib/ask-server.ts';
import type { Memory, Pause } from '../lib/use-question.ts';
import type { Place } from './place.ts';
import type { ReviewForm, SeenFacts } from './review-form.ts';
import type { ReviewPageTexts } from './texts.ts';

/** Everything of one warehouse that nobody has reviewed yet. */
export interface ReviewedWarehouse<One> extends Place {
  /** The sum beside its name. Undefined if nothing there is worth anything. */
  readonly worth: string | undefined;
  readonly items: readonly One[];
}

export interface RowProps<One> {
  readonly one: One;
  readonly inWarehouse: readonly One[];
  readonly isChosen: boolean;
  /** It was chosen, and then it has changed. */
  readonly hasChanged: boolean;
  readonly now: Date;
  /** Undefined for somebody who may only look. */
  readonly onChoose: ((isChosen: boolean) => void) | undefined;
}

/** An answer of the server with the review that was recorded before it was asked: nothing of that can be in it any more. */
export interface AskedList {
  readonly askedAfter?: string | undefined;
}

/** A page on which people choose what they have looked at. Lives outside of the components, so it is always the same. */
export interface ReviewedThings<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }> {
  /** Whoever decides in this section may mark them as reviewed. */
  readonly reviewedIn: GroupSection;
  readonly formOf: PersonalForm<ReviewForm<One, Seen, Body>>;
  readonly memory: Memory<List>;
  readonly ask: (request: typeof fetch, askedAfter?: string) => Promise<ServerAnswer<List>>;
  readonly pause: Pause<List>;
  readonly keyOf: (one: One) => string;
  /** In the order of the page. */
  readonly warehousesOf: (list: List) => readonly ReviewedWarehouse<One>[];
  /** Only what belongs to these venues. */
  readonly ofVenues: (list: List, venueIds: readonly string[]) => List;
  /** The list as it is right after a review, so that nobody has to wait for the next answer. */
  readonly withoutReviewed: (list: List, body: Body) => List;
  readonly countReviewed: (body: Body) => number;
  /** «Выбрано 2 на 312,48 ₽». Undefined if nothing is. */
  readonly describeChoice: (chosen: readonly One[]) => string | undefined;
  readonly Row: ComponentType<RowProps<One>>;
  /** There is nothing to review, in the whole group or in the part that the page is about. */
  readonly describeNothing: (list: List, now: Date, isOfPart: boolean) => ReactNode;
  readonly texts: ReviewPageTexts;
}
