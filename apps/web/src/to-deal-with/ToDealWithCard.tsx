import { CircleAlert, CircleCheck, Hourglass, type LucideIcon, PackageMinus, TrendingUp, UtensilsCrossed } from 'lucide-react';
import { useState } from 'react';

import { AppLink } from '@/components/AppLink.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { secondButton } from '@/lib/button-look.ts';
import { useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { describeWorth } from '@/reviews/worth.ts';

import { askToDealWith, pauseOfToDealWith, toDealWithMemory, toDealWithOfVenues } from './ask-to-deal-with.ts';
import { type Row, toRows } from './describe-rows.ts';
import { cardTexts as texts, cardTroubles } from './texts.ts';

const SHOWN = 5;
const ask = () => askToDealWith(fetch);

interface ToDealWithCardProps {
  /** The card above it has no shortage either, so there is really nothing left. */
  readonly isNothingMissing: boolean;
  /** Only these. Undefined: of the whole group. */
  readonly venueIds: readonly string[] | undefined;
  readonly risesAddress: string;
}

/** A question of its own: without an answer to it the rest of the morning stands. */
export function ToDealWithCard({ isNothingMissing, venueIds, risesAddress }: ToDealWithCardProps) {
  const { state, data } = useQuestion(toDealWithMemory, ask, pauseOfToDealWith);
  const rows = data && toRows(venueIds ? toDealWithOfVenues(data, venueIds) : data, risesAddress);
  if (state === 'server-down' || state === 'database-down') {
    if (rows && rows.length > 0) return <Rows rows={rows} isOlder />;
    // That there was nothing before says nothing about now.
    return (
      <InfoCard Icon={CircleAlert}>
        {cardTroubles[state]} {texts.tryAgain}
      </InfoCard>
    );
  }
  if (!rows) return <InfoCard Icon={Hourglass}>{texts.loading}</InfoCard>;
  return rows.length === 0 ? <InfoCard Icon={CircleCheck}>{isNothingMissing ? texts.nothing : texts.nothingElse}</InfoCard> : <Rows rows={rows} isOlder={false} />;
}

function Rows({ rows, isOlder }: { readonly rows: readonly Row[]; readonly isOlder: boolean }) {
  const [isWhole, setIsWhole] = useState(false);
  const rest = isWhole ? 0 : Math.max(0, rows.length - SHOWN);
  return (
    <Card className="gap-0 px-2 py-5 text-[15px] leading-snug shadow-card ring-0 sm:px-4 sm:py-6">
      <h2 className="px-3 text-xl font-medium tracking-tight">{texts.heading}</h2>
      {isOlder && <p className="mt-2 px-3">{texts.olderData}</p>}
      <ul className="mt-2">
        {rows.slice(0, rows.length - rest).map((row) => (
          <RowLink key={row.key} row={row} />
        ))}
      </ul>
      {rest > 0 && (
        <button type="button" onClick={() => setIsWhole(true)} className={cn(secondButton, 'mx-3 mt-3 sm:self-start')}>
          {texts.showMore} {rest}
        </button>
      )}
    </Card>
  );
}

/** Every kind has a sign of its own, so nobody has to tell the colours apart. */
const SIGNS: Readonly<Record<Row['kind'], { readonly Icon: LucideIcon; readonly look: string }>> = {
  dearer: { Icon: TrendingUp, look: 'bg-bad-soft text-bad' },
  'below-zero': { Icon: PackageMinus, look: 'bg-good-soft text-good' },
  'unknown-dishes': { Icon: UtensilsCrossed, look: 'bg-series-soft text-foreground' },
};

const ROW = 'flex min-h-14 gap-3.5 rounded-2xl px-3 py-3.5';

/** A way to where something can be done about it. Whoever cannot go there still has to know of it. */
function RowLink({ row }: { readonly row: Row }) {
  const { address, where } = row;
  const content = <RowContent row={row} />;
  return (
    <li className="not-first:border-t">
      <AppLink href={address} where={where} instead={<div className={ROW}>{content}</div>} className={cn(ROW, 'hover:bg-muted')}>
        {content}
      </AppLink>
    </li>
  );
}

function RowContent({ row: { kind, heading, text, place, money } }: { readonly row: Row }) {
  const { Icon, look } = SIGNS[kind];
  return (
    <>
      <span className={cn('grid size-11 shrink-0 place-items-center rounded-[34%]', look)}>
        <Icon aria-hidden className="size-5" />
      </span>
      <span className="flex min-w-0 grow flex-col gap-0.5">
        <span className="flex flex-wrap items-baseline justify-between gap-x-6 text-base leading-snug font-medium">
          <span className="min-w-0 grow basis-44 tracking-tight wrap-anywhere">{heading}</span>
          {money !== undefined && <span className="num ml-auto">{describeWorth(money)}</span>}
        </span>
        <span className="wrap-anywhere">{text}</span>
        <span className="text-sm text-muted-foreground wrap-anywhere">{place}</span>
      </span>
    </>
  );
}
