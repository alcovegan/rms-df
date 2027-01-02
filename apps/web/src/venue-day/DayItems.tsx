import { TrendingUp } from 'lucide-react';

import { JOURNAL_ADDRESS, SHIFTS_ADDRESS } from '@/addresses.ts';
import { formatCalculatedMoney, formatDayAndTime, formatMoney } from '@/lib/format.ts';
import type { Cause } from '@/morning/ask-morning.ts';
import { findMissingPart } from '@/morning/numbers.ts';
import { formatAveragePrice, formatQuantity } from '@/stock/format.ts';
import type { Unit } from '@/stock/units.ts';
import { useOpens } from '@/use-opens.ts';

import type { BroughtDocument, DayItem, VenueDay } from './ask-venue-day.ts';
import { Openable } from './Openable.tsx';
import { Section } from './Section.tsx';
import { dayTexts as texts, documentNames } from './texts.ts';

/** What the dishes have taken, and what had brought that into the stock. */
export function DayItems({ day: { venue, items, causes, revenueWithoutCost }, now }: { readonly day: VenueDay; readonly now: Date }) {
  const causeOf = new Map(causes.map((cause) => [cause.stockItemId, cause]));
  const opens = useOpens();
  const isIncomplete = findMissingPart(revenueWithoutCost) !== undefined;
  const isOpenable = items.some(({ documents }) => documents !== undefined);
  const explanation = [isOpenable && texts.itemsAdvice, isIncomplete && texts.onlyKnownItems, isIncomplete && opens(SHIFTS_ADDRESS, venue.id) && texts.othersInShift].filter(Boolean).join(' ');
  return (
    <Section heading={texts.items} explanation={explanation}>
      <ul>
        {items.map((item) => {
          const { stockItemId, documents } = item;
          const figures = <ItemFigures item={item} cause={causeOf.get(stockItemId)} />;
          // Without the documents there is nothing to open.
          if (!documents) return <li key={stockItemId} className="px-3 py-3 not-first:border-t">{figures}</li>;
          return (
            <Openable key={stockItemId} row={figures}>
              {() => <Documents item={item} documents={documents} isInJournal={opens(JOURNAL_ADDRESS, venue.id)} now={now} />}
            </Openable>
          );
        })}
      </ul>
    </Section>
  );
}

function ItemFigures({ item: { name, unit, quantity, cost, averagePrice }, cause }: { readonly item: DayItem; readonly cause: Cause | undefined }) {
  return (
    <span className="grid grid-cols-2 items-baseline gap-x-4 gap-y-1 md:grid-cols-[minmax(0,1fr)_8rem_9rem_8rem]">
      <span className="col-span-2 min-w-0 md:col-span-1">
        <span className="block text-base leading-snug font-medium wrap-anywhere">{name}</span>
        {cause && (
          <span className="mt-0.5 flex items-start gap-1.5 text-sm text-bad">
            <TrendingUp aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">
              {texts.before} <span className="num">{formatAveragePrice(cause.earlierAveragePrice, unit)}</span>
            </span>
          </span>
        )}
      </span>
      <span className="num md:text-right">{formatQuantity(quantity, unit)}</span>
      <span className="num text-muted-foreground max-md:order-last md:text-right">{formatAveragePrice(averagePrice, unit)}</span>
      <span className="num text-right font-medium">{formatCalculatedMoney(cost)}</span>
    </span>
  );
}

interface DocumentsProps {
  readonly item: DayItem;
  readonly documents: readonly BroughtDocument[];
  /** The person finds the others there. */
  readonly isInJournal: boolean;
  readonly now: Date;
}

function Documents({ item: { hasEarlierDocuments, unit }, documents, isInJournal, now }: DocumentsProps) {
  if (documents.length === 0) return <p className="py-2 text-muted-foreground">{texts.noDocuments}</p>;
  return (
    <>
      <ul>
        {documents.map((document, place) => (
          // A receipt may have the item twice, at two prices.
          <li key={`${document.id} ${place}`} className="py-2.5 not-first:border-t">
            <DocumentLine document={document} unit={unit} now={now} />
          </li>
        ))}
      </ul>
      {hasEarlierDocuments && (
        <p className="border-t py-2.5 text-muted-foreground">
          {texts.earlierDocuments}
          {isInJournal && texts.inJournal}.
        </p>
      )}
    </>
  );
}

interface DocumentLineProps {
  readonly document: BroughtDocument;
  readonly unit: Unit;
  readonly now: Date;
}

/** «Приёмка 24 декабря, 14:05, Анна Волкова: 9,5 кг по 360 ₽» */
function DocumentLine({ document: { kind, happenedAt, userName, quantity, price, ingredients }, unit, now }: DocumentLineProps) {
  return (
    <>
      <p className="wrap-anywhere">
        <span className="font-medium">{documentNames[kind]}</span> {formatDayAndTime(happenedAt, now)}, {userName}: <span className="num font-medium">{formatQuantity(quantity, unit)}</span>
        {price !== null && (
          <>
            {' '}
            {texts.by} <span className="num font-medium">{formatMoney(price)}</span>
          </>
        )}
      </p>
      {ingredients.length > 0 && (
        <p className="text-sm text-muted-foreground wrap-anywhere">
          {texts.went} {ingredients.map((one) => `${one.name} ${formatQuantity(one.quantity, one.unit)}`).join(', ')}
        </p>
      )}
    </>
  );
}
