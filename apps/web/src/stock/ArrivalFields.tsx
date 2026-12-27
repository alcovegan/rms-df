import { Info } from 'lucide-react';
import { useId, useState } from 'react';

import { MistakeText, MomentField, SwitchField } from '@/components/fields.tsx';
import { formatDayAndTime } from '@/lib/format.ts';

import { type ArrivalMistakes, type CountSides, type RecentItems, readMoment, type TouchedItems } from './arrival.ts';
import type { StockItem } from './ask-stock.ts';
import { describeAgo, describeOpenedLater, describeRecentCount, describeRecentOpening, describeSide } from './describe-arrival.ts';
import type { EnteredDocument } from './entered-document.ts';
import { arrivalTexts as texts, describeAhead, momentMistakes, type Removal } from './texts.ts';

const NOW = 'now';
const EARLIER = 'earlier';
const WHEN = [
  { id: NOW, name: texts.now },
  { id: EARLIER, name: texts.earlier },
];

export type EnteredArrival = Pick<EnteredDocument, 'isEarlier' | 'cameAt'>;

interface ArrivalFieldsProps {
  readonly entered: EnteredArrival;
  /** Everything that stands in the lines, once. */
  readonly itemIds: readonly string[];
  readonly stockItems: readonly StockItem[];
  /** Whether the receipt is one of an order. */
  readonly hasOrder: boolean;
  /** What was counted or opened so lately that the goods may be in it. */
  readonly recent: RecentItems;
  /** What the typed moment means for the counted items. */
  readonly sides: CountSides;
  /** The time of the server, undefined if nobody has told it. */
  readonly now: Date | undefined;
  readonly mistakes: ArrivalMistakes;
  /** Somebody has tried to send the receipt: now an empty field is a mistake too. */
  readonly isChecked: boolean;
  readonly onChange: (change: EnteredArrival) => void;
}

/** When the goods came, and what that means for items that were counted already. Stands in the grid of the first card, where the moment comes beside the choice. */
export function ArrivalFields({ entered: { isEarlier = false, cameAt = '' }, itemIds, stockItems, hasOrder, recent: { counted, opened }, sides, now, mistakes: { moment: mistake, openedLater }, isChecked, onChange }: ArrivalFieldsProps) {
  const momentId = useId();
  const nameItems = (ids: readonly string[]): string[] => ids.flatMap((id) => stockItems.find((item) => item.id === id)?.name ?? []);
  /** What goes away if these items were in the opening balance. */
  const removalOf = (touched: readonly TouchedItems[]): Removal => {
    if (touched.flatMap((one) => one.itemIds).length < itemIds.length) return 'some';
    return hasOrder ? 'order' : 'all';
  };

  return (
    <>
      <SwitchField label={texts.question} value={isEarlier ? EARLIER : NOW} choices={WHEN} onValue={(id) => onChange({ isEarlier: id === EARLIER })} className="md:col-start-1" />
      {isEarlier && (
        <MomentOfArrival cameAt={cameAt} now={now} mistake={mistake} isChecked={isChecked} id={momentId} isInOpening={openedLater.length > 0} isCounted={counted !== undefined} onChange={onChange} />
      )}
      {/* Over the whole width of the card. The hints are read out when they appear. */}
      <div aria-live="polite" className="contents">
        {openedLater.length > 0 && now && (
          <MistakeText fieldId={momentId} className="text-[15px] md:col-span-2">
            {describeOpenedLater(openedLater.map((group) => ({ names: nameItems(group.itemIds), at: group.at })), now, removalOf(openedLater))}
          </MistakeText>
        )}
        {now &&
          (['before', 'after'] as const).map((side) => {
            const touched = sides[side];
            return (
              touched && (
                <p key={side} className="px-1 text-[15px] leading-snug text-pretty wrap-anywhere md:col-span-2">
                  {describeSide(side, nameItems(touched.itemIds), touched.at, now)}
                </p>
              )
            );
          })}
        {!isEarlier && (counted ?? opened) && now && (
          <div className="flex gap-3 rounded-2xl bg-muted p-3 text-[15px] leading-snug md:col-span-2">
            <Info aria-hidden className="mt-px size-5 shrink-0" />
            <div className="flex min-w-0 flex-col gap-2 wrap-anywhere">
              {counted && <p>{describeRecentCount(nameItems(counted.itemIds), counted.at, now)}</p>}
              {opened && <p>{describeRecentOpening(nameItems(opened.itemIds), opened.at, now, removalOf([opened]))}</p>}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

interface MomentOfArrivalProps extends Pick<ArrivalFieldsProps, 'now' | 'isChecked' | 'onChange'> {
  readonly mistake: ArrivalMistakes['moment'];
  readonly cameAt: string;
  readonly id: string;
  /** The goods were in an opening balance already, which is told below. */
  readonly isInOpening: boolean;
  /** One of the items was counted lately: then a person has to know what the time is for. */
  readonly isCounted: boolean;
}

function MomentOfArrival({ cameAt, now, mistake, isChecked, id, isInOpening, isCounted, onChange }: MomentOfArrivalProps) {
  const [isLeft, setLeft] = useState(false);
  const [isIncomplete, setIncomplete] = useState(false);
  const moment = readMoment(cameAt);
  /** An empty field is a mistake only when the person wants to send. */
  const isTold = isChecked || (isLeft && (cameAt !== '' || isIncomplete));
  const describeMistake = (): string | undefined => {
    if (!isTold || mistake === undefined) return undefined;
    if (mistake === 'ahead') return now && describeAhead(formatDayAndTime(now.toISOString(), now));
    return momentMistakes[mistake === 'missing' && isIncomplete ? 'incomplete' : mistake];
  };
  const shownMistake = describeMistake();
  const describeHint = (): string | undefined => {
    if (shownMistake !== undefined || mistake === 'old') return undefined;
    if (moment !== undefined) return describeAgo(moment, now);
    return isCounted ? texts.whatMatters : undefined;
  };
  return (
    <MomentField
      label={texts.moment}
      value={cameAt}
      mistake={shownMistake}
      id={id}
      isWrong={shownMistake !== undefined || isInOpening}
      hint={describeHint()}
      onValue={(value) => {
        setIncomplete(false);
        onChange({ cameAt: value });
      }}
      onLeave={(isHalf) => {
        setLeft(true);
        setIncomplete(isHalf);
      }}
    />
  );
}
