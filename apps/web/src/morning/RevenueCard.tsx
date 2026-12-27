import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

import { formatMoney } from '@/lib/format.ts';
import { formatChange } from '@/lib/signed-format.ts';
import { countReceipts } from '@/shifts/format.ts';

import type { Morning } from './ask-morning.ts';
import { DailyChart, hasValues } from './DailyChart.tsx';
import { findAverageReceipt, findChange, signOfPercent } from './numbers.ts';
import { Pill } from './Pill.tsx';
import { StatCard } from './StatCard.tsx';
import { revenueTexts as texts } from './texts.ts';

const CHART_HEIGHT = 144;

/** What yesterday has brought in, beside the same weekday of the week before. */
export function RevenueCard({ morning: { group, comparedDay, days, unassigned }, now }: { readonly morning: Morning; readonly now: Date }) {
  const { revenue, comparedRevenue, receiptCount, openShiftCount } = group;
  const change = revenue === null ? undefined : findChange(revenue, comparedRevenue);
  const average = revenue === null ? undefined : findAverageReceipt(revenue, receiptCount);
  const weekday = new Date(comparedDay).getUTCDay();
  const sign = change === undefined ? 0 : signOfPercent(change);
  const Arrow = sign > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <StatCard
      heading={texts.heading}
      pill={
        change !== undefined && (
          <Pill look={sign < 0 ? 'bad' : 'good'}>
            {sign !== 0 && <Arrow aria-hidden className="size-4" />}
            {formatChange(change)}
          </Pill>
        )
      }
      value={revenue === null ? (unassigned.shiftCount > 0 ? texts.unassigned : texts.noShift) : formatMoney(revenue)}
      isWord={revenue === null}
      chart={hasValues('revenue', days) && <DailyChart kind="revenue" days={days} height={CHART_HEIGHT} now={now} />}
    >
      <div className="text-muted-foreground">
        {revenue !== null && (
          <p>
            <span className="num">{countReceipts(receiptCount)}</span>
            {average !== undefined && (
              <>
                , {texts.averageReceipt} <span className="num">{formatMoney(average)}</span>
              </>
            )}
          </p>
        )}
        <p>
          {comparedRevenue === null ? (
            texts.noShiftWeekBefore[weekday]
          ) : (
            <>
              {texts.weekBefore[weekday]} <span className="num">{formatMoney(comparedRevenue)}</span>
            </>
          )}
        </p>
      </div>
      {openShiftCount > 0 && <p className="font-medium">{openShiftCount === 1 ? texts.oneOpen : `${texts.manyOpen} ${openShiftCount}. ${texts.mayGrow}`}</p>}
    </StatCard>
  );
}
