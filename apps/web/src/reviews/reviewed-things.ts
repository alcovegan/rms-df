import type { GroupSection } from '@rms/domain';
import type { ComponentType, ReactNode } from 'react';

import type { PersonalForm } from '../forms/personal-forms.ts';
import type { ServerAnswer } from '../lib/ask-server.ts';
import type { Memory, Pause } from '../lib/use-question.ts';
import type { Rights } from '../session/person-context.ts';
import type { Place } from './place.ts';
import type { ReviewForm, SeenFacts } from './review-form.ts';
import type { ReviewPageTexts } from './texts.ts';

/** Everything of one warehouse that nobody has reviewed yet. */
export interface ReviewedWarehouse<One> extends Omit<Place, 'venueId'> {
  /** Always said, also if it is not known: it decides whether the person may mark something here. */
  readonly venueId: Place['venueId'];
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
  /** Whoever decides in this section may mark them as reviewed, in the venues where they do. */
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
  /** In the place of `meaning` of the texts, if it depends on what else the person may do. `own`: where they mark things. */
  readonly describeMeaning?: (may: Rights['may'], own: readonly Place[]) => string;
  readonly Row: ComponentType<RowProps<One>>;
  /** There is nothing to review. `venueIds`: of the part that the page is about, undefined for everything that the person sees. */
  readonly describeNothing: (list: List, now: Date, venueIds: readonly string[] | undefined) => ReactNode;
  readonly texts: ReviewPageTexts;
}
