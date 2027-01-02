import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { planAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton } from '@/lib/button-look.ts';
import type { ExactNumber } from '@/lib/exact-number.ts';
import { formatCalculatedMoney, formatMoney, formatPercent, formatPlainPercent } from '@/lib/format.ts';
import { formatPoints, formatSignedMoney } from '@/lib/signed-format.ts';
import { cn } from '@/lib/utils.ts';
import { BigNumber } from '@/morning/BigNumber.tsx';
import { findKnownRevenue, findMissingPart, signOfMoney, withoutSign } from '@/morning/numbers.ts';
import { targetTexts } from '@/morning/texts.ts';
import { useRights } from '@/session/person-context.ts';
import { countReceipts } from '@/shifts/format.ts';

import type { VenueDay } from './ask-venue-day.ts';
import { dayTexts as texts } from './texts.ts';

/** The figures of the day, and the sentence that shows how the overspend comes out of them. */
export function DaySummary({ day }: { readonly day: VenueDay }) {
  const { revenue, receiptCount, state, cost, foodCost, overspend, deviation, target, openShiftCount, revenueWithoutCost } = day;
  const { mayForAll } = useRights();
  const missing = cost === null ? undefined : findMissingPart(revenueWithoutCost);
  return (
    <Card className="gap-4 bg-hero p-5 text-[15px] leading-snug text-hero-foreground ring-0 sm:p-7">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
        {revenue !== null && (
          <Figure name={texts.revenue} value={formatMoney(revenue)}>
            <span className="num">{countReceipts(receiptCount)}</span>
          </Figure>
        )}
        {cost !== null && <Figure name={texts.cost} value={formatCalculatedMoney(cost)} />}
        {foodCost !== null && (
          <Figure name={texts.foodCost} value={formatPercent(foodCost)}>
            {missing !== undefined && texts.incomplete}
            {deviation !== null && target !== null && (
              <>
                <span className="num">{formatPoints(deviation)}</span>, {texts.target} <span className="num">{formatPlainPercent(target)}</span>
              </>
            )}
          </Figure>
        )}
        {overspend !== null &&
          (signOfMoney(overspend) < 0 ? (
            <Figure name={texts.lessThanPlanned} value={formatCalculatedMoney(withoutSign(overspend))} />
          ) : (
            <Figure name={texts.overspend} value={formatCalculatedMoney(overspend)} />
          ))}
        {cost === null && (
          <Figure name={texts.cost} value={state === 'calculating' ? texts.calculating : texts.unknown} isWide>
            {state === 'calculating' ? texts.calculatingWhy : texts.whyAllBelow}
          </Figure>
        )}
      </dl>
      <div className="flex flex-col gap-2.5 border-t border-current/15 pt-4 empty:hidden">
        <Formula day={day} />
        <Causes causes={day.causes} />
        {missing !== undefined && (
          <p className="flex gap-1.5">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">
              {texts.withoutCost} <span className="num">{formatMoney(missing)}</span>. {overspend !== null && `${texts.onlyKnown} `}
              {texts.whyBelow}
            </span>
          </p>
        )}
        {openShiftCount > 0 && <p>{openShiftCount === 1 ? texts.oneOpen : texts.manyOpen}</p>}
        {target === null && state === 'calculated' && cost !== null && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {mayForAll('group_structure', 'decides') ? (
              <AppLink href={planAddress(day.venue.id)} className={cn(mainButton, 'max-sm:w-full')}>
                {texts.setTarget}
              </AppLink>
            ) : (
              <p className="font-medium">{targetTexts.byOwner}</p>
            )}
            <p className="min-w-0 flex-1 basis-64">{texts.setTargetAdvice}</p>
          </div>
        )}
      </div>
    </Card>
  );
}

interface FigureProps {
  readonly name: string;
  readonly value: string;
  /** It takes the place of the figures that are not there, for the text below it. */
  readonly isWide?: boolean;
  readonly children?: ReactNode;
}

function Figure({ name, value, isWide = false, children }: FigureProps) {
  return (
    <div className={cn('min-w-0', isWide && 'max-lg:col-span-2 lg:col-span-3')}>
      <dt className="text-sm">{name}</dt>
      <dd>
        <BigNumber size="middle">{value}</BigNumber>
      </dd>
      {children !== undefined && <dd className="wrap-anywhere">{children}</dd>}
    </div>
  );
}

function Amount({ children }: { readonly children: string }) {
  return <span className="num font-medium">{children}</span>;
}

/** «619,66 ₽ − 13 % от 4 500 ₽ = 34,66 ₽» */
function Formula({ day: { cost, target, revenue, revenueWithoutCost, overspend } }: { readonly day: VenueDay }) {
  if (cost === null || target === null || revenue === null || revenueWithoutCost === null || overspend === null) return undefined;
  const showResult = (amount: ExactNumber): string => (signOfMoney(amount) < 0 ? formatSignedMoney(amount) : formatCalculatedMoney(amount));
  return (
    <p>
      {signOfMoney(overspend) < 0 ? texts.savedBecause : texts.overspentBecause} <Amount>{formatCalculatedMoney(cost)}</Amount> − <Amount>{formatPlainPercent(target)}</Amount> {texts.of}{' '}
      <Amount>{formatMoney(findKnownRevenue(revenue, revenueWithoutCost))}</Amount> = <Amount>{showResult(overspend)}</Amount>
    </p>
  );
}

function Causes({ causes }: Pick<VenueDay, 'causes'>) {
  if (causes.length === 0) return undefined;
  return (
    <p className="wrap-anywhere">
      {causes.length === 1 ? texts.dearerOne : texts.dearerMany}{' '}
      {causes.map(({ stockItemId, name, contribution }, index) => (
        <span key={stockItemId}>
          {index > 0 && '; '}
          {name}, <Amount>{formatSignedMoney(contribution)}</Amount>
        </span>
      ))}{' '}
      {texts.toCost}
    </p>
  );
}
