import { ArrowRight, CircleAlert, ClipboardList, Hourglass, PackageCheck } from 'lucide-react';

import { COUNT_ADDRESS, SHORTAGES_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { secondButton } from '@/lib/button-look.ts';
import { formatCalendarDay, localDayOf } from '@/lib/format.ts';
import { useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { BigNumber } from '@/morning/BigNumber.tsx';
import { describeWorth } from '@/reviews/worth.ts';
import { formatQuantity } from '@/stock/format.ts';

import { askShortages, pauseOfShortages, type Shortages, shortagesMemory } from './ask-shortages.ts';
import { keysOf } from './chosen-shortages.ts';
import { describePeriod, describeTogether, largestOf, type PlacedShortage } from './describe-shortage.ts';
import { cardTexts as texts, cardTroubles, shortageTexts } from './texts.ts';

const SHOWN = 3;
const ask = () => askShortages(fetch);

/** Another matter than the overspend, so it asks a question of its own: without an answer to it the rest of the morning stands. */
export function ShortagesCard() {
  const { state, data, now } = useQuestion(shortagesMemory, ask, pauseOfShortages);
  const isDown = state === 'server-down' || state === 'database-down';
  if (!data) {
    if (!isDown) return <InfoCard Icon={Hourglass}>{texts.loading}</InfoCard>;
    return (
      <InfoCard Icon={CircleAlert}>
        {cardTroubles[state]} {texts.tryAgain}
      </InfoCard>
    );
  }
  if (data.warehouses.length > 0) return <Missing shortages={data} now={now} isOlder={isDown} />;
  return data.lastCountAt === null ? <NeverCounted /> : <NothingMissing lastCountAt={data.lastCountAt} now={now} />;
}

function NothingMissing({ lastCountAt, now }: { readonly lastCountAt: string; readonly now: Date }) {
  return (
    <InfoCard Icon={PackageCheck}>
      {texts.nothing} {formatCalendarDay(localDayOf(lastCountAt), localDayOf(now.toISOString()))}
    </InfoCard>
  );
}

function NeverCounted() {
  return (
    <Card className="gap-4 p-4 text-[15px] leading-snug shadow-card ring-0 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <p className="flex min-w-0 gap-3">
        <ClipboardList aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span className="min-w-0 text-pretty">{texts.neverCounted}</span>
      </p>
      <AppLink href={COUNT_ADDRESS} className={cn(secondButton, 'shrink-0')}>
        {texts.count}
      </AppLink>
    </Card>
  );
}

function Missing({ shortages, now, isOlder }: { readonly shortages: Shortages; readonly now: Date; readonly isOlder: boolean }) {
  const count = keysOf(shortages).length;
  const worth = describeWorth(shortages.cost);
  return (
    <Card className="gap-0 p-5 text-[15px] leading-snug shadow-card ring-0 sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-[17px] font-medium tracking-tight">{texts.heading}</h2>
          {worth !== undefined && (
            <div className="mt-2">
              <BigNumber size="card">{worth}</BigNumber>
            </div>
          )}
        </div>
        <AppLink href={SHORTAGES_ADDRESS} className={cn(secondButton, 'max-sm:order-last max-sm:w-full')}>
          {count > SHOWN ? `${texts.lookAtAll} ${count}` : texts.look}
          <ArrowRight aria-hidden className="size-[18px]" />
        </AppLink>
        <p className="w-full text-muted-foreground">{texts.explanation}</p>
        {isOlder && <p className="w-full">{texts.olderData}</p>}
      </div>
      <ul className="mt-3 divide-y border-t">
        {largestOf(shortages, SHOWN).map((one) => (
          <Row key={`${one.shortage.countId}/${one.shortage.stockItemId}`} {...one} now={now} />
        ))}
      </ul>
    </Card>
  );
}

function Row({ shortage, warehouseName, inWarehouse, now }: PlacedShortage & { readonly now: Date }) {
  const { name, quantity, unit, cost } = shortage;
  const worth = describeWorth(cost);
  const together = describeTogether(shortage, inWarehouse);
  return (
    <li className="grid gap-x-8 gap-y-1 py-3.5 last:pb-0 md:grid-cols-[minmax(0,1fr)_auto]">
      <p className="text-base leading-snug font-medium tracking-tight wrap-anywhere">{name}</p>
      <p className="flex flex-wrap items-baseline justify-between gap-x-6 text-base md:justify-end">
        <span>
          {shortageTexts.missing} <span className="num font-medium">{formatQuantity(quantity, unit)}</span>
        </span>
        {/* On a wide screen the quantities stay in their column, also beside something that is worth nothing. */}
        <span className="num font-medium empty:max-md:hidden md:min-w-28 md:text-right">{worth}</span>
      </p>
      <p className="text-sm text-muted-foreground wrap-anywhere md:col-span-2">
        {warehouseName}, {describePeriod(shortage, now)}
      </p>
      {together !== undefined && <p className="text-sm leading-snug md:col-span-2">{together}</p>}
    </li>
  );
}
