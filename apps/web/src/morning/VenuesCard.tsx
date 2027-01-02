import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

import { type Grouping, pageOfPartAddress, planAddress, STRUCTURE_ADDRESS, venueDayAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { Card } from '@/components/ui/card.tsx';
import type { ExactNumber } from '@/lib/exact-number.ts';
import { formatMoney, formatPercent } from '@/lib/format.ts';
import { formatSignedMoney } from '@/lib/signed-format.ts';
import { cn } from '@/lib/utils.ts';
import { useRights } from '@/session/person-context.ts';

import type { ChartDay, Figures, MorningVenue, UnknownCost } from './ask-morning.ts';
import { DeviationPill } from './DeviationPill.tsx';
import { findMissingPart, signOfMoney, signOfPercent } from './numbers.ts';
import { chooseDivision, countVenues, type Division, type PartOfGroup, venuesOf } from './parts.ts';
import { Pill } from './Pill.tsx';
import { explainUnknownCosts } from './explain-costs.ts';
import { Spark } from './Spark.tsx';
import { targetTexts, venuesTexts as texts } from './texts.ts';
import { useWantedGrouping } from './wanted-grouping.ts';

/** The same for the names of the columns and for every row. The last days need the most room and tell the least. */
const COLUMNS = 'md:grid md:grid-cols-[minmax(0,1fr)_8rem_10.5rem_8.5rem] md:items-center md:gap-x-5 lg:grid-cols-[minmax(0,1fr)_8rem_7rem_10.5rem_8.5rem]';
/** A row is a link. Every number of it has a place of its own in the columns. */
const ROW = cn(COLUMNS, 'flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl px-3 py-3');

interface VenuesCardProps {
  readonly venues: readonly MorningVenue[];
  /** By cities, by brands or both, as far as that helps. Without any the venues stand in one list. */
  readonly divisions: readonly Division[];
  readonly day: string;
  /** All sales of the day belong to no venue. */
  readonly hasLostSales: boolean;
}

export function VenuesCard({ venues, divisions, day, hasLostSales }: VenuesCardProps) {
  const [wanted, want] = useWantedGrouping();
  const division = chooseDivision(divisions, wanted);
  const largest = Math.max(...venues.map(({ overspend }) => Math.abs(Number(overspend ?? 0))));
  const rowsOf = (some: readonly MorningVenue[]) => some.map((venue) => <VenueRow key={venue.id} venue={venue} day={day} hasLostSales={hasLostSales} largest={largest} />);
  return (
    <Card className="gap-0 px-2 py-5 text-[15px] leading-snug shadow-card ring-0 sm:px-4 sm:py-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 px-3">
        <h2 className="text-xl font-medium tracking-tight">{texts.heading}</h2>
        <AppLink href={STRUCTURE_ADDRESS} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
          {texts.structure}
        </AppLink>
      </div>
      {division && divisions.length > 1 && <DivisionSwitch divisions={divisions} shown={division.grouping} onChoose={want} />}
      {/* On a phone every number has its name beside it. */}
      <div aria-hidden className={cn(COLUMNS, 'mt-4 px-3 pb-2 text-[13px] text-muted-foreground max-md:hidden')}>
        <span>{texts.venue}</span>
        <span className="text-right">{texts.revenue}</span>
        <span className="max-lg:hidden">{texts.lastDays}</span>
        <span>{texts.foodCost}</span>
        <span className="text-right">{texts.overspend}</span>
      </div>
      {division ? (
        <ul className="flex flex-col gap-4 max-md:mt-3">
          {division.parts.map((part) => {
            const own = venuesOf(venues, part);
            return (
              <li key={part.id}>
                <PartRow part={part} hasTill={own.some(({ hasTill }) => hasTill)} hasLostSales={hasLostSales} />
                <ul>{rowsOf(own)}</ul>
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="max-md:mt-2">{rowsOf(venues)}</ul>
      )}
    </Card>
  );
}

const NAMES: Readonly<Record<Grouping, string>> = { city: texts.byCity, brand: texts.byBrand };

interface DivisionSwitchProps {
  readonly divisions: readonly Division[];
  readonly shown: Grouping;
  readonly onChoose: (grouping: Grouping) => void;
}

function DivisionSwitch({ divisions, shown, onChoose }: DivisionSwitchProps) {
  return (
    <fieldset aria-label={texts.divided} className="mt-2 flex min-w-0 flex-wrap gap-2 px-3">
      {divisions.map(({ grouping }) => (
        <button
          key={grouping}
          type="button"
          aria-pressed={grouping === shown}
          onClick={() => onChoose(grouping)}
          className={cn('min-h-11 rounded-full px-4 font-medium transition-colors', grouping === shown ? 'bg-foreground text-background' : 'bg-muted text-foreground hover:bg-border')}
        >
          {NAMES[grouping]}
        </button>
      ))}
    </fieldset>
  );
}

interface PartRowProps extends Pick<VenuesCardProps, 'hasLostSales'> {
  readonly part: PartOfGroup;
  /** One of its venues has one. */
  readonly hasTill: boolean;
}

/** The sums of a city or of a set of brands, in the columns of its venues. It leads to the same screen about them alone. */
function PartRow({ part, hasTill, hasLostSales }: PartRowProps) {
  const { name, venueIds, group, days } = part;
  return (
    <AppLink href={pageOfPartAddress(part)} className={cn(ROW, 'bg-muted hover:bg-border/50')}>
      <div className="flex min-w-0 grow basis-40 items-center gap-2 max-md:order-1">
        <div className="min-w-0">
          <h3 className="text-[17px] leading-snug font-semibold tracking-tight wrap-anywhere">{name}</h3>
          <p className="text-sm text-muted-foreground">{countVenues(venueIds.length)}</p>
        </div>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      </div>
      <RowFigures row={{ ...group, days, unknownCosts: [] }} hasTill={hasTill} hasLostSales={hasLostSales} />
    </AppLink>
  );
}

interface VenueRowProps extends Pick<VenuesCardProps, 'day' | 'hasLostSales'> {
  readonly venue: MorningVenue;
  /** The bars of all rows are drawn against it. */
  readonly largest: number;
}

function VenueRow({ venue, day, hasLostSales, largest }: VenueRowProps) {
  const { id, name, city, brandNames, hasTill, openShiftCount, target } = venue;
  // Also before there is anything to compare: nobody has to wait for the first costs to decide.
  const isTargetMissing = hasTill && target === null;
  const { mayForAll } = useRights();
  return (
    <li className="max-md:not-first:border-t">
      <AppLink href={venueDayAddress(id, day)} className={cn(ROW, 'hover:bg-muted')}>
        <div className="flex min-w-0 grow basis-40 items-center gap-3.5 max-md:order-1">
          <BrandMark names={brandNames.length > 0 ? brandNames : [name]} />
          <div className="min-w-0">
            <p className="text-base leading-snug font-medium tracking-tight wrap-anywhere">{name}</p>
            <p className="text-sm text-muted-foreground wrap-anywhere">
              {city}
              {openShiftCount > 0 && `, ${texts.open}`}
            </p>
          </div>
        </div>
        <RowFigures row={venue} hasTill={hasTill} hasLostSales={hasLostSales} largest={largest} />
      </AppLink>
      {isTargetMissing && (
        <p className="px-3 pb-1 md:text-right">
          {mayForAll('group_structure', 'decides') ? (
            <AppLink href={planAddress(id)} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
              {texts.setTarget}
            </AppLink>
          ) : (
            <span className="text-sm text-muted-foreground">{targetTexts.byOwner}</span>
          )}
        </p>
      )}
    </li>
  );
}

interface RowFiguresProps extends Pick<VenuesCardProps, 'hasLostSales'> {
  readonly row: Figures & { readonly days: readonly ChartDay[]; readonly unknownCosts: readonly UnknownCost[] };
  readonly hasTill: boolean;
  /** Undefined: no bar. The sum of a part beside those of its own venues would only make them small. */
  readonly largest?: number;
}

/** Of a venue or of a part: the numbers, or the words that stand in their place. */
function RowFigures({ row, hasTill, hasLostSales, largest }: RowFiguresProps) {
  const { shiftCount, revenue, deviation, days } = row;
  if (shiftCount === 0) {
    return <p className="text-muted-foreground max-md:order-2 max-md:w-full md:col-span-3 md:text-right lg:col-span-4">{hasTill ? (hasLostSales ? texts.noSales : texts.noShift) : texts.noTill}</p>;
  }
  return (
    <>
      <Labelled name={texts.revenue} className="md:text-right">
        {revenue !== null && <span className="num text-base">{formatMoney(revenue)}</span>}
      </Labelled>
      <div className="max-lg:hidden">
        <Spark days={days} isAbove={deviation !== null && signOfPercent(deviation) > 0} />
      </div>
      <Costs row={row} largest={largest} />
    </>
  );
}

/** Which brands work there, in letters: «ЛП» for «Лукошко Пицца». A venue without a brand has its own name. */
function BrandMark({ names }: { readonly names: readonly string[] }) {
  const [first = ''] = names;
  const letters = first
    .split(/\s+/)
    .map((word) => word.replaceAll(/[^\p{L}\d]/gu, '').charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <span aria-hidden title={names.join(', ')} className="grid size-11 shrink-0 place-items-center rounded-[34%] bg-series-soft text-[15px] font-semibold tracking-tight">
      {letters}
    </span>
  );
}

interface LabelledProps {
  readonly name: string;
  readonly className?: string;
  readonly children: ReactNode;
}

/** On a wide screen the name stands at the head of the column. A screen reader hears it in every row. */
function Labelled({ name, className, children }: LabelledProps) {
  return (
    <div className={cn('max-md:order-3 max-md:flex max-md:w-full max-md:items-center max-md:justify-between max-md:gap-x-4', className)}>
      <span className="text-sm text-muted-foreground md:sr-only">{name}</span> {children}
    </div>
  );
}

/** Food cost and overspend, or what is missing for them. */
function Costs({ row: { state, cost, foodCost, deviation, revenueWithoutCost, overspend, unknownCosts }, largest }: { readonly row: RowFiguresProps['row']; readonly largest: number | undefined }) {
  if (state === 'calculating') return <p className="max-md:order-3 max-md:w-full md:col-span-2 md:text-right">{texts.calculating}</p>;
  if (cost === null) {
    return (
      <div className="max-md:order-3 max-md:w-full md:col-span-2 md:text-right">
        <p>{texts.unknownCost}</p>
        {explainUnknownCosts(unknownCosts).map(({ problem, text }) => (
          <p key={problem} className="text-sm text-muted-foreground wrap-anywhere">
            {text}
          </p>
        ))}
      </div>
    );
  }
  const isIncomplete = findMissingPart(revenueWithoutCost) !== undefined;
  return (
    <>
      <Labelled name={texts.foodCost}>
        <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 max-md:justify-end">
          {foodCost !== null && <span className="num text-base">{formatPercent(foodCost)}</span>}
          {isIncomplete ? <Pill look="calm" className={cn(largest === undefined && 'bg-card')}>{texts.incomplete}</Pill> : deviation !== null && <DeviationPill deviation={deviation} />}
        </span>
      </Labelled>
      {overspend === null ? (
        <p className="text-muted-foreground max-md:order-2 max-md:ml-auto md:text-right">{texts.noTarget}</p>
      ) : (
        <div className="max-md:order-2 max-md:ml-auto md:text-right">
          <p className="text-right text-[13px] text-muted-foreground md:sr-only">{texts.overspend}</p>
          <p className={cn('num text-right text-base', signOfMoney(overspend) > 0 && 'font-medium')}>{formatSignedMoney(overspend)}</p>
          {largest !== undefined && <Bar overspend={overspend} largest={largest} />}
        </div>
      )}
    </>
  );
}

/** Below that the bar would only be a dot. */
const LEAST_PART = 6;

/** How large the sum is beside those of the other venues. */
function Bar({ overspend, largest }: { readonly overspend: ExactNumber; readonly largest: number }) {
  const sign = signOfMoney(overspend);
  if (sign === 0) return undefined;
  const part = Math.max(LEAST_PART, (Math.abs(Number(overspend)) / largest) * 100);
  const isLargest = Number(overspend) === largest;
  return (
    <span aria-hidden className="mt-1.5 ml-auto block h-1.5 w-20 rounded-full bg-muted md:w-24">
      <span className={cn('ml-auto block h-full rounded-full', sign < 0 ? 'bg-series' : isLargest ? 'bg-bad-mark' : 'bg-bad-mark-soft')} style={{ width: `${part}%` }} />
    </span>
  );
}
